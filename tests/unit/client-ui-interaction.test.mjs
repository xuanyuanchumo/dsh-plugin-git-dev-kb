// 客户端面板交互测试：标签键盘导航与焦点管理、反馈→知识库跨标签跳转、详情加载态返回与滚动恢复。
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectText, findAll, installMockFetch, loadApp, wait } from './helpers/client-ui-harness.mjs'

test('client UI：标签键盘导航支持左右循环、Home/End，并把焦点移到目标标签', async () => {
  installMockFetch()
  const focused = []
  const fakeDocument = { getElementById: (id) => ({ focus: () => focused.push(id) }) }
  const { mini, mainComponent } = loadApp({ document: fakeDocument })
  mini.mount(mainComponent)
  await wait()
  const activeTabId = () => {
    const tabs = findAll(mini.getTree(), (n) => n.props?.role === 'tab')
    return tabs.find((t) => t.props['aria-selected'] === 'true')?.props.id
  }
  const press = (key) => {
    const tablist = findAll(mini.getTree(), (n) => n.props?.role === 'tablist')[0]
    let prevented = false
    tablist.props.onKeyDown({ key, preventDefault: () => { prevented = true } })
    return prevented
  }
  assert.equal(activeTabId(), 'gitkb-tab-knowledge')
  assert.equal(press('ArrowRight'), true)
  await wait()
  assert.equal(activeTabId(), 'gitkb-tab-feedback')
  assert.equal(focused.at(-1), 'gitkb-tab-feedback')
  press('End')
  await wait()
  assert.equal(activeTabId(), 'gitkb-tab-github')
  assert.equal(focused.at(-1), 'gitkb-tab-github')
  press('ArrowRight')
  await wait()
  assert.equal(activeTabId(), 'gitkb-tab-knowledge', 'ArrowRight 循环回首个标签')
  press('ArrowLeft')
  await wait()
  assert.equal(activeTabId(), 'gitkb-tab-github', 'ArrowLeft 循环到末尾标签')
  press('Home')
  await wait()
  assert.equal(activeTabId(), 'gitkb-tab-knowledge')
  assert.equal(focused.at(-1), 'gitkb-tab-knowledge')
  assert.equal(press('a'), false, '无关按键不拦截')
})

test('client UI：反馈分组“相关条目”可跨标签直达知识库详情，并回到列表顶部', async () => {
  const requests = installMockFetch()
  const scroller = { scrollTop: 120 }
  const fakeDocument = {
    getElementById: (id) => (id === 'gitkb-panel-knowledge'
      ? { closest: (sel) => (sel === '.gitkb-content' ? scroller : null) }
      : { focus: () => {} }),
  }
  const { mini, mainComponent } = loadApp({ document: fakeDocument })
  mini.mount(mainComponent)
  await wait()
  const feedbackTab = findAll(mini.getTree(), (n) => n.props?.role === 'tab').find((t) => t.props.id === 'gitkb-tab-feedback')
  feedbackTab.props.onClick()
  await wait()
  const link = findAll(mini.getTree(), (n) => n.props?.className === 'gitkb-entry-link')[0]
  assert.ok(link, '反馈分组条目应可点击')
  assert.ok(collectText(link).includes('engineering/code-boundaries'))
  link.props.onClick()
  await wait()
  const tree = mini.getTree()
  assert.ok(collectText(tree).includes('共 5 行'), '跨标签跳转后直接展示条目详情')
  assert.equal(scroller.scrollTop, 0, '跨标签直达详情滚动到顶部')
  assert.ok(requests.some((r) => r.url.startsWith('/api/git-dev-kb/kb/entry?id=engineering%2Fcode-boundaries')))
  const active = findAll(tree, (n) => n.props?.role === 'tab').find((t) => t.props['aria-selected'] === 'true')
  assert.equal(active.props.id, 'gitkb-tab-knowledge')
  const back = findAll(tree, (n) => n.type === 'button' && collectText(n).includes('返回列表'))[0]
  back.props.onClick()
  await wait()
  assert.equal(scroller.scrollTop, 0, '返回列表回到顶部（未打开过详情时）')
  assert.ok(collectText(mini.getTree()).includes('共 1 个条目'))
})

test('client UI：详情加载态也可返回，且自动聚焦返回按钮；滚动到顶部并可恢复', async () => {
  installMockFetch()
  const normalFetch = globalThis.fetch
  let release
  globalThis.fetch = async (url, init) => {
    if (url.startsWith('/api/git-dev-kb/kb/entry')) await new Promise((resolve) => { release = resolve })
    return normalFetch(url, init)
  }
  const scroller = { scrollTop: 88 }
  const fakeDocument = {
    getElementById: (id) => (id === 'gitkb-panel-knowledge'
      ? { closest: (sel) => (sel === '.gitkb-content' ? scroller : null) }
      : { focus: () => {} }),
  }
  const { mini, mainComponent } = loadApp({ document: fakeDocument })
  mini.mount(mainComponent)
  await wait()
  const card = findAll(mini.getTree(), (n) => n.props?.role === 'button' && String(n.props?.['aria-label'] || '').includes('单文件代码行数边界'))[0]
  card.props.onClick()
  await wait()
  assert.equal(scroller.scrollTop, 0, '打开详情滚动到顶部')
  const back = findAll(mini.getTree(), (n) => n.type === 'button' && collectText(n).includes('返回列表'))[0]
  assert.ok(back, '加载态也应有返回按钮')
  assert.equal(back.props.autoFocus, true)
  back.props.onClick()
  await wait()
  assert.equal(scroller.scrollTop, 88, '加载中返回同样恢复滚动位置')
  assert.ok(collectText(mini.getTree()).includes('共 1 个条目'))
  if (release) release()
  await wait()
  assert.ok(collectText(mini.getTree()).includes('共 1 个条目'), '取消后的迟到响应不切回详情')
})
