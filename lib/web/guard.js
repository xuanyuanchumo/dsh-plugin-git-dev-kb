/**
 * 客户端面板只读接口的本地安全守卫（纯函数 + 轻量限流器，不依赖 Cordis，便于单测）。
 *
 * 设计口径（对齐 DSH web-server 与成熟社区插件）：
 *   - 只允许本机回环连接（不新开端口、不暴露局域网，也不服务远程 LiveShare 查看端）；
 *   - Host 头仅允许回环名称（防 DNS rebinding）；
 *   - 存在 Origin 时必须与 Host 同源，或为 DSH Desktop 的 dsh-app://app；
 *     存在 Sec-Fetch-Site 时只允许 same-origin / none；
 *   - 全部只读 GET，写方法一律 405；响应 no-store + nosniff + CSP，绝不缓存用户数据。
 * @module lib/web/guard
 */

export const API_BASE = '/api/git-dev-kb'
export const DESKTOP_MARKER = 'x-dsh-gitkb-desktop'

export function headerOf(req, name) {
  const value = req?.headers?.[name]
  if (Array.isArray(value)) return value.length ? String(value[0]) : ''
  return value === undefined || value === null ? '' : String(value)
}

export function peerAddress(req) {
  const raw = req?.socket?.remoteAddress ?? req?.connection?.remoteAddress ?? ''
  return String(raw).toLowerCase()
}

function stripBrackets(host) {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host
}

/** 仅接受本机回环连接（含 IPv4 映射地址 ::ffff:127.x.x.x）。 */
export function isLoopback(req) {
  const address = peerAddress(req)
  if (address === '::1' || address === '127.0.0.1' || address.startsWith('127.')) return true
  if (!address.startsWith('::ffff:')) return false
  const v4 = address.slice(7)
  return v4 === '127.0.0.1' || v4.startsWith('127.')
}

function validPort(port) {
  return /^[1-9]\d{0,4}$/.test(port) && Number(port) <= 65535
}

export function parseHostHeader(raw) {
  const value = String(raw ?? '').trim().toLowerCase()
  if (!value || /[\s/\\@]/.test(value)) return null
  if (value.startsWith('[')) {
    const end = value.indexOf(']')
    if (end === -1) return null
    const hostname = value.slice(1, end)
    const rest = value.slice(end + 1)
    if (rest === '') return { hostname, port: '', hasPort: false }
    if (!/^:\d{1,5}$/.test(rest)) return null
    const port = rest.slice(1)
    if (!validPort(port)) return null
    return { hostname, port, hasPort: true }
  }
  const at = value.lastIndexOf(':')
  if (at === -1) return { hostname: value, port: '', hasPort: false }
  const hostname = value.slice(0, at)
  const port = value.slice(at + 1)
  if (!hostname || !/^\d{1,5}$/.test(port) || !validPort(port)) return null
  return { hostname, port, hasPort: true }
}

/** Host 头只允许回环名称（防 DNS rebinding）。 */
export function isAllowedHost(req) {
  const parsed = parseHostHeader(headerOf(req, 'host'))
  if (!parsed) return false
  const host = parsed.hostname
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true
  const octets = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  return octets !== null && octets.slice(1).every((part) => Number(part) <= 255)
}

function effectivePort(parsed) {
  if (parsed.port) return parsed.port
  return parsed.protocol === 'https:' ? '443' : parsed.protocol === 'http:' ? '80' : ''
}

/** 同源校验：GET 无 Origin 时允许（Loopback + Host 已限制），有 Origin 时必须同源或桌面协议。 */
export function isSameOrigin(req) {
  const fetchSite = headerOf(req, 'sec-fetch-site').toLowerCase()
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') return false
  const origin = headerOf(req, 'origin')
  if (!origin) return true
  try {
    const parsed = new URL(origin)
    if (parsed.protocol === 'dsh-app:' && parsed.host === 'app') return true
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    const hostParsed = parseHostHeader(headerOf(req, 'host'))
    if (!hostParsed) return false
    const encrypted = req?.socket?.encrypted === true
    const hostPort = hostParsed.hasPort ? hostParsed.port : encrypted ? '443' : '80'
    return stripBrackets(parsed.hostname.toLowerCase()) === hostParsed.hostname && effectivePort(parsed) === hostPort
  } catch {
    return false
  }
}

/** 令牌桶限流（无定时器，惰性补充令牌）。 */
export function createRateLimiter(opts = {}) {
  const ratePerSec = Number(opts.ratePerSec) > 0 ? Number(opts.ratePerSec) : 20
  const burst = Number(opts.burst) > 0 ? Number(opts.burst) : 40
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now()
  let tokens = burst
  let last = now()
  return {
    take() {
      const ms = now()
      const elapsed = Math.max(0, ms - last) / 1000
      last = ms
      tokens = Math.min(burst, tokens + elapsed * ratePerSec)
      if (tokens >= 1) {
        tokens -= 1
        return { ok: true, retryAfterSec: 0 }
      }
      tokens = 0
      return { ok: false, retryAfterSec: Math.max(1, Math.ceil(1 / ratePerSec)) }
    },
  }
}

export function securityHeaders(extra = {}) {
  return {
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY',
    'cross-origin-resource-policy': 'same-origin',
    'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
    'cache-control': 'no-store',
    ...extra,
  }
}

/** 发送 JSON 响应（不抛异常；若响应已结束则静默跳过）。 */
export function sendJson(res, status, payload, headers = {}) {
  let body
  try {
    body = JSON.stringify(payload)
  } catch {
    body = JSON.stringify({ ok: false, error: { code: 'internal_error', message: '响应序列化失败' } })
    status = 500
  }
  const buf = Buffer.from(body, 'utf8')
  try {
    if (res.writableEnded || res.headersSent) return
    res.writeHead(status, securityHeaders({
      'content-type': 'application/json; charset=utf-8',
      'content-length': String(buf.length),
      ...headers,
    }))
    res.end(buf)
  } catch {
    // 连接已被客户端关闭/响应头已发送：忽略，避免未处理异常拖垮宿主
  }
}

export function sendError(res, status, code, message, headers = {}) {
  sendJson(res, status, { ok: false, error: { code, message } }, headers)
}
