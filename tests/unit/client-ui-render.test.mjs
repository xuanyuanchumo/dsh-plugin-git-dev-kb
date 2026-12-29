// 客户端面板渲染测试：用轻量 React 运行时真实执行 bundle 组件树，
// 覆盖首屏、知识检索/详情 Markdown 安全渲染、标签切换、反馈/观测与 GitHub 数据展示。
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectText, findAll, installMockFetch, loadApp, wait } from './helpers/client-ui-harness.mjs'

test('client UI：首屏知识库列表 + 详情 Markdown 安全渲染 + 返回列表', async () => {
  const requests = installMockFetch()
  const { mini, mainComponent } = loadApp()
  mini.mount(mainComponent)
  await wait()
  let tree = mini.getTree()
  let text = collectText(tree)
  assert.ok(text.includes('Git 开发知识库'))
  assert.ok(text.includes('团队规范知识库'))
  assert.ok(text.includes('36'), '知识条目统计')
  assert.ok(text.includes('单文件代码行数边界'))
  assert.equal(requests[0].init.headers['x-dsh-gitkb-desktop'], '1')
  assert.ok(requests.some((r) => r.url === '/api/git-dev-kb/overview'))
  assert.ok(requests.some((r) => r.url.startsWith('/api/git-dev-kb/kb/search')))
  const polite = findAll(tree, (n) => n.props?.role === 'status' && n.props?.['aria-live'] === 'polite')
  assert.ok(polite.length >= 1, '结果数量使用 aria-live=polite 状态区播报')

  const card = findAll(tree, (n) => n.props?.role === 'button' && n.props?.tabIndex === 0 && String(n.props?.['aria-label'] || '').includes('单文件代码行数边界'))[0]
  assert.ok(card, '找到知识条目卡片')
  card.props.onClick()
  await wait()
  tree = mini.getTree()
  text = collectText(tree)
  assert.ok(text.includes('共 5 行'))
  const strong = findAll(tree, (n) => n.type === 'strong').find((n) => collectText(n).includes('加粗'))
  assert.ok(strong, 'Markdown 粗体渲染为 strong')
  const links = findAll(tree, (n) => n.type === 'a')
  const good = links.find((n) => n.props.href === 'https://example.com/doc')
  assert.ok(good, '安全 https 链接可渲染')
  assert.equal(good.props.target, '_blank')
  assert.match(good.props.rel, /noopener/)
  assert.ok(!links.some((n) => String(n.props.href).startsWith('javascript:')), 'javascript: 链接不得成为 href')
  const lists = findAll(tree, (n) => n.type === 'ul')
  assert.ok(lists.some((l) => collectText(l).includes('拆分职责')))

  const back = findAll(tree, (n) => n.type === 'button' && collectText(n).includes('返回列表'))[0]
  assert.ok(back, '详情页有返回按钮')
  back.props.onClick()
  await wait()
  text = collectText(mini.getTree())
  assert.ok(text.includes('共 1 个条目'))
})

test('client UI：切换反馈/GitHub 标签展示观测统计、反馈分组与仓库信息', async () => {
  const requests = installMockFetch()
  const { mini, mainComponent } = loadApp()
  mini.mount(mainComponent)
  await wait()

  const tabs = findAll(mini.getTree(), (n) => n.props?.role === 'tab')
  assert.equal(tabs.length, 3)
  tabs.find((t) => t.props.id === 'gitkb-tab-feedback').props.onClick()
  await wait()
  let text = collectText(mini.getTree())
  assert.ok(text.includes('本地反馈摘要'))
  assert.ok(text.includes('内容过期'))
  assert.ok(text.includes('engineering/code-boundaries'))
  assert.ok(text.includes('规则已过期'))
  assert.ok(text.includes('本地运行观测'))
  assert.ok(text.includes('高频违规'))
  assert.ok(text.includes('GIT-001'))
  assert.ok(text.includes('空结果 1 · 命中 8'), '观测脚注应本地化')

  const githubTab = findAll(mini.getTree(), (n) => n.props?.role === 'tab').find((t) => t.props.id === 'gitkb-tab-github')
  githubTab.props.onClick()
  await wait()
  text = collectText(mini.getTree())
  assert.ok(text.includes('xuanyuanchumo/dsh-plugin-git-dev-kb'))
  assert.ok(text.includes('DSH Git 工程规范知识库'))
  assert.ok(text.includes('v0.16.0'))
  assert.ok(text.includes('feat: client panel'))
  assert.ok(text.includes('MIT'))
  assert.ok(requests.some((r) => r.url.startsWith('/api/git-dev-kb/github')))
  const links = findAll(mini.getTree(), (n) => n.type === 'a' && n.props.href)
  assert.ok(links.every((l) => l.props.href.startsWith('https://')), '所有外链仅允许 https')
  const relItems = findAll(mini.getTree(), (n) => n.props?.className === 'gitkb-release-item')
  assert.equal(relItems.length, 2)
  assert.ok(collectText(relItems[0]).includes('预发布'))
  assert.ok(!collectText(relItems[0]).includes('latest'), '预发布不得标记 latest')
  assert.ok(collectText(relItems[1]).includes('latest'), '正式版 latest 标记正确')
})

test('client UI：GitHub 部分数据缺失与归档状态使用本地化文案', async () => {
  const partial = {
    enabled: true, available: true, repo: 'xuanyuanchumo/dsh-plugin-git-dev-kb', repoUrl: 'https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb',
    fetchedAt: '2026-12-29T08:00:00.000Z', cached: true, stale: false, warnings: ['github_http_error'], error: null,
    data: {
      repo: { fullName: 'xuanyuanchumo/dsh-plugin-git-dev-kb', description: 'DSH Git 工程规范知识库', archived: true, stars: 1, forks: 0, watchers: 0, openIssues: 0, topics: [] },
      releases: [], latestRelease: null, commits: [],
    },
  }
  installMockFetch((url) => (url.startsWith('/api/git-dev-kb/github') ? partial : undefined))
  const { mini, mainComponent } = loadApp()
  mini.mount(mainComponent)
  await wait()
  const githubTab = findAll(mini.getTree(), (n) => n.props?.role === 'tab').find((t) => t.props.id === 'gitkb-tab-github')
  githubTab.props.onClick()
  await wait()
  const text = collectText(mini.getTree())
  assert.ok(text.includes('部分数据暂不可用：github_http_error'), '部分失败横幅应本地化')
  assert.ok(text.includes('已归档'), '归档徽标应本地化')
  assert.ok(!text.includes('partial:'), '不暴露硬编码英文前缀')
})

test('client UI：宿主接口失败（ui_disabled）时展示错误提示与重试，不崩溃', async () => {
  globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({ ok: false, error: { code: 'ui_disabled', message: '停用' } }) })
  const { mini, mainComponent } = loadApp()
  mini.mount(mainComponent)
  await wait()
  const text = collectText(mini.getTree())
  assert.ok(text.includes('客户端面板已在设置中停用'))
  assert.ok(text.includes('重试'))
  const retry = findAll(mini.getTree(), (n) => n.type === 'button' && collectText(n).includes('重试'))[0]
  assert.ok(retry, '错误态提供重试按钮')
  retry.props.onClick()
  await wait()
  assert.ok(collectText(mini.getTree()).includes('客户端面板已在设置中停用'))
})
