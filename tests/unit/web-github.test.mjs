// GitHub 只读客户端：SSRF 白名单、缓存/ETag/节流/并发合并、错误分类、stale fail-soft 与卸载中止。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createGithubClient, resolveGithubRepo, githubWebUrl, DEFAULT_GITHUB_REPO,
  GITHUB_CACHE_TTL_MS, GITHUB_MIN_REFRESH_MS,
} from '../../lib/web/github.js'

const REPO = 'xuanyuanchumo/dsh-plugin-git-dev-kb'

function response(data, opts = {}) {
  const status = opts.status ?? 200
  const map = new Map(Object.entries(opts.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]))
  const text = typeof data === 'string' ? data : JSON.stringify(data)
  return {
    ok: status >= 200 && status < 300,
    status,
    url: opts.url ?? `https://api.github.com/repos/${REPO}`,
    headers: { get: (k) => map.get(String(k).toLowerCase()) ?? null },
    text: async () => text,
  }
}

const REPO_JSON = {
  full_name: REPO, description: 'KB\npanel', stargazers_count: 7, forks_count: 2, subscribers_count: 3,
  open_issues_count: 1, language: 'JavaScript', license: { spdx_id: 'MIT' }, default_branch: 'main',
  html_url: `https://github.com/${REPO}`, homepage: 'https://evil.example/doc', topics: Array.from({ length: 10 }, (_, i) => `t${i}`),
  archived: false, pushed_at: '2026-12-26T00:00:00Z',
}
const RELEASES_JSON = [
  { tag_name: 'v0.16.0', name: '0.16.0', published_at: '2026-12-26T00:00:00Z', html_url: `https://github.com/${REPO}/releases/tag/v0.16.0`, prerelease: false },
  { tag_name: 'v0.17.0-rc.1', name: '', published_at: null, html_url: `https://github.com/${REPO}/releases/tag/v0.17.0-rc.1`, prerelease: true },
  { tag_name: '', name: 'skip' },
  { tag_name: 'draft', draft: true },
]
const COMMITS_JSON = [
  { sha: 'abcdef1234567890abcdef', html_url: `https://github.com/${REPO}/commit/abcdef1234567890abcdef`, commit: { message: 'feat: panel\n\nbody', author: { name: 'Xuan', date: '2026-12-26T01:00:00Z' } }, author: { login: 'xuanyuanchumo' } },
  { sha: 'zzz', commit: { message: 'invalid sha' } },
]

function router(handler) {
  const calls = []
  const fn = async (url, init) => {
    calls.push({ url, init })
    return handler(url, init, calls.length)
  }
  fn.calls = calls
  return fn
}

function okHandler(url) {
  if (url.includes('/releases')) return response(RELEASES_JSON, { url })
  if (url.includes('/commits')) return response(COMMITS_JSON, { url })
  return response(REPO_JSON, { headers: { etag: '"r1"' }, url })
}

test('resolveGithubRepo：package.json URL / override 白名单 / 非法值拒绝', () => {
  assert.equal(resolveGithubRepo('git+https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb.git'), REPO)
  assert.equal(resolveGithubRepo('https://github.com/a/b#readme'), 'a/b')
  assert.equal(resolveGithubRepo('', 'other/repo'), 'other/repo')
  assert.equal(resolveGithubRepo('', 'bad/repo/extra'), null)
  assert.equal(resolveGithubRepo('', '../etc/passwd'), null)
  assert.equal(resolveGithubRepo('https://gitlab.com/a/b'), null)
  assert.equal(githubWebUrl(REPO), `https://github.com/${REPO}`)
  assert.equal(DEFAULT_GITHUB_REPO, REPO)
})

test('githubClient：首次拉取规整 DTO，隐藏 HTML 清洗/草稿过滤/话题截断/安全 URL 回退', async () => {
  const fetchImpl = router(okHandler)
  const client = createGithubClient({ repo: REPO, fetchImpl, now: () => 1000 })
  const snap = await client.get()
  assert.equal(snap.enabled, true)
  assert.equal(snap.available, true)
  assert.equal(snap.cached, false)
  assert.equal(snap.stale, false)
  assert.equal(snap.data.repo.fullName, REPO)
  assert.equal(snap.data.repo.description, 'KB panel')
  assert.equal(snap.data.repo.stars, 7)
  assert.equal(snap.data.repo.homepage, null, '非 github 主机 homepage 被丢弃')
  assert.equal(snap.data.repo.topics.length, 8)
  assert.equal(snap.data.releases.length, 2)
  assert.deepEqual(snap.data.releases.map((r) => r.tag), ['v0.16.0', 'v0.17.0-rc.1'])
  assert.equal(snap.data.latestRelease.tag, 'v0.16.0')
  assert.equal(snap.data.commits.length, 1)
  assert.equal(snap.data.commits[0].shaShort, 'abcdef1')
  assert.equal(snap.data.commits[0].message, 'feat: panel')
  assert.equal(snap.data.commits[0].author, 'xuanyuanchumo')
  assert.equal(fetchImpl.calls.length, 3)
  for (const c of fetchImpl.calls) {
    assert.ok(c.url.startsWith(`https://api.github.com/repos/${REPO}`))
    assert.equal(c.init.method, 'GET')
    assert.equal(c.init.redirect, 'manual', '不自动跟随重定向')
    assert.equal(c.init.headers.authorization, undefined)
    assert.equal(c.init.headers['x-github-api-version'], '2022-11-28')
  }
  client.dispose()
})

test('githubClient：TTL 缓存、强制刷新最小间隔节流，超时后带 If-None-Match 并复用 304 缓存', async () => {
  let now = 1_000_000
  const fetchImpl = router((url, init) => {
    if (init.headers['if-none-match']) return response(null, { status: 304, url })
    return okHandler(url)
  })
  const client = createGithubClient({ repo: REPO, fetchImpl, now: () => now })
  const first = await client.get()
  assert.equal(first.cached, false)
  const cached = await client.get()
  assert.equal(cached.cached, true)
  assert.equal(fetchImpl.calls.length, 3)

  const throttled = await client.get({ refresh: true })
  assert.equal(throttled.cached, true)
  assert.equal(throttled.refreshThrottled, true)
  assert.equal(fetchImpl.calls.length, 3, '最小刷新间隔内不发请求')

  now += Math.max(GITHUB_CACHE_TTL_MS, GITHUB_MIN_REFRESH_MS) + 1
  const before = fetchImpl.calls.length
  const refreshed = await client.get({ refresh: true })
  assert.equal(refreshed.available, true)
  assert.equal(refreshed.cached, false)
  assert.equal(fetchImpl.calls.length, before + 3)
  const conditional = fetchImpl.calls.slice(before)
  assert.equal(conditional[0].init.headers['if-none-match'], '"r1"', '仓库请求带 ETag 条件头')
  assert.equal(refreshed.data.repo.stars, 7)
  client.dispose()
})

test('githubClient：并发 get 合并为一次在途任务', async () => {
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const fetchImpl = router(async (url) => { await gate; return okHandler(url) })
  const client = createGithubClient({ repo: REPO, fetchImpl, now: () => 5000 })
  const p1 = client.get()
  const p2 = client.get()
  release()
  const [a, b] = await Promise.all([p1, p2])
  assert.equal(fetchImpl.calls.length, 3)
  assert.equal(a.available, true)
  assert.equal(b.available, true)
  client.dispose()
})

test('githubClient：错误分类（不可达/超时/限流/404/HTTP/重定向/过大/坏 JSON）', async () => {
  const cases = [
    ['github_unreachable', async () => { throw new Error('offline') }],
    ['github_rate_limited', async (url) => response({}, { status: 403, headers: { 'x-ratelimit-remaining': '0' }, url })],
    ['github_rate_limited', async (url) => response({}, { status: 429, url })],
    ['github_not_found', async (url) => response({}, { status: 404, url })],
    ['github_http_error', async (url) => response({}, { status: 500, url })],
    ['github_unexpected_redirect', async (url) => response({}, { status: 301, url, headers: { location: 'https://evil.example/x' } })],
    ['github_unexpected_redirect', async (url) => response(REPO_JSON, { status: 200, url: 'https://evil.example/repo' })],
    ['github_response_too_large', async (url) => response(REPO_JSON, { headers: { 'content-length': String(1024 * 1024) }, url })],
    ['github_bad_json', async (url) => response('not-json', { url })],
  ]
  for (const [code, impl] of cases) {
    const client = createGithubClient({ repo: REPO, fetchImpl: impl, now: () => 1 })
    const snap = await client.get()
    assert.equal(snap.available, false, code)
    assert.equal(snap.error.code, code)
    client.dispose()
  }
})

test('githubClient：请求超时触发 AbortController → github_timeout，且不残留定时器', async (t) => {
  const keepAlive = setInterval(() => {}, 10)
  t.after(() => clearInterval(keepAlive))
  const fetchImpl = (url, init) => new Promise((_, reject) => {
    init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
  })
  const client = createGithubClient({ repo: REPO, fetchImpl, now: () => 1, timeoutMs: 10 })
  const snap = await client.get()
  assert.equal(snap.available, false)
  assert.equal(snap.error.code, 'github_timeout')
  client.dispose()
})

test('githubClient：失败时保留旧缓存并标记 stale；部分子请求失败进入 warnings', async () => {
  let fail = false
  let partial = false
  const fetchImpl = router(async (url) => {
    if (fail) throw new Error('offline')
    if (partial && url.includes('/releases')) return response({}, { status: 500, url })
    return okHandler(url)
  })
  let now = 1000
  const client = createGithubClient({ repo: REPO, fetchImpl, now: () => now, ttlMs: 1000, minRefreshMs: 1 })
  const first = await client.get()
  assert.equal(first.available, true)
  now += 100
  const cached = await client.get()
  assert.equal(cached.cached, true)
  fail = true
  now += 2000
  const stale = await client.get({ refresh: true })
  assert.equal(stale.available, true)
  assert.equal(stale.cached, true)
  assert.equal(stale.stale, true)
  assert.equal(stale.error.code, 'github_unreachable')
  assert.equal(stale.data.repo.stars, 7)

  fail = false
  partial = true
  now += 100
  const partialSnap = await client.get({ refresh: true })
  assert.equal(partialSnap.available, true)
  assert.equal(partialSnap.stale, false)
  assert.deepEqual(partialSnap.warnings, ['github_http_error'])
  assert.deepEqual(partialSnap.data.releases, [])
  client.dispose()
})

test('githubClient：流式读取超过 maxBytes 立即 cancel 并分类为 github_response_too_large', async () => {
  let canceled = false
  const huge = {
    ok: true, status: 200, url: `https://api.github.com/repos/${REPO}`,
    headers: { get: () => null },
    body: {
      getReader() {
        let i = 0
        return {
          async read() {
            if (i++ === 0) return { done: false, value: new Uint8Array(64) }
            return { done: true }
          },
          async cancel() { canceled = true },
          releaseLock() {},
        }
      },
    },
  }
  const fetchImpl = async (url) => (url.endsWith('/releases?per_page=3') || url.endsWith('/commits?per_page=5')) ? okHandler(url) : huge
  const client = createGithubClient({ repo: REPO, fetchImpl, now: () => 1, maxBytes: 32 })
  const snap = await client.get()
  assert.equal(snap.available, false)
  assert.equal(snap.error.code, 'github_response_too_large')
  assert.equal(canceled, true, '超限后主动取消响应流')
  client.dispose()
})

test('githubClient：失败后进入退避期不重复外呼，显式刷新可绕过，退避到期后恢复拉取', async () => {
  let now = 1000
  let fail = true
  const fetchImpl = router(async (url) => {
    if (fail) throw new Error('offline')
    return okHandler(url)
  })
  const client = createGithubClient({ repo: REPO, fetchImpl, now: () => now, failureBackoffMs: 30_000, minRefreshMs: 1 })
  const first = await client.get()
  assert.equal(first.error.code, 'github_unreachable')
  assert.equal(fetchImpl.calls.length, 3)
  now += 100
  const backedOff = await client.get()
  assert.equal(backedOff.error.code, 'github_unreachable')
  assert.equal(backedOff.cached, true)
  assert.equal(backedOff.failureBackoff, true)
  assert.equal(fetchImpl.calls.length, 3, '退避期内不再外呼')
  now += 29_000
  await client.get()
  assert.equal(fetchImpl.calls.length, 3, '退避未到期仍不重复请求')
  now += 2_000
  fail = false
  const recovered = await client.get()
  assert.equal(recovered.available, true)
  assert.equal(recovered.cached, false)
  assert.equal(fetchImpl.calls.length, 6, '退避到期后自动重试并恢复')
  client.dispose()
})

test('githubClient：dispose 中止在途请求，后续 get 返回 client_disposed', async () => {
  let seenSignal = null
  const fetchImpl = (url, init) => {
    seenSignal = init.signal
    return new Promise((_, reject) => {
      init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    })
  }
  const client = createGithubClient({ repo: REPO, fetchImpl, now: () => 1, timeoutMs: 60000 })
  const pending = client.get()
  await new Promise((r) => setTimeout(r, 5))
  client.dispose()
  assert.equal(seenSignal.aborted, true)
  await pending
  const after = await client.get()
  assert.equal(after.available, false)
  assert.equal(after.error.code, 'client_disposed')
})
