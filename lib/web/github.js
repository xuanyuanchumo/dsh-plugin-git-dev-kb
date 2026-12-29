/**
 * GitHub 公开仓库信息客户端（Host 侧、只读、匿名、无凭证）。
 *
 * 安全与边界：
 *   - 仓库坐标由配置/package.json 解析并白名单校验（owner/repo），绝不接受请求参数拼接，杜绝 SSRF；
 *   - 仅 GET https://api.github.com/repos/{owner}/{repo}(/releases|/commits)，不携带 Cookie/Token/本地凭证；
 *   - 6s 超时、单响应 256 KiB 封顶（流式累计超限立即取消读取）、10 分钟内存缓存 + ETag 条件请求、
 *     刷新最小间隔 15s、失败后 30s 退避（避免离线/限流时每次面板请求都外呼）；
 *   - 失败 fail-soft：返回上次缓存并标记 stale/error，无缓存时返回 available:false，不让面板白屏；
 *   - dispose 中止全部在途请求并清空缓存，无常驻定时器。
 * @module lib/web/github
 */

export const DEFAULT_GITHUB_REPO = 'xuanyuanchumo/dsh-plugin-git-dev-kb'
export const GITHUB_CACHE_TTL_MS = 10 * 60 * 1000
export const GITHUB_MIN_REFRESH_MS = 15 * 1000
export const GITHUB_TIMEOUT_MS = 6000
export const GITHUB_MAX_RESPONSE_BYTES = 256 * 1024
export const GITHUB_FAILURE_BACKOFF_MS = 30 * 1000
const REPO_RE = /^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/

function str(value, max = 200) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
}

function count(value) {
  const n = Math.floor(Number(value))
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** 从仓库 URL 或配置覆盖解析 GitHub owner/repo；无效返回 null。 */
export function resolveGithubRepo(packageRepoUrl, override) {
  const rawOverride = typeof override === 'string' ? override.trim() : ''
  if (rawOverride) return REPO_RE.test(rawOverride) && !rawOverride.includes('..') ? rawOverride : null
  const raw = String(packageRepoUrl ?? '').trim()
  const m = /github\.com[:/]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:[#/].*)?$/i.exec(raw)
  if (!m) return null
  const repo = `${m[1]}/${m[2]}`
  return REPO_RE.test(repo) && !repo.includes('..') ? repo : DEFAULT_GITHUB_REPO
}

export function githubWebUrl(repo) {
  return `https://github.com/${repo}`
}

function safeGithubUrl(raw, fallback = null) {
  try {
    const u = new URL(String(raw ?? ''))
    if (u.protocol !== 'https:') return fallback
    if (u.hostname !== 'github.com' && u.hostname !== 'www.github.com') return fallback
    return u.href
  } catch {
    return fallback
  }
}

function errorInfo(err) {
  const code = typeof err?.code === 'string' && /^[a-z0-9_]{1,40}$/.test(err.code) ? err.code : 'github_error'
  return { code, message: str(err?.message || 'GitHub 信息暂不可用', 160) }
}

function makeError(code, message, status) {
  const err = new Error(message)
  err.code = code
  err.status = status
  return err
}

function normalizeRepo(raw, repo) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const licenseRaw = r.license && typeof r.license === 'object' ? r.license : null
  const topics = Array.isArray(r.topics) ? r.topics.slice(0, 8).map((t) => str(t, 32)).filter(Boolean) : []
  return {
    fullName: repo,
    description: str(r.description, 300),
    htmlUrl: safeGithubUrl(r.html_url, githubWebUrl(repo)),
    homepage: safeGithubUrl(r.homepage, null),
    stars: count(r.stargazers_count),
    forks: count(r.forks_count),
    watchers: count(r.subscribers_count ?? r.watchers_count),
    openIssues: count(r.open_issues_count),
    language: str(r.language, 40) || null,
    license: licenseRaw ? str(licenseRaw.spdx_id || licenseRaw.name, 40) || null : null,
    defaultBranch: str(r.default_branch, 80) || 'main',
    archived: r.archived === true,
    topics,
    createdAt: str(r.created_at, 32) || null,
    updatedAt: str(r.updated_at, 32) || null,
    pushedAt: str(r.pushed_at, 32) || null,
  }
}

function normalizeReleases(raw, repo) {
  if (!Array.isArray(raw)) return []
  const out = []
  for (const item of raw) {
    if (!item || typeof item !== 'object' || item.draft === true) continue
    const tag = str(item.tag_name, 80)
    if (!tag) continue
    out.push({
      tag,
      name: str(item.name, 120) || tag,
      publishedAt: str(item.published_at, 32) || null,
      htmlUrl: safeGithubUrl(item.html_url, `${githubWebUrl(repo)}/releases`),
      prerelease: item.prerelease === true,
    })
    if (out.length >= 3) break
  }
  return out
}

function normalizeCommits(raw, repo) {
  if (!Array.isArray(raw)) return []
  const out = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const sha = str(item.sha, 40)
    if (!/^[a-f0-9]{7,40}$/i.test(sha)) continue
    const commit = item.commit && typeof item.commit === 'object' ? item.commit : {}
    const author = item.author && typeof item.author === 'object' ? item.author : null
    const message = String(commit.message ?? '').split(/\r?\n/)[0]
    out.push({
      shaShort: sha.slice(0, 7),
      message: str(message, 120) || '(no message)',
      author: str(author?.login || commit.author?.name, 60) || 'unknown',
      date: str(commit.author?.date || commit.committer?.date, 32) || null,
      htmlUrl: safeGithubUrl(item.html_url, `${githubWebUrl(repo)}/commit/${sha}`),
    })
    if (out.length >= 5) break
  }
  return out
}

function baseSnapshot(repo, extra = {}) {
  return {
    enabled: true,
    available: false,
    repo,
    repoUrl: githubWebUrl(repo),
    fetchedAt: null,
    cached: false,
    stale: false,
    data: null,
    warnings: [],
    error: null,
    ...extra,
  }
}

/** 流式读取响应体并在超过 maxBytes 时立即取消流，避免无 Content-Length 的响应占满内存。 */
async function readBoundedText(res, maxBytes) {
  const body = res?.body
  if (body && typeof body.getReader === 'function') {
    const reader = body.getReader()
    const chunks = []
    let total = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value) continue
        const buf = Buffer.from(value.buffer ?? value, value.byteOffset ?? 0, value.byteLength ?? value.length)
        total += buf.length
        if (total > maxBytes) {
          try { await reader.cancel() } catch { /* 取消失败不影响错误分类 */ }
          throw makeError('github_response_too_large', 'GitHub API 响应过大', 0)
        }
        chunks.push(buf)
      }
    } finally {
      try { reader.releaseLock?.() } catch { /* 已释放 */ }
    }
    return Buffer.concat(chunks, total).toString('utf8')
  }
  let text
  try {
    text = await res.text()
  } catch {
    throw makeError('github_unreachable', '读取 GitHub API 响应失败', 0)
  }
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw makeError('github_response_too_large', 'GitHub API 响应过大', 0)
  }
  return text
}

/**
 * @param {{ repo?: string, fetchImpl?: Function, now?: () => number, ttlMs?: number,
 *   minRefreshMs?: number, timeoutMs?: number, maxBytes?: number, failureBackoffMs?: number }} [deps]
 */
export function createGithubClient(deps = {}) {
  const repo = REPO_RE.test(deps.repo ?? '') ? deps.repo : DEFAULT_GITHUB_REPO
  const fetchImpl = typeof deps.fetchImpl === 'function' ? deps.fetchImpl : globalThis.fetch
  const now = typeof deps.now === 'function' ? deps.now : () => Date.now()
  const ttlMs = Number.isFinite(deps.ttlMs) ? deps.ttlMs : GITHUB_CACHE_TTL_MS
  const minRefreshMs = Number.isFinite(deps.minRefreshMs) ? deps.minRefreshMs : GITHUB_MIN_REFRESH_MS
  const timeoutMs = Number.isFinite(deps.timeoutMs) ? deps.timeoutMs : GITHUB_TIMEOUT_MS
  const maxBytes = Number.isFinite(deps.maxBytes) ? deps.maxBytes : GITHUB_MAX_RESPONSE_BYTES
  const failureBackoffMs = Number.isFinite(deps.failureBackoffMs) ? deps.failureBackoffMs : GITHUB_FAILURE_BACKOFF_MS
  const etags = new Map()
  let snapshot = null
  let fetchedAtMs = 0
  let lastAttemptMs = 0
  let failureSnapshot = null
  let lastFailureMs = 0
  let inflight = null
  let disposed = false
  const controllers = new Set()

  async function fetchOne(pathname, signal) {
    const url = `https://api.github.com${pathname}`
    const headers = {
      accept: 'application/vnd.github+json',
      'user-agent': 'dsh-plugin-git-dev-kb',
      'x-github-api-version': '2022-11-28',
    }
    const cached = etags.get(pathname)
    if (cached?.etag) headers['if-none-match'] = cached.etag
    let res
    try {
      res = await fetchImpl(url, { method: 'GET', headers, signal, redirect: 'manual' })
    } catch (err) {
      if (err?.name === 'AbortError' || err?.name === 'TimeoutError') throw makeError('github_timeout', 'GitHub API 请求超时', 0)
      throw makeError('github_unreachable', '无法连接 GitHub API（离线或网络受限）', 0)
    }
    if (res.status === 304 && cached) return cached.data
    if (res.status >= 300 && res.status < 400) {
      throw makeError('github_unexpected_redirect', 'GitHub API 返回了非预期重定向', res.status)
    }
    if (res.status === 403 || res.status === 429) {
      const remaining = res.headers?.get?.('x-ratelimit-remaining')
      if (res.status === 429 || remaining === '0') throw makeError('github_rate_limited', 'GitHub API 匿名配额受限，请稍后再试', res.status)
    }
    if (res.status === 404) throw makeError('github_not_found', 'GitHub 仓库不存在或不可公开访问', 404)
    if (!res.ok) throw makeError('github_http_error', `GitHub API 返回 HTTP ${res.status}`, res.status)
    if (res.url) {
      try {
        if (new URL(res.url).hostname !== 'api.github.com') throw makeError('github_unexpected_redirect', 'GitHub API 重定向到非预期主机', 0)
      } catch (err) {
        if (err?.code) throw err
      }
    }
    const declared = Number(res.headers?.get?.('content-length'))
    if (Number.isFinite(declared) && declared > maxBytes) throw makeError('github_response_too_large', 'GitHub API 响应过大', 0)
    const text = await readBoundedText(res, maxBytes)
    let data
    try {
      data = JSON.parse(text)
    } catch {
      throw makeError('github_bad_json', 'GitHub API 返回了无法解析的内容', 0)
    }
    const etag = res.headers?.get?.('etag')
    if (etag) etags.set(pathname, { etag, data })
    return data
  }

  function staleFromError(error) {
    if (snapshot) return { ...snapshot, cached: true, stale: true, error }
    return baseSnapshot(repo, { error })
  }

  async function runFetch() {
    const controller = new AbortController()
    controllers.add(controller)
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    if (typeof timer.unref === 'function') timer.unref()
    lastAttemptMs = now()
    try {
      const paths = [
        `/repos/${repo}`,
        `/repos/${repo}/releases?per_page=3`,
        `/repos/${repo}/commits?per_page=5`,
      ]
      const [repoRes, relRes, comRes] = await Promise.allSettled(paths.map((p) => fetchOne(p, controller.signal)))
      if (repoRes.status === 'rejected') return staleFromError(errorInfo(repoRes.reason))
      const warnings = []
      let releases = []
      let commits = []
      if (relRes.status === 'fulfilled') releases = normalizeReleases(relRes.value, repo)
      else warnings.push(errorInfo(relRes.reason).code)
      if (comRes.status === 'fulfilled') commits = normalizeCommits(comRes.value, repo)
      else warnings.push(errorInfo(comRes.reason).code)
      const ms = now()
      // “最新发布”只指向正式版：最新条目可能是预发布，不能把预发布标成 latest。
      const latestRelease = releases.find((r) => !r.prerelease) ?? null
      snapshot = baseSnapshot(repo, {
        available: true,
        fetchedAt: new Date(ms).toISOString(),
        cached: false,
        data: {
          repo: normalizeRepo(repoRes.value, repo),
          latestRelease,
          releases,
          commits,
        },
        warnings,
      })
      fetchedAtMs = ms
      return snapshot
    } catch (err) {
      return staleFromError(errorInfo(err))
    } finally {
      clearTimeout(timer)
      controllers.delete(controller)
    }
  }

  /** 取快照；缓存命中直接返回，并发请求合并为一次在途任务，刷新受最小间隔保护。 */
  function get(opts = {}) {
    if (disposed) return Promise.resolve(baseSnapshot(repo, { error: { code: 'client_disposed', message: '插件已卸载，数据接口不可用' } }))
    const ms = now()
    if (!opts.refresh && snapshot && ms - fetchedAtMs < ttlMs) {
      return Promise.resolve({ ...snapshot, cached: true })
    }
    if (inflight) return inflight
    if (!opts.refresh && failureSnapshot && ms - lastFailureMs < failureBackoffMs) {
      return Promise.resolve({ ...failureSnapshot, cached: true, failureBackoff: true })
    }
    if (opts.refresh && snapshot && ms - lastAttemptMs < minRefreshMs) {
      return Promise.resolve({ ...snapshot, cached: true, refreshThrottled: true })
    }
    inflight = runFetch()
      .then((snap) => {
        if (snap && snap.error) {
          failureSnapshot = snap
          lastFailureMs = now()
        } else {
          failureSnapshot = null
          lastFailureMs = 0
        }
        return snap
      })
      .finally(() => { inflight = null })
    return inflight
  }

  function dispose() {
    disposed = true
    for (const controller of controllers) {
      try { controller.abort() } catch { /* 已结束 */ }
    }
    controllers.clear()
    etags.clear()
    snapshot = null
    failureSnapshot = null
    lastFailureMs = 0
    inflight = null
  }

  return { repo, repoUrl: githubWebUrl(repo), get, dispose }
}
