/**
 * 分支名校验。按 flow 与类型正则判定。纯函数。
 * @module lib/check/branch
 */

const DEFAULT_PATTERNS = {
  feature: '^feature/([A-Z]+-\\d+)-[a-z0-9-]{3,40}$',
  release: '^release/\\d+\\.\\d+(\\.\\d+)?$',
  hotfix: '^hotfix/([A-Z]+-\\d+)-[a-z0-9-]{3,40}$',
  bugfix: '^bugfix/([A-Z]+-\\d+)-[a-z0-9-]{3,40}$',
}
const PROTECTED = ['main', 'master', 'develop']
const MAX_LEN = 80

function v(rule_id, severity, message, doc_ref, fix_hint) {
  return { rule_id, severity, message, doc_ref, fix_hint }
}

/**
 * @param {string} content 分支名
 * @param {{ patterns?: Record<string,string>, flow?: string }} [rules]
 */
export function checkBranch(content, rules = {}) {
  const patterns = rules.patterns ?? DEFAULT_PATTERNS
  const violations = []
  const name = String(content ?? '').trim()
  if (name === '') {
    return { target: 'branch', ok: false, violations: [v('BR-000', 'error', '分支名为空', 'flows/gitflow', '填写 feature/<issue>-<slug>')] }
  }
  if (name.length > MAX_LEN) violations.push(v('BR-002', 'warn', `分支名超过 ${MAX_LEN} 字符`, 'flows/gitflow', '缩短 slug'))
  if (/[\\:*?"<>|~^ ]/.test(name)) violations.push(v('BR-003', 'error', '分支名含非法字符', 'flows/gitflow', '仅使用小写字母、数字、连字符与斜杠'))
  if (PROTECTED.includes(name)) {
    violations.push(v('BR-004', 'error', `禁止直接在受保护分支 "${name}" 上开发`, 'anti-patterns/direct-push-main', '从 main 切出 feature 分支'))
    return { target: 'branch', ok: false, violations }
  }
  const prefix = name.split('/')[0]
  const pattern = patterns[prefix]
  if (!pattern) {
    violations.push(v('BR-001', 'error', `未知分支前缀 "${prefix}"`, 'flows/gitflow', `使用受支持前缀：${Object.keys(patterns).join(', ')}`))
  } else if (!new RegExp(pattern).test(name)) {
    violations.push(v('BR-001', 'error', `分支名不符合 ${prefix} 规范`, 'flows/gitflow', `匹配 ${pattern}`))
  }
  return { target: 'branch', ok: !violations.some((x) => x.severity === 'error'), violations }
}
