// 客户端面板渲染测试：用轻量 React 运行时真实执行 bundle 组件树，
// 覆盖首屏、知识检索/详情 Markdown 安全渲染、标签切换、反馈/观测与 GitHub 数据展示。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

function createMiniReact() {
  const instances = new Map()
  let pendingEffects = []
  let tree = null
  let scheduled = false
  let active = null

  function createContext(defaultValue) {
    const ctx = { _current: defaultValue, _default: defaultValue, Provider: null }
    ctx.Provider = { __context: ctx }
    return ctx
  }
  function createElement(type, props, ...children) {
    const merged = { ...(props ?? {}) }
    if (children.length === 1) merged.children = children[0]
    else if (children.length > 1) merged.children = children
    return { type, props: merged }
  }
  const depsChanged = (a, b) => !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]))
  function getHook(kind, init) {
    const inst = active.inst
    const i = active.index++
    if (!inst.hooks[i]) inst.hooks[i] = typeof init === 'function' ? init() : { kind }
    return inst.hooks[i]
  }
  function schedule() {
    if (scheduled) return
    scheduled = true
    queueMicrotask(() => { scheduled = false; renderNow() })
  }
  const React = {
    Fragment: Symbol('Fragment'),
    createElement, createContext,
    useState(initial) {
      const hook = getHook('state', () => ({ kind: 'state', value: typeof initial === 'function' ? initial() : initial }))
      hook.kind = 'state'
      if (!('value' in hook)) hook.value = typeof initial === 'function' ? initial() : initial
      const set = (next) => {
        const value = typeof next === 'function' ? next(hook.value) : next
        if (Object.is(value, hook.value)) return
        hook.value = value
        schedule()
      }
      return [hook.value, set]
    },
    useEffect(fn, deps) {
      const hook = getHook('effect', () => ({ kind: 'effect', deps: undefined, cleanup: null, mounted: false }))
      hook.kind = 'effect'
      if (!hook.mounted || depsChanged(hook.deps, deps)) {
        hook.mounted = true
        hook.deps = deps
        pendingEffects.push(() => {
          if (typeof hook.cleanup === 'function') { try { hook.cleanup() } catch {} }
          const cleanup = fn()
          hook.cleanup = typeof cleanup === 'function' ? cleanup : null
        })
      }
    },
    useRef(initial) {
      const hook = getHook('ref', () => ({ kind: 'ref', current: initial }))
      hook.kind = 'ref'
      return hook
    },
    useMemo(fn, deps) {
      const hook = getHook('memo', () => ({ kind: 'memo', deps: undefined, value: undefined, init: false }))
      hook.kind = 'memo'
      if (!hook.init || depsChanged(hook.deps, deps)) { hook.init = true; hook.deps = deps; hook.value = fn() }
      return hook.value
    },
    useCallback(fn, deps) { return React.useMemo(() => fn, deps) },
    useContext(ctx) { return ctx._current },
  }

  function renderNode(node, keyPath) {
    if (node === null || node === undefined || typeof node === 'boolean') return null
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map((child, i) => renderNode(child, `${keyPath}.${i}`)).filter((c) => c !== null)
    if (typeof node.type === 'function') {
      const id = `${keyPath}:${node.type.name || 'anon'}`
      let inst = instances.get(id)
      if (!inst) { inst = { hooks: [] }; instances.set(id, inst) }
      const prev = active
      active = { inst, index: 0 }
      let out
      try { out = node.type(node.props ?? {}) } finally { active = prev }
      return renderNode(out, `${id}`)
    }
    if (node.type && node.type.__context) {
      const ctx = node.type.__context
      const prev = ctx._current
      ctx._current = node.props.value
      try { return renderNode(node.props.children, keyPath) } finally { ctx._current = prev }
    }
    if (node.type === React.Fragment) return renderNode(node.props.children, `${keyPath}.f`)
    const { children, ...rest } = node.props ?? {}
    return { type: node.type, props: rest, children: renderNode(children, `${keyPath}.c`) }
  }

  function renderNow() {
    pendingEffects = []
    tree = renderNode(React.createElement(RenderRoot), 'root')
    const effects = pendingEffects
    pendingEffects = []
    for (const run of effects) { try { run() } catch (err) { queueMicrotask(() => { throw err }) } }
    return tree
  }
  let RootComponent = null
  const RenderRoot = () => (RootComponent ? React.createElement(RootComponent) : null)
  function mount(Component) { RootComponent = Component; instances.clear(); return renderNow() }
  return { React, mount, rerender: renderNow, getTree: () => tree }
}

function collectText(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string') return node
  if (Array.isArray(node)) return node.map(collectText).join(' ')
  return collectText(node.children)
}

function findAll(node, predicate, out = []) {
  if (!node || typeof node === 'string') return out
  if (Array.isArray(node)) { for (const n of node) findAll(n, predicate, out); return out }
  if (predicate(node)) out.push(node)
  findAll(node.children, predicate, out)
  return out
}

const OVERVIEW = {
  version: '0.16.0-test',
  generatedAt: '2026-12-26T08:00:00.000Z',
  ui: { enabled: true, githubEnabled: true },
  kb: { entries: 32, rules: 44, stale: 2, deprecated: 1, degraded: false, types: { rule: 20, practice: 12 }, layers: { builtin: 32, team: 0 }, authorities: { official: 6, practice: 20, mixed: 6 } },
  feedback: {
    events: 2, groups: 1, scannedFiles: 3, totalBytes: 2048, unreadable: 0, truncated: false, cached: false, degraded: false,
    generatedAt: '2026-12-26T08:00:00.000Z',
    top: [{ kind: 'outdated', entryId: 'engineering/code-boundaries', count: 2, lastAt: '2026-12-25T10:00:00.000Z', notes: ['规则已过期'], fileCount: 1 }],
  },
  observability: {
    enabled: true, retentionDays: 30, windowDays: 30, activeDays: 2, searches: 5, emptySearches: 1, hits: 8, checks: 3, checksPassed: 2, passRate: 0.6667,
    gates: { pass: 1, ask: 1, failOpen: 0, failClosed: 0 }, topViolations: [{ ruleId: 'GIT-001', count: 2 }], degraded: 0, exceptions: 0, invalidArgs: 0,
    updatedAt: '2026-12-26T07:00:00.000Z', error: null,
  },
  github: { repo: 'xuanyuanchumo/dsh-plugin-git-dev-kb', url: 'https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb', enabled: true },
}
const LIST_HIT = { id: 'engineering/code-boundaries', title: '单文件代码行数边界', type: 'rule', authority: 'practice', layer: 'builtin', snippet: '单文件源码应控制在清晰的行数上限内。', tags: ['engineering', 'boundaries'], relPath: 'kb/builtin/engineering/code-boundaries.md', stale: false }
const GITHUB_SNAP = {
  enabled: true, available: true, repo: 'xuanyuanchumo/dsh-plugin-git-dev-kb', repoUrl: 'https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb',
  fetchedAt: '2026-12-26T08:00:00.000Z', cached: false, stale: false, warnings: [], error: null,
  data: {
    repo: { fullName: 'xuanyuanchumo/dsh-plugin-git-dev-kb', description: 'DSH Git 工程规范知识库', htmlUrl: 'https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb', stars: 7, forks: 2, watchers: 3, openIssues: 1, language: 'JavaScript', license: 'MIT', defaultBranch: 'main', archived: false, topics: ['dsh', 'git'], pushedAt: '2026-12-26T00:00:00.000Z' },
    releases: [{ tag: 'v0.16.0', name: '0.16.0', publishedAt: '2026-12-26T00:00:00.000Z', htmlUrl: 'https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb/releases/tag/v0.16.0', prerelease: false }],
    commits: [{ shaShort: 'abcdef1', message: 'feat: client panel', author: 'xuanyuanchumo', date: '2026-12-26T01:00:00.000Z', htmlUrl: 'https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb/commit/abcdef1' }],
  },
}

function installMockFetch(onRequest) {
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init })
    if (onRequest) onRequest(url, init)
    let data
    if (url.startsWith('/api/git-dev-kb/overview')) data = OVERVIEW
    else if (url.startsWith('/api/git-dev-kb/kb/search')) {
      const q = new URL(url, 'http://localhost').searchParams.get('q') || ''
      data = { mode: q ? 'search' : 'list', query: q, hits: [{ ...LIST_HIT, score: q ? 9 : undefined }], note: null, degraded: false }
    } else if (url.startsWith('/api/git-dev-kb/kb/entry')) {
      data = {
        entry: { ...LIST_HIT, last_reviewed: '2026-12-20', sources: ['https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/client-modules.zh.md'] },
        body: '# 单文件代码行数边界\n\n正文支持 **加粗** 与 `inline`，外链 [文档](https://example.com/doc) 与 [危险](javascript:alert(1))。\n\n- 拆分职责\n- 控制复杂度\n',
        totalLines: 5, startLine: 1, endLine: 5, truncated: false,
      }
    } else if (url.startsWith('/api/git-dev-kb/github')) data = GITHUB_SNAP
    else data = {}
    return { ok: true, status: 200, json: async () => ({ ok: true, data }) }
  }
  return calls
}

function loadApp() {
  const mini = createMiniReact()
  let mainComponent = null
  let captured = null
  const sandbox = {
    window: { __ModuleLoader__: { load(def) { captured = def } } },
    AbortController, AbortSignal, URL, URLSearchParams, Intl, Date, Promise, console,
    queueMicrotask, setTimeout, clearTimeout, setInterval, clearInterval,
    fetch: (...args) => globalThis.fetch(...args),
  }
  vm.runInNewContext(readFileSync(path.join(ROOT, 'lib', 'client.js'), 'utf8'), sandbox, { filename: 'lib/client.js' })
  const client = captured.factory((name) => { if (name === 'react') return mini.React; throw new Error(`unexpected require ${name}`) })
  const ctx = {
    locale: { register: () => () => {}, bind: () => {}, getSnapshot: () => ({ active: 'zh' }), subscribe: () => () => {} },
    slots: { inject: (name, fn) => fn(), register: (opts, comp) => { if (opts.name === 'main') mainComponent = comp; return () => {} } },
  }
  client.apply(ctx)
  assert.equal(typeof mainComponent, 'function')
  return { mini, mainComponent }
}

const wait = (ms = 25) => new Promise((resolve) => setTimeout(resolve, ms))

test('client UI：首屏知识库列表 + 详情 Markdown 安全渲染 + 返回列表', async () => {
  const requests = installMockFetch()
  const { mini, mainComponent } = loadApp()
  mini.mount(mainComponent)
  await wait()
  let tree = mini.getTree()
  let text = collectText(tree)
  assert.ok(text.includes('Git 开发知识库'))
  assert.ok(text.includes('团队规范知识库'))
  assert.ok(text.includes('32'), '知识条目统计')
  assert.ok(text.includes('单文件代码行数边界'))
  assert.equal(requests[0].init.headers['x-dsh-gitkb-desktop'], '1')
  assert.ok(requests.some((r) => r.url === '/api/git-dev-kb/overview'))
  assert.ok(requests.some((r) => r.url.startsWith('/api/git-dev-kb/kb/search')))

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
