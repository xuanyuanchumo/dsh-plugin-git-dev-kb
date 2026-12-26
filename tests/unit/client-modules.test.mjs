// 客户端纯模块与 bundle 契约：i18n/format/api、ModuleLoader 注册、slots/locale 接入与卸载清理。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { buildClientBundle } from '../../scripts/build-client.mjs'

const require = createRequire(import.meta.url)
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const messages = require('../../client/src/messages.cjs').default ?? require('../../client/src/messages.cjs')
const { createI18n, normalizeLocale } = require('../../client/src/i18n.cjs')
const format = require('../../client/src/format.cjs')
const { createApi, ApiClientError } = require('../../client/src/api.cjs')

test('client i18n：中英切换、占位符插值、缺键回退、订阅隔离与取消订阅', () => {
  assert.equal(normalizeLocale('en-US'), 'en')
  assert.equal(normalizeLocale('zh-CN'), 'zh')
  assert.equal(normalizeLocale('fr'), 'zh')
  assert.equal(normalizeLocale(null), 'zh')
  const i18n = createI18n(messages, 'zh')
  assert.equal(i18n.getLocale(), 'zh')
  assert.match(i18n.t('kb.result.listCount', { count: 3 }), /3/)
  assert.equal(i18n.t('no.such.key'), 'no.such.key')
  let calls = 0
  const off1 = i18n.subscribe(() => { calls++ })
  const off2 = i18n.subscribe(() => { throw new Error('subscriber boom') })
  i18n.setLocale('en')
  assert.equal(i18n.getLocale(), 'en')
  assert.equal(i18n.t('nav.knowledge'), 'Knowledge')
  i18n.setLocale('zh')
  assert.ok(calls >= 2, '正常订阅者不受异常订阅者影响')
  off1()
  off2()
  i18n.setLocale('en')
  assert.equal(calls, 2)
})

test('client format：数字/日期/百分比/字节与安全外链白名单', () => {
  assert.equal(format.formatNumber(12345), '12,345')
  assert.equal(format.formatNumber('x'), '0')
  assert.equal(format.formatPercent(0.5), '50.0%')
  assert.equal(format.formatPercent(2), '100.0%')
  assert.equal(format.formatBytes(0), '0 B')
  assert.equal(format.formatBytes(2048), '2.0 KiB')
  assert.equal(format.formatDate(null), '—')
  assert.equal(format.formatDate('not-a-date'), '—')
  assert.ok(format.formatDate('2026-12-26T00:00:00Z', 'en').includes('2026'))
  assert.equal(format.safeExternalUrl('https://github.com/a/b'), 'https://github.com/a/b')
  assert.equal(format.safeExternalUrl('http://github.com/a/b'), null)
  assert.equal(format.safeExternalUrl('javascript:alert(1)'), null)
  assert.equal(format.safeExternalUrl('data:text/html,hi'), null)
  assert.equal(format.safeExternalUrl('/relative'), null)
  assert.equal(format.safeExternalUrl('https://evil.example/x', { githubOnly: true }), null)
  assert.equal(format.safeExternalUrl('https://github.com/' + 'a'.repeat(700)), null)
})

test('client format：轻量 Markdown 分块解析（标题/段落/列表/代码/引用/表格/分隔线）', () => {
  const md = [
    '# 标题', '', '第一段 **粗体** 与 `code`', '', '- 项一', '- 项二', '', '1. 一', '2. 二', '',
    '```js', 'const a = 1', '```', '', '> 引用', '', '| A | B |', '| --- | --- |', '| 1 | 2 |', '', '---',
  ].join('\n')
  const blocks = format.parseMarkdown(md)
  const types = blocks.map((b) => b.type)
  assert.deepEqual(types, ['heading', 'paragraph', 'list', 'list', 'code', 'quote', 'table', 'hr'])
  assert.equal(blocks[0].level, 1)
  assert.equal(blocks[2].ordered, false)
  assert.equal(blocks[3].ordered, true)
  assert.equal(blocks[4].lang, 'js')
  assert.deepEqual(blocks[6].header, ['A', 'B'])
  assert.deepEqual(blocks[6].rows, [['1', '2']])
  assert.deepEqual(format.parseMarkdown(''), [])
  assert.equal(format.kindLabel((k) => (k === 'feedback.kind.unknown-x' ? k : messages.zh[k] || k), 'unknown-x'), messages.zh['feedback.kind.other'])
})

function mockResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body }
}

test('client api：同源 GET + 桌面标记、查询参数编码与 data 解包', async () => {
  const calls = []
  const api = createApi({
    fetch: async (url, init) => {
      calls.push({ url, init })
      return mockResponse({ ok: true, data: { path: url } })
    },
  })
  const overview = await api.overview({ refresh: true })
  assert.equal(overview.path, '/api/git-dev-kb/overview?refresh=1')
  await api.overview()
  assert.equal(calls[1].url, '/api/git-dev-kb/overview')
  await api.searchKb({ q: 'a b&c', authority: 'official', topK: 5 })
  assert.equal(calls[2].url, '/api/git-dev-kb/kb/search?q=a%20b%26c&authority=official&topK=5')
  await api.getEntry({ id: 'engineering/x' })
  assert.equal(calls[3].url, '/api/git-dev-kb/kb/entry?id=engineering%2Fx')
  await api.github({ refresh: true })
  assert.equal(calls[4].url, '/api/git-dev-kb/github?refresh=1')
  for (const c of calls) {
    assert.equal(c.init.method, 'GET')
    assert.equal(c.init.credentials, 'same-origin')
    assert.equal(c.init.cache, 'no-store')
    assert.equal(c.init.headers.accept, 'application/json')
    assert.equal(c.init.headers['x-dsh-gitkb-desktop'], '1')
    assert.ok(c.init.signal instanceof AbortSignal)
  }
})

test('client api：结构化错误（错误信封 / 非 JSON / 网络失败）与外部取消', async () => {
  const envelope = createApi({ fetch: async () => mockResponse({ ok: false, error: { code: 'ui_disabled', message: '停用' } }, 503) })
  await assert.rejects(() => envelope.overview(), (err) => err instanceof ApiClientError && err.code === 'ui_disabled' && err.status === 503 && err.message === '停用')

  const badBody = createApi({ fetch: async () => ({ ok: false, status: 500, json: async () => { throw new Error('no json') } }) })
  await assert.rejects(() => badBody.overview(), (err) => err.code === 'http_500' && err.status === 500)

  const network = createApi({ fetch: async () => { throw new TypeError('offline') } })
  await assert.rejects(() => network.overview(), (err) => err.code === 'network_error' && err.status === 0)

  const external = new AbortController()
  const controller = createApi({ fetch: async (url, init) => new Promise((_, reject) => {
    init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
  }) })
  const pending = controller.overview({ signal: external.signal })
  external.abort()
  await assert.rejects(() => pending, (err) => err.code === 'aborted')

  const keepAlive = setInterval(() => {}, 10)
  try {
    const slow = createApi({ timeoutMs: 10, fetch: async (url, init) => new Promise((_, reject) => {
      init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    }) })
    await assert.rejects(() => slow.overview(), (err) => err.code === 'timeout')
  } finally {
    clearInterval(keepAlive)
  }
})

function loadBundle() {
  const code = readFileSync(path.join(ROOT, 'lib', 'client.js'), 'utf8')
  let captured = null
  const sandbox = { window: { __ModuleLoader__: { load(def) { captured = def } } } }
  vm.runInNewContext(code, sandbox, { filename: 'lib/client.js' })
  assert.ok(captured, 'bundle 应调用 window.__ModuleLoader__.load')
  return captured
}

function fakeReact() {
  return {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useRef: (v) => ({ current: v }),
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    useContext: () => ({}),
    createContext: (value) => ({ Provider: 'Provider', _value: value }),
    Fragment: 'Fragment',
  }
}

test('client bundle：生成产物与源码同步、ModuleLoader 元数据与官方 stylesheets 约定完整', () => {
  const current = readFileSync(path.join(ROOT, 'lib', 'client.js'), 'utf8')
  assert.equal(current, buildClientBundle().bundle, 'lib/client.js 必须与 client/src 源码同步（运行 scripts/build-client.mjs）')
  assert.ok(current.split('\n')[0].includes('generated by scripts/build-client.mjs'))
  assert.ok(!current.includes("createElement('style')") && !current.includes('createElement("style")'), '不得手写 style 元素注入')
  assert.ok(!current.includes('dangerouslySetInnerHTML:'), '不得使用 dangerouslySetInnerHTML')
  assert.ok(!current.includes('document.head'), '不得手工操作 document.head')
  const def = loadBundle()
  assert.equal(def.id, 'dsh-plugin-git-dev-kb')
  const meta = def.meta()
  const sheet = meta.stylesheets['src/client/ui.ts']
  assert.equal(typeof sheet.text, 'function')
  assert.ok(sheet.text().includes('.gitkb-panel'))
  assert.ok(sheet.text().includes('@media (max-width: 520px)'))
  const client = def.factory((name) => {
    if (name === 'react') return fakeReact()
    throw new Error(`unexpected require: ${name}`)
  })
  assert.deepEqual(Array.from(client.inject), ['slots', 'locale'])
  assert.equal(typeof client.apply, 'function')
})

test('client apply：sidebar.panellist + main 注册、locale 服务接入、卸载逆序清理', () => {
  const def = loadBundle()
  const client = def.factory(() => fakeReact())
  const events = []
  const disposers = []
  const ctx = {
    logger: { warn: (...args) => events.push(['warn', ...args]) },
    locale: {
      register(ns, dict) { events.push(['locale.register', ns, Object.keys(dict)]); return () => events.push(['locale.unregister']) },
      bind(ns) { events.push(['locale.bind', ns]) },
      getSnapshot() { return { active: 'en' } },
      subscribe(fn) { events.push(['locale.subscribe']); return () => events.push(['locale.unsubscribe']) },
    },
    slots: {
      inject(name, fn) { events.push(['slot.inject', name]); const off = fn(); return () => events.push(['slot.inject.dispose', name]) },
      register(opts, component) {
        events.push(['slot.register', opts.name, opts.id ?? opts.key, typeof component, opts.order ?? null])
        let label
        if (opts.name === 'sidebar.panellist') label = opts.label()
        events.push(['label', label])
        return () => events.push(['slot.unregister', opts.name])
      },
    },
  }
  const dispose = client.apply(ctx)
  assert.equal(typeof dispose, 'function')
  const registrations = events.filter((e) => e[0] === 'slot.register')
  assert.equal(registrations.length, 2)
  assert.equal(registrations[0][1], 'sidebar.panellist')
  assert.equal(registrations[0][2], 'git-dev-kb')
  assert.equal(registrations[0][3], 'function')
  assert.equal(registrations[0][4], 63)
  assert.deepEqual(registrations[1].slice(1, 4), ['main', 'git-dev-kb', 'function'])
  assert.equal(events.find((e) => e[0] === 'label')[1], 'Git Dev KB', '宿主 locale=en 时 label 使用英文')
  const sidebarIcon = events.find((e) => e[0] === 'slot.register' && e[1] === 'sidebar.panellist')
  assert.ok(sidebarIcon)
  const beforeDispose = events.length
  dispose()
  const disposeEvents = events.slice(beforeDispose).map((e) => `${e[0]}:${Array.isArray(e) && typeof e[1] === 'string' ? e[1] : ''}`)
  assert.deepEqual(disposeEvents, [
    'slot.inject.dispose:main',
    'slot.unregister:main',
    'slot.inject.dispose:sidebar.panellist',
    'slot.unregister:sidebar.panellist',
    'locale.unsubscribe:',
    'locale.unregister:',
  ])
  assert.doesNotThrow(() => dispose(), '重复 dispose 幂等')
})

test('client apply：缺少 slots / locale 服务时静默降级为 noop；register 抛错单点 warn 不阻断另一插槽', () => {
  const def = loadBundle()
  const client = def.factory(() => fakeReact())
  const noop = client.apply({ logger: { warn: () => {} } })
  assert.equal(typeof noop, 'function')
  assert.doesNotThrow(() => noop())

  const warns = []
  const registered = []
  const ctx = {
    logger: { warn: (...a) => warns.push(a) },
    slots: {
      inject(name, fn) {
        try { fn() } catch (err) { throw err }
        return () => {}
      },
      register(opts) {
        registered.push(opts.name)
        if (opts.name === 'sidebar.panellist') throw new Error('slot signature changed')
        return () => {}
      },
    },
  }
  assert.doesNotThrow(() => client.apply(ctx))
  assert.deepEqual(registered, ['sidebar.panellist', 'main'])
  assert.ok(warns.some((w) => String(w[0]).includes('sidebar.panellist')), '注册失败告警包含插槽名')
})
