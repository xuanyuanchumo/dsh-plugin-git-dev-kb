/**
 * 面板只读 HTTP 数据接口（挂载在宿主 webServer 的 /api/git-dev-kb 前缀下）。
 *
 * 路由（全部 GET，auth 由本模块严格守卫，声明为 anonymous 以兼容桌面 dsh-app:// 载体）：
 *   GET /api/git-dev-kb/overview       知识库/反馈/可观测性/配置总览（本地、无外网）
 *   GET /api/git-dev-kb/kb/search      条目列表或检索（?q=&authority=&topK=）
 *   GET /api/git-dev-kb/kb/entry       条目详情（?id=）
 *   GET /api/git-dev-kb/github         GitHub 公开信息（?refresh=1 强制刷新，受缓存与节流保护）
 *
 * 所有错误统一 `{ ok:false, error:{ code, message } }`，不泄露堆栈/本地路径/凭证；
 * dispose 后拒绝请求并中止在途 GitHub 请求。
 * @module lib/web/routes
 */

import { randomBytes } from 'node:crypto'
import { live } from '../live.js'
import { MAX_QUERY_CHARS } from '../input-limits.js'
import {
  API_BASE, createRateLimiter, isAllowedHost, isLoopback, isSameOrigin, sendError, sendJson,
} from './guard.js'
import { createGithubClient, githubWebUrl } from './github.js'
import { createOverviewProvider } from './overview.js'
import { getEntryDetail, searchKb } from './kb.js'
import { createFeedbackReader } from '../feedback/reader.js'

function truthy(value) {
  return value === '1' || value === 'true' || value === 'yes'
}

function createHttpError(status, code, message) {
  const err = new Error(message)
  err.httpStatus = status
  err.code = code
  return err
}

/**
 * @param {{ version: string, repo: string, kbRoot?: string, repoRoot?: string, uiConfig?: any,
 *   obs?: any, logger?: any, fetchImpl?: Function, sessionsRoot?: string, now?: () => number,
 *   githubClient?: any, feedbackReader?: any, overview?: any }} deps
 */
export function createWebApi(deps) {
  const uiConfig = deps.uiConfig && typeof deps.uiConfig === 'object' ? deps.uiConfig : {}
  const repo = deps.repo
  const limiter = createRateLimiter({ ratePerSec: 20, burst: 40, now: deps.now })
  const feedbackReader = deps.feedbackReader ?? createFeedbackReader({
    roots: deps.sessionsRoot ? [deps.sessionsRoot] : undefined,
    now: deps.now,
    logger: deps.logger,
  })
  const githubClient = deps.githubClient ?? createGithubClient({
    repo,
    fetchImpl: deps.fetchImpl,
    now: deps.now,
  })
  const overview = deps.overview ?? createOverviewProvider({
    version: deps.version,
    repo,
    kbRoot: deps.kbRoot,
    repoRoot: deps.repoRoot,
    obs: deps.obs,
    config: uiConfig,
    feedbackReader,
    now: deps.now,
  })
  let disposed = false
  let lastErrorLogAt = 0

  function logUnexpected(code, err) {
    const ms = typeof deps.now === 'function' ? deps.now() : Date.now()
    if (ms - lastErrorLogAt < 5000) return
    lastErrorLogAt = ms
    try {
      deps.logger?.warn?.(`git-dev-kb: 面板数据接口错误 ${code}: ${err instanceof Error ? err.message : String(err)}`)
      deps.obs?.recordException?.({ scope: 'web-api', code, message: err instanceof Error ? err.message : String(err) })
    } catch {
      // 日志/观测失败不影响响应
    }
  }

  async function dispatch(url, reqIdHeaders) {
    const pathname = url.pathname
    if (pathname === `${API_BASE}/overview`) {
      const refresh = truthy(url.searchParams.get('refresh'))
      return { status: 200, payload: { ok: true, data: overview.get({ refresh }) }, headers: reqIdHeaders }
    }
    if (pathname === `${API_BASE}/kb/search`) {
      const q = url.searchParams.get('q') ?? ''
      if (q.length > MAX_QUERY_CHARS) {
        throw createHttpError(400, 'query_too_long', `查询过长（上限 ${MAX_QUERY_CHARS} 字符）`)
      }
      const authority = (url.searchParams.get('authority') ?? '').trim().toLowerCase()
      const topKRaw = url.searchParams.get('topK')
      const topK = topKRaw === null ? undefined : Number(topKRaw)
      const data = searchKb({ query: q, authority, topK, kbRoot: deps.kbRoot })
      if (data.invalidAuthority) throw createHttpError(400, 'invalid_authority', data.note)
      delete data.invalidAuthority
      return { status: 200, payload: { ok: true, data }, headers: reqIdHeaders }
    }
    if (pathname === `${API_BASE}/kb/entry`) {
      const detail = getEntryDetail({ id: url.searchParams.get('id') ?? '', kbRoot: deps.kbRoot })
      if (!detail.ok) {
        const message = detail.code === 'invalid_entry_id' ? '条目 id 非法' : '未找到该知识条目'
        throw createHttpError(detail.status, detail.code, message)
      }
      const { ok: _ok, ...data } = detail
      return { status: 200, payload: { ok: true, data }, headers: reqIdHeaders }
    }
    if (pathname === `${API_BASE}/github`) {
      if (live(uiConfig.github) === false) {
        return {
          status: 200,
          payload: {
            ok: true,
            data: { enabled: false, available: false, repo, repoUrl: githubWebUrl(repo), reason: 'disabled', data: null },
          },
          headers: reqIdHeaders,
        }
      }
      const refresh = truthy(url.searchParams.get('refresh'))
      const snapshot = await githubClient.get({ refresh })
      return { status: 200, payload: { ok: true, data: snapshot }, headers: reqIdHeaders }
    }
    throw createHttpError(404, 'not_found', '未知的面板数据接口')
  }

  async function handle(req, res) {
    const rid = randomBytes(4).toString('hex')
    const ridHeaders = { 'x-request-id': rid }
    if (disposed) {
      sendError(res, 503, 'plugin_disposed', '插件已卸载，面板数据接口不可用', ridHeaders)
      return
    }
    if (!isLoopback(req) || !isAllowedHost(req) || !isSameOrigin(req)) {
      sendError(res, 403, 'forbidden_origin', '仅允许本机同源访问面板数据接口', ridHeaders)
      return
    }
    const method = String(req.method ?? 'GET').toUpperCase()
    if (method !== 'GET') {
      sendError(res, 405, 'method_not_allowed', '面板数据接口只读，仅支持 GET', { ...ridHeaders, allow: 'GET' })
      return
    }
    const bucket = limiter.take()
    if (!bucket.ok) {
      sendError(res, 429, 'rate_limited', '请求过于频繁，请稍后重试', { ...ridHeaders, 'retry-after': String(bucket.retryAfterSec) })
      return
    }
    if (live(uiConfig.enabled) === false) {
      sendError(res, 503, 'ui_disabled', '客户端面板已在设置中停用（ui.enabled=false）', ridHeaders)
      return
    }
    let url
    try {
      url = new URL(req.url ?? '/', 'http://localhost')
    } catch {
      sendError(res, 400, 'bad_request', '请求地址非法', ridHeaders)
      return
    }
    try {
      const reply = await dispatch(url, ridHeaders)
      if (disposed) {
        sendError(res, 503, 'plugin_disposed', '插件已卸载，面板数据接口不可用', ridHeaders)
        return
      }
      sendJson(res, reply.status, reply.payload, reply.headers)
    } catch (err) {
      if (err?.httpStatus && err?.code) {
        sendError(res, err.httpStatus, err.code, err.message, ridHeaders)
        return
      }
      const code = 'internal_error'
      logUnexpected(code, err)
      sendError(res, 500, code, '面板数据接口内部错误', ridHeaders)
    }
  }

  function dispose() {
    disposed = true
    try { githubClient.dispose?.() } catch { /* 已释放 */ }
    try { feedbackReader.dispose?.() } catch { /* 已释放 */ }
  }

  return { handle, dispose, overview, githubClient, feedbackReader }
}
