/**
 * PR 元信息校验：标题格式、必填段落、关联 issue、变更规模。纯函数。
 * @module lib/check/pr
 */

const REQUIRED_SECTIONS = ['测试说明', '影响面']
const FILES_WARN = 30

function v(rule_id, severity, message, doc_ref, fix_hint) {
  return { rule_id, severity, message, doc_ref, fix_hint }
}

/**
 * @param {string} content PR 文本（首行标题，其余正文）
 * @param {{ files?: number, lines?: number, requiredSections?: string[] }} [meta]
 */
export function checkPr(content, meta = {}) {
  const violations = []
  const text = String(content ?? '')
  if (text.trim() === '') {
    return { target: 'pr', ok: false, violations: [v('PR-000', 'error', 'PR 内容为空', 'pr/pr-template', '填写标题与描述')] }
  }
  const lines = text.split(/\r?\n/)
  const title = lines[0].replace(/^#+\s*/, '')
  if (!/^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([^)]*\))?(!)?:\s.+/.test(title)) {
    violations.push(v('PR-001', 'error', 'PR 标题须含 type 前缀', 'pr/pr-template', '例如：feat(auth): 支持刷新令牌'))
  }
  const body = lines.slice(1).join('\n')
  for (const section of meta.requiredSections ?? REQUIRED_SECTIONS) {
    if (!body.includes(section)) {
      violations.push(v('PR-002', 'error', `描述缺少必填段落 "${section}"`, 'pr/pr-template', `补充 "## ${section}" 段落`))
    }
  }
  if (!/(#\d+|no-issue|closes\s+#\d+|fixes\s+#\d+)/i.test(text)) {
    violations.push(v('PR-003', 'warn', '未关联 issue 或标注 no-issue', 'pr/pr-template', '补充 Closes #123 或 no-issue'))
  }
  const filesWarn = Number.isInteger(meta.filesWarn) && meta.filesWarn > 0 ? meta.filesWarn : FILES_WARN
  if (typeof meta.files === 'number' && meta.files > filesWarn) {
    violations.push(v('PR-004', 'info', `变更文件数 ${meta.files} > ${filesWarn}，建议拆分`, 'pr/pr-template', '按主题拆成多个 PR'))
  }
  return { target: 'pr', ok: !violations.some((x) => x.severity === 'error'), violations }
}
