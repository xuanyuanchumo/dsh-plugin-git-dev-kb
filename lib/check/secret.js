/**
 * 敏感信息快扫：常见 token / 私钥 / 内网地址。纯本地正则，可关闭，不落盘匹配内容。
 * @module lib/check/secret
 */

/** 严重度跟 rules/registry.yaml 对齐：私钥/平台令牌 error，内网地址 warn。 */
const PATTERNS = [
  { id: 'SEC-001', severity: 'error', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/, msg: '疑似私钥' },
  { id: 'SEC-002', severity: 'error', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/, msg: '疑似 GitHub token' },
  { id: 'SEC-002', severity: 'error', re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/, msg: '疑似 GitHub fine-grained PAT' },
  { id: 'SEC-002', severity: 'error', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/, msg: '疑似 AWS Access Key' },
  { id: 'SEC-002', severity: 'error', re: /\bAIza[0-9A-Za-z_-]{35}\b/, msg: '疑似 Google API key' },
  { id: 'SEC-002', severity: 'error', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/, msg: '疑似 Slack token' },
  { id: 'SEC-003', severity: 'warn', re: /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/, msg: '疑似内网地址' },
]

/**
 * @param {string} content
 * @param {{ enabled?: boolean }} [rules]
 */
export function checkSecret(content, rules = {}) {
  if (rules.enabled === false) return { target: 'secret', ok: true, violations: [] }
  const text = String(content ?? '')
  const violations = []
  const seen = new Set()
  for (const { id, severity, re, msg } of PATTERNS) {
    if (!re.test(text) || seen.has(id)) continue
    seen.add(id)
    violations.push({
      rule_id: id,
      severity,
      message: `${msg}（仅提示，不记录原文）`,
      doc_ref: 'security/secret-scanning',
      fix_hint: '移除敏感信息，改用密钥管理/Secrets，并轮换已泄漏凭据',
    })
  }
  return { target: 'secret', ok: !violations.some((v) => v.severity === 'error'), violations }
}
