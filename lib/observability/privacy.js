/**
 * 可观测性脱敏（NFR-OBS-01 / 隐私 6.3）：本地日志与统计落盘前统一过这一层。
 *
 * 目标：日志可排障、统计可聚合，但绝不落仓库业务代码、完整 commit 内容、凭证、内网地址明文。
 * 纯函数、无 IO、零依赖；规则顺序固定（先密钥/URL，再路径/令牌），避免相互破坏。
 * @module lib/observability/privacy
 */

/** 检索关键词上限：只保留关键词，不保存长文本。 */
export const MAX_QUERY_CHARS = 120
/** 异常说明上限：只保留可定位的短原因，不保存堆栈。 */
export const MAX_ERROR_CHARS = 160

const RULES = [
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g, '[redacted-key]'],
  [/\b(?:https?|ftp|file):\/\/[^\s]+/gi, '[url]'],
  [/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '[redacted-token]'],
  [/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{10,}\b/g, '[redacted-token]'],
  [/\bgithub_pat_[A-Za-z0-9_]{10,}\b/g, '[redacted-token]'],
  [/\bsk-[A-Za-z0-9_-]{10,}\b/g, '[redacted-token]'],
  [/\bAKIA[0-9A-Z]{16}\b/g, '[redacted-token]'],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, '[redacted-token]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g, '[redacted-token]'],
  [/\b(?:password|passwd|pwd|token|secret|apikey|api_key|access_token)\s*[=:]\s*[^\s&]+/gi, '[redacted-secret]'],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]'],
  [/\b(?:[A-Za-z0-9-]+\.)+(?:local|internal|corp|lan|intranet|localdomain)\b/gi, '[host]'],
  [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[ip]'],
  [/\b(?:[0-9a-fA-F]{1,4}:){3,7}[0-9a-fA-F]{0,4}\b|::1\b/g, '[ip]'],
  [/\b[A-Za-z]:\\[^\s]+/g, '[path]'],
  [/(?<![A-Za-z0-9_])\/(?:home|Users|root|var|tmp|etc|opt)\/[^\s]+/g, '[path]'],
  [/\b[A-Za-z0-9_-]{32,}\b/g, '[token]'],
]

/**
 * 清洗任意短文本：控制字符→空格、脱敏、压缩空白、按字符截断。
 * @param {unknown} value
 * @param {number} [maxLen]
 * @returns {string}
 */
export function sanitizeText(value, maxLen = MAX_ERROR_CHARS) {
  let text = String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ')
  for (const [re, replacement] of RULES) text = text.replace(re, replacement)
  text = text.replace(/\s+/g, ' ').trim()
  const limit = Math.max(1, Math.floor(Number(maxLen) || MAX_ERROR_CHARS))
  if (text.length > limit) text = text.slice(0, limit - 1) + '…'
  return text
}

/**
 * 清洗检索关键词：只保留短关键词并脱敏（URL / IP / 凭证 / 绝对路径 / 长令牌）。
 * @param {unknown} value
 * @returns {string}
 */
export function sanitizeQuery(value) {
  return sanitizeText(value, MAX_QUERY_CHARS)
}

/** 标识符白名单清洗（条目 ID / 规则 ID / 作用域），非法字符直接去除并限长。 */
export function sanitizeId(value, maxLen = 64) {
  return String(value ?? '').replace(/[^\w./-]/g, '').slice(0, maxLen)
}
