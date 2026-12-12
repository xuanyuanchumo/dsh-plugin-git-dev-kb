/**
 * Commit message 校验（Conventional Commits）。纯函数，零宿主依赖。
 * @module lib/check/commit
 */

const DEFAULT_TYPES = ['feat', 'fix', 'docs', 'style', 'refactor', 'perf', 'test', 'build', 'ci', 'chore', 'revert']
const SUBJECT_MAX = 72
const BODY_LINE_MAX = 100

/** 构造一条违规。 */
function v(rule_id, severity, message, doc_ref, fix_hint, autofix) {
  const item = { rule_id, severity, message, doc_ref, fix_hint }
  if (autofix) item.autofix = autofix
  return item
}

/**
 * @param {string} content 完整 commit message
 * @param {{ types?: string[], subjectMax?: number, scopeRequired?: boolean }} [rules]
 * @returns {{ target: string, ok: boolean, violations: object[] }}
 */
export function checkCommit(content, rules = {}) {
  const types = rules.types ?? DEFAULT_TYPES
  const subjectMax = rules.subjectMax ?? SUBJECT_MAX
  const violations = []
  const text = String(content ?? '')
  if (text.trim() === '') {
    return { target: 'commit', ok: false, violations: [v('CC-000', 'error', 'commit message 为空', 'commits/message-format', '填写 type(scope): subject')] }
  }
  const lines = text.split(/\r?\n/)
  const subject = lines[0]
  const m = /^(\w+)(?:\(([^)]*)\))?(!)?:\s(.+)$/.exec(subject)
  if (!m) {
    violations.push(v('CC-001', 'error', 'subject 不符合 type(scope): subject 格式', 'commits/message-format', '例如：fix(auth): 修复 token 过期后未刷新'))
  } else {
    const [, type, scope, , desc] = m
    if (!types.includes(type)) {
      violations.push(v('CC-001', 'error', `type "${type}" 不在白名单 [${types.join(', ')}]`, 'commits/message-format', `改用受支持的 type，如 fix`, { type: 'replace-line', at: 0, value: `fix${scope ? `(${scope})` : ''}: ${desc}` }))
    }
    if (rules.scopeRequired && !scope) {
      violations.push(v('CC-004', 'warn', '团队要求填写 scope', 'commits/message-format', '补充模块名，如 fix(auth): …'))
    }
    if (desc.length > subjectMax) {
      violations.push(v('CC-002', 'error', `subject 超过 ${subjectMax} 字符（当前 ${desc.length}）`, 'commits/message-format', '精简描述，细节移入 body'))
    }
    if (/[。.！!]$/.test(desc)) {
      violations.push(v('CC-002', 'error', 'subject 不应以句号结尾', 'commits/message-format', '去掉句末标点', { type: 'replace-line', at: 0, value: subject.replace(/[。.！!]$/, '') }))
    }
  }
  // CC-006：破坏性变更声明（! 与 BREAKING CHANGE 脚注）。
  const bang = Boolean(m?.[3])
  const hasBreakingFooter = lines.slice(2).some((line) => /^BREAKING[ -]CHANGE:\s*\S/.test(line.trim()))
  if (/BREAKING[ -]CHANGE/i.test(subject)) {
    violations.push(v('CC-006', 'error', 'BREAKING CHANGE 只能写在脚注，不能出现在 subject', 'commits/breaking-change', '保留 type(scope)!: 描述，脚注另起一段写 BREAKING CHANGE: <迁移说明>'))
  } else if (bang && !hasBreakingFooter) {
    violations.push(v('CC-006', 'warn', 'subject 标记了 !，但缺少 BREAKING CHANGE: 脚注', 'commits/breaking-change', '补脚注说明破坏点与迁移方式；若并非破坏性变更请去掉 !'))
  }
  if (lines.length > 1 && lines[1].trim() !== '') {
    violations.push(v('CC-005', 'warn', 'subject 与 body 之间应空一行', 'commits/message-format', '在第二行插入空行', { type: 'insert', at: 1, value: '' }))
  }
  lines.slice(2).forEach((line, i) => {
    if (line.length > BODY_LINE_MAX) {
      violations.push(v('CC-003', 'warn', `body 第 ${i + 1} 行超过 ${BODY_LINE_MAX} 字符`, 'commits/message-format', '手动换行'))
    }
  })
  return { target: 'commit', ok: !violations.some((x) => x.severity === 'error'), violations }
}
