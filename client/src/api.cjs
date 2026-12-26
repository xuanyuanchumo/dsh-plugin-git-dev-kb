'use strict'

/**
 * 客户端面板 API 客户端：同源 fetch、JSON 解析、超时/取消与结构化错误。
 * 兼容桌面 dsh-app:// 载体：请求自动带 x-dsh-gitkb-desktop 标记，不依赖第三方库。
 */
const API_BASE = '/api/git-dev-kb'
const DEFAULT_TIMEOUT_MS = 15000

class ApiClientError extends Error {
  constructor(code, message, status) {
    super(message || code || 'API error')
    this.name = 'ApiClientError'
    this.code = code || 'api_error'
    this.status = typeof status === 'number' ? status : 0
  }
}

function buildUrl(pathname, params) {
  const search = []
  if (params && typeof params === 'object') {
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null || value === '') continue
      search.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    }
  }
  return `${API_BASE}${pathname}${search.length ? `?${search.join('&')}` : ''}`
}

function createApi(env = {}) {
  const fetchImpl = typeof env.fetch === 'function' ? env.fetch : globalThis.fetch
  const baseTimeout = Number(env.timeoutMs) > 0 ? Number(env.timeoutMs) : DEFAULT_TIMEOUT_MS

  async function request(pathname, options = {}) {
    if (typeof fetchImpl !== 'function') {
      throw new ApiClientError('fetch_unavailable', '当前环境不支持 fetch', 0)
    }
    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; controller.abort() }, options.timeoutMs ?? baseTimeout)
    const external = options.signal
    const onAbort = () => controller.abort()
    if (external) {
      if (external.aborted) controller.abort()
      else external.addEventListener('abort', onAbort, { once: true })
    }
    try {
      let res
      try {
        res = await fetchImpl(buildUrl(pathname, options.params), {
          method: 'GET',
          headers: {
            accept: 'application/json',
            'x-dsh-gitkb-desktop': '1',
          },
          credentials: 'same-origin',
          cache: 'no-store',
          signal: controller.signal,
        })
      } catch (err) {
        if (timedOut) throw new ApiClientError('timeout', '本地数据接口响应超时', 0)
        if (external?.aborted) throw new ApiClientError('aborted', '请求已取消', 0)
        throw new ApiClientError('network_error', '无法连接本地数据接口', 0)
      }
      let body = null
      try {
        body = await res.json()
      } catch {
        body = null
      }
      if (!res.ok || !body || body.ok !== true) {
        const err = body && typeof body === 'object' ? body.error : null
        const code = typeof err?.code === 'string' ? err.code : `http_${res.status}`
        const message = typeof err?.message === 'string' ? err.message : `接口返回 HTTP ${res.status}`
        throw new ApiClientError(code, message, res.status)
      }
      return body.data
    } finally {
      clearTimeout(timer)
      if (external) external.removeEventListener('abort', onAbort)
    }
  }

  return {
    request,
    overview: (opts = {}) => request('/overview', { params: { refresh: opts.refresh ? 1 : '' }, signal: opts.signal }),
    searchKb: (opts = {}) => request('/kb/search', {
      params: { q: opts.q ?? '', authority: opts.authority ?? '', topK: opts.topK },
      signal: opts.signal,
    }),
    getEntry: (opts = {}) => request('/kb/entry', { params: { id: opts.id ?? '' }, signal: opts.signal }),
    github: (opts = {}) => request('/github', { params: { refresh: opts.refresh ? 1 : '' }, signal: opts.signal, timeoutMs: 12000 }),
  }
}

module.exports = { createApi, ApiClientError, API_BASE }
