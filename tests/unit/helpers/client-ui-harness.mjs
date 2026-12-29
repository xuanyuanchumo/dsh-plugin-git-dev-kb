// 客户端 UI 测试共享夹具：轻量 React 运行时、bundle 加载器、Mock fetch 与场景数据。
// 仅用于 tests/unit/client-ui-*.test.mjs，不进入发布产物。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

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

export function collectText(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string') return node
  if (Array.isArray(node)) return node.map(collectText).join(' ')
  return collectText(node.children)
}

export function findAll(node, predicate, out = []) {
  if (!node || typeof node === 'string') return out
  if (Array.isArray(node)) { for (const n of node) findAll(n, predicate, out); return out }
  if (predicate(node)) out.push(node)
  findAll(node.children, predicate, out)
  return out
}

export const OVERVIEW = {
  version: '0.18.0-test',
  generatedAt: '2026-12-29T08:00:00.000Z',
  ui: { enabled: true, githubEnabled: true },
  kb: { entries: 36, rules: 44, stale: 2, deprecated: 1, degraded: false, types: { rule: 33, 'anti-pattern': 3 }, layers: { builtin: 36, team: 0 }, authorities: { official: 22, practice: 4, mixed: 10 } },
  feedback: {
    events: 2, groups: 1, scannedFiles: 3, totalBytes: 2048, unreadable: 0, truncated: false, cached: false, degraded: false,
    generatedAt: '2026-12-29T08:00:00.000Z',
    top: [{ kind: 'outdated', entryId: 'engineering/code-boundaries', count: 2, lastAt: '2026-12-25T10:00:00.000Z', notes: ['规则已过期'], fileCount: 1 }],
  },
  observability: {
    enabled: true, retentionDays: 30, windowDays: 30, activeDays: 2, searches: 5, emptySearches: 1, hits: 8, checks: 3, checksPassed: 2, passRate: 0.6667,
    gates: { pass: 1, ask: 1, failOpen: 0, failClosed: 0 }, topViolations: [{ ruleId: 'GIT-001', count: 2 }], degraded: 0, exceptions: 0, invalidArgs: 0,
    updatedAt: '2026-12-29T07:00:00.000Z', error: null,
  },
  github: { repo: 'xuanyuanchumo/dsh-plugin-git-dev-kb', url: 'https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb', enabled: true },
}
export const LIST_HIT = { id: 'engineering/code-boundaries', title: '单文件代码行数边界', type: 'rule', authority: 'practice', layer: 'builtin', snippet: '单文件源码应控制在清晰的行数上限内。', tags: ['engineering', 'boundaries'], relPath: 'kb/builtin/engineering/code-boundaries.md', stale: false }
export const GITHUB_SNAP = {
  enabled: true, available: true, repo: 'xuanyuanchumo/dsh-plugin-git-dev-kb', repoUrl: 'https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb',
  fetchedAt: '2026-12-29T08:00:00.000Z', cached: false, stale: false, warnings: [], error: null,
  data: {
    repo: { fullName: 'xuanyuanchumo/dsh-plugin-git-dev-kb', description: 'DSH Git 工程规范知识库', htmlUrl: 'https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb', stars: 7, forks: 2, watchers: 3, openIssues: 1, language: 'JavaScript', license: 'MIT', defaultBranch: 'main', archived: false, topics: ['dsh', 'git'], pushedAt: '2026-12-29T00:00:00.000Z' },
    releases: [
      { tag: 'v0.17.0-rc.1', name: '0.17.0-rc.1', publishedAt: '2026-12-28T00:00:00.000Z', htmlUrl: 'https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb/releases/tag/v0.17.0-rc.1', prerelease: true },
      { tag: 'v0.16.0', name: '0.16.0', publishedAt: '2026-12-26T00:00:00.000Z', htmlUrl: 'https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb/releases/tag/v0.16.0', prerelease: false },
    ],
    latestRelease: { tag: 'v0.16.0', name: '0.16.0', publishedAt: '2026-12-26T00:00:00.000Z', htmlUrl: 'https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb/releases/tag/v0.16.0', prerelease: false },
    commits: [{ shaShort: 'abcdef1', message: 'feat: client panel', author: 'xuanyuanchumo', date: '2026-12-29T01:00:00.000Z', htmlUrl: 'https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb/commit/abcdef1' }],
  },
}

export function installMockFetch(onRequest) {
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init })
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
    if (onRequest) {
      const override = onRequest(url, init)
      if (override !== undefined) data = override
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, data }) }
  }
  return calls
}

export function loadApp(extraGlobals = {}) {
  const mini = createMiniReact()
  let mainComponent = null
  let captured = null
  const sandbox = {
    window: { __ModuleLoader__: { load(def) { captured = def } } },
    AbortController, AbortSignal, URL, URLSearchParams, Intl, Date, Promise, console,
    queueMicrotask, setTimeout, clearTimeout, setInterval, clearInterval,
    fetch: (...args) => globalThis.fetch(...args),
    ...extraGlobals,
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

export const wait = (ms = 25) => new Promise((resolve) => setTimeout(resolve, ms))
