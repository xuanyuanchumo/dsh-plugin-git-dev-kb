/**
 * 敏感信息快扫：常见 token / 私钥 / 内网地址。纯本地正则，可关闭，不落盘匹配内容。
 * @module lib/check/secret
 */

const PATTERNS = [
  { id: 'SEC-001', re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, msg: '疑似私钥' },
  { id: 'SEC-002', re: /\b(?:ghp|gho|github_pat)_[A-Za-z0-9_]{20,}\b/, msg: '疑似 GitHub token' },
  { id: 'SEC-002', re: /\bAKIA[0-9A-Z]{16}\b/, msg: '疑似 AWS Access Key' },
  { id: 'SEC-003', re: /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/, msg: '疑似内网地址' },
]

/**
 * @param {string} content
 * @param {{ enabled?: boolean }} [rules]
 */
export function checkSecret(content, rules = {}) {
  if (rules.enabled === false) return { target: 'secret', ok: true, violations: [] }
  const text = String(content ?? '')
  const violations = []
  for (const { id, re, msg } of PATTERNS) {
    if (re.test(text)) {
      violations.push({ rule_id: id, severity: 'warn', message: `${msg}（仅提示，不记录原文）`, doc_ref: 'anti-patterns/direct-push-main', fix_hint: '移除敏感信息，改用密钥管理' })
    }
  }
  return { target: 'secret', ok: true, violations }
}
