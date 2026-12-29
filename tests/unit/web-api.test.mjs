// 客户端面板只读 HTTP 接口：安全守卫、错误信封、知识库/反馈/观测/GitHub 路由与卸载生命周期。
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createWebApi } from '../../lib/web/routes.js'
import { createGithubClient } from '../../lib/web/github.js'

const EMPTY_SESSIONS = mkdtempSync(path.join(tmpdir(), 'gitkb-web-sessions-'))
process.on('exit', () => { try { rmSync(EMPTY_SESSIONS, { recursive: true, force: true }) } catch {} })

function mockReq(overrides = {}) {
  const { headers = {}, socket = {}, ...rest } = overrides
  return {
    method: 'GET',
    url: '/api/git-dev-kb/overview',
    ...rest,
    headers: { host: '127.0.0.1:3000', 'sec-fetch-site': 'same-origin', ...headers },
    socket: { remoteAddress: '127.0.0.1', ...socket },
  }
}

function mockRes() {
  const state = { status: 0, headers: {}, body: null, ended: false }
  return {
    state,
    writableEnded: false,
    headersSent: false,
    writeHead(status, headers) { state.status = status; state.headers = headers; this.headersSent = true },
    end(buf) { state.body = JSON.parse(Buffer.from(buf).toString('utf8')); this.writableEnded = true; state.ended = true },
  }
}

async function call(api, req) {
  const res = mockRes()
  await api.handle(req, res)
  return res.state
}

function makeApi(extra = {}) {
  return createWebApi({
    version: '9.9.9-test',
    repo: 'xuanyuanchumo/dsh-plugin-git-dev-kb',
    uiConfig: { enabled: true, github: true, repo: '' },
    sessionsRoot: EMPTY_SESSIONS,
    now: () => 1700000000000,
    ...extra,
  })
}

function jsonResponse(data, opts = {}) {
  const status = opts.status ?? 200
  const map = new Map(Object.entries(opts.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]))
  return {
    ok: status >= 200 && status < 300,
    status,
    url: opts.url ?? 'https://api.github.com/repos/xuanyuanchumo/dsh-plugin-git-dev-kb',
    headers: { get: (k) => map.get(String(k).toLowerCase()) ?? null },
    text: async () => (typeof data === 'string' ? data : JSON.stringify(data)),
  }
}

test('web guard：非回环连接 / 非法 Host / 跨源 / 跨站 一律 403 forbidden_origin', async () => {
  const api = makeApi()
  const cases = [
    mockReq({ socket: { remoteAddress: '192.168.1.5' } }),
    mockReq({ socket: { remoteAddress: '::ffff:10.0.0.8' } }),
    mockReq({ headers: { host: 'evil.example:3000' } }),
    mockReq({ headers: { host: 'localhost:3000', origin: 'http://evil.example:3000' } }),
    mockReq({ headers: { host: 'localhost:3000', origin: 'null' } }),
    mockReq({ headers: { 'sec-fetch-site': 'cross-site' } }),
    mockReq({ headers: { host: 'localhost:3000', origin: 'http://localhost:4000' } }),
    mockReq({ headers: { host: '127.0.0.1:0' } }),
    mockReq({ headers: { host: '127.0.0.1:65536' } }),
    mockReq({ headers: { host: '127.0.0.1:00080' } }),
    mockReq({ socket: { remoteAddress: '::1' }, headers: { host: '[::1]:99999' } }),
  ]
  for (const req of cases) {
    const res = await call(api, req)
    assert.equal(res.status, 403)
    assert.equal(res.body.ok, false)
    assert.equal(res.body.error.code, 'forbidden_origin')
    assert.equal(res.headers['cache-control'], 'no-store')
    assert.equal(res.headers['x-content-type-options'], 'nosniff')
    assert.equal(res.headers['x-frame-options'], 'DENY')
    assert.match(res.headers['x-request-id'], /^[a-f0-9]{8}$/)
  }
  api.dispose()
})

test('web guard：回环 IPv4/IPv6、同源、无 Origin、桌面 dsh-app://app 均放行', async () => {
  const api = makeApi()
  const okCases = [
    mockReq(),
    mockReq({ socket: { remoteAddress: '::1' }, headers: { host: '[::1]:3000', origin: 'http://[::1]:3000' } }),
    mockReq({ socket: { remoteAddress: '::ffff:127.0.0.1' }, headers: { host: 'localhost:3000' } }),
    mockReq({ headers: { host: 'localhost:3000', origin: 'http://localhost:3000' } }),
    mockReq({ headers: { origin: 'dsh-app://app' } }),
    { ...mockReq(), headers: { host: '127.0.0.1:3000' } },
    mockReq({ headers: { host: '127.0.0.1:65535', origin: 'http://127.0.0.1:65535' } }),
  ]
  for (const req of okCases) {
    const res = await call(api, req)
    assert.equal(res.status, 200, JSON.stringify(res.body))
    assert.equal(res.body.ok, true)
  }
  api.dispose()
})

test('web guard：只读 GET，POST/HEAD/PUT 返回 405 + Allow: GET；未知路由 404', async () => {
  const api = makeApi()
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    const res = await call(api, mockReq({ method }))
    assert.equal(res.status, 405)
    assert.equal(res.headers.allow, 'GET')
    assert.equal(res.body.error.code, 'method_not_allowed')
  }
  const unknown = await call(api, mockReq({ url: '/api/git-dev-kb/nope' }))
  assert.equal(unknown.status, 404)
  assert.equal(unknown.body.error.code, 'not_found')
  api.dispose()
})

test('令牌桶限流：连续超过 burst 后返回 429 rate_limited + retry-after', async () => {
  const api = makeApi()
  let last = null
  for (let i = 0; i < 41; i += 1) last = await call(api, mockReq())
  assert.equal(last.status, 429)
  assert.equal(last.body.error.code, 'rate_limited')
  assert.ok(Number(last.headers['retry-after']) >= 1)
  api.dispose()
})

test('overview：汇总知识库/反馈/观测/UI 配置，version 与字段齐备，无外网请求', async () => {
  let fetchCalls = 0
  const obs = {
    enabled: () => true,
    retentionDays: () => 30,
    readStats: () => ({ windowDays: 7, activeDays: 2, searches: 5, emptySearches: 1, hits: 9, checks: 4, checksPassed: 3, passRate: 0.75, gates: { pass: 2, ask: 1, failOpen: 0, failClosed: 0 }, topViolations: [{ ruleId: 'GIT-001', count: 2 }], degraded: 1, exceptions: 0, invalidArgs: 1, updatedAt: '2026-12-26T00:00:00.000Z' }),
  }
  const api = makeApi({ obs, fetchImpl: async () => { fetchCalls++; throw new Error('should not fetch') } })
  const res = await call(api, mockReq())
  assert.equal(res.status, 200)
  const data = res.body.data
  assert.equal(data.version, '9.9.9-test')
  assert.equal(typeof data.generatedAt, 'string')
  assert.ok(data.kb.entries > 0)
  assert.ok(data.kb.rules > 0)
  assert.equal(typeof data.kb.stale, 'number')
  assert.equal(data.feedback.events, 0)
  assert.equal(data.feedback.groups, 0)
  assert.equal(data.observability.enabled, true)
  assert.equal(data.observability.passRate, 0.75)
  assert.equal(data.observability.topViolations[0].ruleId, 'GIT-001')
  assert.equal(data.ui.enabled, true)
  assert.equal(data.ui.githubEnabled, true)
  assert.equal(data.github.repo, 'xuanyuanchumo/dsh-plugin-git-dev-kb')
  assert.equal(fetchCalls, 0, 'overview 不触发 GitHub 外网请求')
  api.dispose()
})

test('ui.enabled=false：返回 503 ui_disabled，但 /github 也在守卫后统一拒绝', async () => {
  const api = makeApi({ uiConfig: { enabled: false, github: true, repo: '' } })
  for (const url of ['/api/git-dev-kb/overview', '/api/git-dev-kb/kb/search', '/api/git-dev-kb/github']) {
    const res = await call(api, mockReq({ url }))
    assert.equal(res.status, 503)
    assert.equal(res.body.error.code, 'ui_disabled')
  }
  api.dispose()
})

test('kb/search：空查询列表模式、关键词搜索、authority 校验、topK 边界与查询长度拒绝', async () => {
  const api = makeApi()
  const listed = await call(api, mockReq({ url: '/api/git-dev-kb/kb/search' }))
  assert.equal(listed.status, 200)
  assert.equal(listed.body.data.mode, 'list')
  assert.ok(listed.body.data.hits.length > 10)
  const hit = listed.body.data.hits[0]
  for (const key of ['id', 'title', 'type', 'authority', 'snippet', 'tags', 'stale']) assert.ok(key in hit, `列表条目缺字段 ${key}`)

  const searched = await call(api, mockReq({ url: '/api/git-dev-kb/kb/search?q=commit&topK=3' }))
  assert.equal(searched.status, 200)
  assert.equal(searched.body.data.mode, 'search')
  assert.ok(searched.body.data.hits.length >= 1 && searched.body.data.hits.length <= 3)
  assert.ok(searched.body.data.hits[0].score > 0)

  const badAuthority = await call(api, mockReq({ url: '/api/git-dev-kb/kb/search?q=commit&authority=bogus' }))
  assert.equal(badAuthority.status, 400)
  assert.equal(badAuthority.body.error.code, 'invalid_authority')

  const official = await call(api, mockReq({ url: '/api/git-dev-kb/kb/search?q=plugin&authority=official&topK=999' }))
  assert.equal(official.status, 200)
  assert.ok(official.body.data.hits.length <= 40)
  for (const item of official.body.data.hits) assert.equal(item.authority, 'official')

  const officialList = await call(api, mockReq({ url: '/api/git-dev-kb/kb/search?authority=official&topK=999' }))
  assert.equal(officialList.status, 200)
  assert.equal(officialList.body.data.mode, 'list')
  assert.ok(officialList.body.data.hits.length > 0)
  for (const item of officialList.body.data.hits) {
    assert.equal(item.authority, 'official')
    assert.ok('layer' in item)
  }
  const mixedList = await call(api, mockReq({ url: '/api/git-dev-kb/kb/search?authority=mixed' }))
  assert.ok(mixedList.body.data.hits.some((item) => item.id === 'security/pnpm-supply-chain'), '新 pnpm 知识条目应在列表检索中可见')
  const badEmptyAuthority = await call(api, mockReq({ url: '/api/git-dev-kb/kb/search?authority=bogus' }))
  assert.equal(badEmptyAuthority.status, 400)
  assert.equal(badEmptyAuthority.body.error.code, 'invalid_authority')
  assert.ok(searched.body.data.hits.every((item) => 'layer' in item), '搜索命中需带 layer 字段')
  assert.ok(searched.body.data.hits.every((item) => 'type' in item && 'tags' in item))

  const tooLong = await call(api, mockReq({ url: `/api/git-dev-kb/kb/search?q=${'x'.repeat(1001)}` }))
  assert.equal(tooLong.status, 400)
  assert.equal(tooLong.body.error.code, 'query_too_long')
  api.dispose()
})

test('kb/entry：非法 id 400、不存在 404、有效条目返回 raw Markdown 与截断边界', async () => {
  const api = makeApi()
  const missing = await call(api, mockReq({ url: '/api/git-dev-kb/kb/entry' }))
  assert.equal(missing.status, 400)
  assert.equal(missing.body.error.code, 'invalid_entry_id')
  const traversal = await call(api, mockReq({ url: '/api/git-dev-kb/kb/entry?id=../package.json' }))
  assert.equal(traversal.status, 400)
  const notFound = await call(api, mockReq({ url: '/api/git-dev-kb/kb/entry?id=no.such.entry' }))
  assert.equal(notFound.status, 404)
  assert.equal(notFound.body.error.code, 'entry_not_found')

  const listed = await call(api, mockReq({ url: '/api/git-dev-kb/kb/search?topK=1' }))
  const id = listed.body.data.hits[0].id
  const detail = await call(api, mockReq({ url: `/api/git-dev-kb/kb/entry?id=${encodeURIComponent(id)}` }))
  assert.equal(detail.status, 200)
  assert.equal(detail.body.data.entry.id, id)
  assert.equal(typeof detail.body.data.body, 'string')
  assert.ok(!/^\s*1\|/.test(detail.body.data.body), 'raw 模式不应带行号前缀')
  assert.ok(!detail.body.data.body.startsWith('---'), '详情正文应去除 YAML frontmatter')
  assert.ok(!/^id:\s/m.test(detail.body.data.body.slice(0, 200)), '元数据不应重复混入正文')
  assert.ok(detail.body.data.body.trim().length > 0)
  assert.ok(detail.body.data.totalLines >= detail.body.data.endLine)
  assert.equal(typeof detail.body.data.truncated, 'boolean')
  api.dispose()
})

test('github：ui.github=false 返回 disabled 且零外网；启用时只 GET api.github.com 并规整 DTO', async () => {
  let calls = []
  const repoData = { full_name: 'xuanyuanchumo/dsh-plugin-git-dev-kb', description: 'KB', stargazers_count: 7, forks_count: 2, subscribers_count: 3, open_issues_count: 1, language: 'JavaScript', license: { spdx_id: 'MIT' }, default_branch: 'main', html_url: 'https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb', topics: ['dsh', 'knowledge'] }
  const releases = [{ tag_name: 'v0.17.0-rc.1', name: '0.17.0-rc.1', published_at: '2026-12-28T00:00:00Z', html_url: 'https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb/releases/tag/v0.17.0-rc.1', prerelease: true }, { tag_name: 'v0.16.0', name: '0.16.0', published_at: '2026-12-26T00:00:00Z', html_url: 'https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb/releases/tag/v0.16.0', prerelease: false }]
  const commits = [{ sha: 'abcdef1234567890', html_url: 'https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb/commit/abcdef1234567890', commit: { message: 'feat: panel\n\nbody', author: { name: 'Xuan', date: '2026-12-26T01:00:00Z' } }, author: { login: 'xuanyuanchumo' } }]
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    if (url.endsWith('/releases?per_page=3')) return jsonResponse(releases, { url })
    if (url.endsWith('/commits?per_page=5')) return jsonResponse(commits, { url })
    return jsonResponse(repoData, { url })
  }
  const api = makeApi({ fetchImpl })
  const res = await call(api, mockReq({ url: '/api/git-dev-kb/github' }))
  assert.equal(res.status, 200)
  const snap = res.body.data
  assert.equal(snap.enabled, true)
  assert.equal(snap.available, true)
  assert.equal(snap.data.repo.stars, 7)
  assert.equal(snap.data.repo.license, 'MIT')
  assert.equal(snap.data.latestRelease.tag, 'v0.16.0', '预发布不能覆盖正式 latest')
  assert.equal(snap.data.releases[0].tag, 'v0.17.0-rc.1')
  assert.equal(snap.data.releases[0].prerelease, true)
  assert.equal(snap.data.commits[0].shaShort, 'abcdef1')
  assert.equal(snap.data.commits[0].message, 'feat: panel')
  assert.equal(calls.length, 3)
  for (const c of calls) {
    assert.ok(c.url.startsWith('https://api.github.com/repos/xuanyuanchumo/dsh-plugin-git-dev-kb'))
    assert.equal(c.init.method, 'GET')
    assert.equal(c.init.credentials, undefined)
    assert.equal(c.init.headers.authorization, undefined)
    assert.ok(c.init.signal)
  }
  const cached = await call(api, mockReq({ url: '/api/git-dev-kb/github' }))
  assert.equal(cached.body.data.cached, true)
  assert.equal(calls.length, 3, 'TTL 内命中缓存不重复请求')
  api.dispose()

  const disabledApi = makeApi({ uiConfig: { enabled: true, github: false, repo: '' }, fetchImpl: async () => { throw new Error('must not fetch') } })
  const disabled = await call(disabledApi, mockReq({ url: '/api/git-dev-kb/github' }))
  assert.equal(disabled.status, 200)
  assert.equal(disabled.body.data.enabled, false)
  assert.equal(disabled.body.data.reason, 'disabled')
  disabledApi.dispose()
})

test('github：上游失败时 fail-soft 返回 available:false 不抛 500', async () => {
  const api = makeApi({ fetchImpl: async () => { throw new Error('offline') } })
  const res = await call(api, mockReq({ url: '/api/git-dev-kb/github' }))
  assert.equal(res.status, 200)
  assert.equal(res.body.data.available, false)
  assert.equal(res.body.data.error.code, 'github_unreachable')
  api.dispose()
})

test('dispose：卸载后请求返回 503 plugin_disposed，幂等调用不抛', async () => {
  const api = makeApi()
  api.dispose()
  api.dispose()
  const res = await call(api, mockReq())
  assert.equal(res.status, 503)
  assert.equal(res.body.error.code, 'plugin_disposed')
})

test('githubClient 构造与路由解耦：可注入自定义 client 并在 dispose 时释放', async () => {
  let disposed = 0
  const fakeGithub = createGithubClient({ repo: 'xuanyuanchumo/dsh-plugin-git-dev-kb', fetchImpl: async () => { throw new Error('x') } })
  const originalDispose = fakeGithub.dispose
  fakeGithub.dispose = () => { disposed++; originalDispose() }
  const api = makeApi({ githubClient: fakeGithub })
  assert.equal(api.githubClient, fakeGithub)
  api.dispose()
  assert.equal(disposed, 1)
})
