/**
 * CODEOWNERS 校验：行格式、兜底规则位置、团队写法。
 * 依据 GitHub 官方语义：最后匹配者优先，故 `*` 兜底必须写最前。
 * @module lib/check/codeowners
 */

function v(rule_id, severity, message, doc_ref, fix_hint) {
  return { rule_id, severity, message, doc_ref, fix_hint }
}

const DOC = 'review/codeowners'

/**
 * @param {string} content CODEOWNERS 文本
 * @returns {{ target: string, ok: boolean, violations: object[] }}
 */
export function checkCodeowners(content) {
  const text = String(content ?? '')
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+#.*$/, '').trim())
    .filter((l) => l && !l.startsWith('#'))
  if (lines.length === 0) {
    return { target: 'codeowners', ok: false, violations: [v('CO-000', 'error', 'CODEOWNERS 为空', DOC, '至少配置一行兜底：* @org/team')] }
  }
  const violations = []
  const parsed = []
  lines.forEach((line, i) => {
    const [pattern, ...owners] = line.split(/\s+/)
    parsed.push({ pattern, owners, index: i })
    if (!pattern || owners.length === 0) {
      violations.push(v('CO-001', 'error', `第 ${i + 1} 行缺少属主`, DOC, '每行格式：<pattern> <@owner|@org/team|email>'))
      return
    }
    const bad = owners.filter((o) => !(o.startsWith('@') || o.includes('@')))
    if (bad.length) {
      violations.push(v('CO-001', 'error', `第 ${i + 1} 行属主格式非法：${bad.join(' ')}`, DOC, '属主写成 @user、@org/team 或邮箱'))
    }
    for (const o of owners) {
      if (o.startsWith('@') && o.includes('/') && !/^@[\w.-]+\/[\w.-]+$/.test(o)) {
        violations.push(v('CO-003', 'warn', `第 ${i + 1} 行团队名格式可疑：${o}`, DOC, '团队写作 @org/team-name'))
      }
    }
  })
  const catchAll = parsed.find((p) => p.pattern === '*')
  if (!catchAll) {
    violations.push(v('CO-002', 'warn', '缺少 `*` 兜底规则', DOC, '首行加 * @org/core，避免无属主目录漏审'))
  } else if (catchAll.index !== 0) {
    violations.push(v('CO-002', 'error', '`*` 兜底规则必须写在最前（最后匹配者优先，写末尾会覆盖全部规则）', DOC, '把 * 行移到第一条'))
  }
  return { target: 'codeowners', ok: !violations.some((x) => x.severity === 'error'), violations }
}
