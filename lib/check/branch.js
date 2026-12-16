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
/** 按 flow 选择正则预设：团队声明的分支模型不同，允许的前缀也应不同。 */
const FLOW_PATTERNS = {
  gitflow: DEFAULT_PATTERNS,
  'github-flow': {
    feature: DEFAULT_PATTERNS.feature,
    release: DEFAULT_PATTERNS.release,
    bugfix: DEFAULT_PATTERNS.bugfix,
  },
  trunk: { feature: DEFAULT_PATTERNS.feature },
}
const PROTECTED = ['main', 'master', 'develop']

/**
 * 解析分支正则：显式 patterns 优先，其次按 flow 预设，最后 gitflow 默认。
 * @param {{ patterns?: Record<string,string>, flow?: string }} [rules]
 */
export function branchPatterns(rules = {}) {
  const custom = rules.patterns
  // 空对象视为“未配置”，否则 `patterns: {}` 会把所有分支判成未知前缀（配置意外清空即全仓红灯）。
  if (custom && typeof custom === 'object' && Object.keys(custom).length > 0) return custom
  return FLOW_PATTERNS[rules.flow] ?? DEFAULT_PATTERNS
}
const MAX_LEN = 80

function v(rule_id, severity, message, doc_ref, fix_hint, autofix) {
  const item = { rule_id, severity, message, doc_ref, fix_hint }
  if (autofix) item.autofix = autofix
  return item
}

/**
 * @param {string} content 分支名
 * @param {{ patterns?: Record<string,string>, flow?: string }} [rules]
 */
export function checkBranch(content, rules = {}) {
  const patterns = branchPatterns(rules)
  const violations = []
  const name = String(content ?? '').trim()
  if (name === '') {
    return { target: 'branch', ok: false, violations: [v('BR-000', 'error', '分支名为空', 'branch/naming', '填写 feature/<issue>-<slug>')] }
  }
  if (name.length > MAX_LEN) violations.push(v('BR-002', 'warn', `分支名超过 ${MAX_LEN} 字符`, 'branch/naming', '缩短 slug'))
  if (/[\\:*?"<>|~^ ]/.test(name)) {
    const sanitized = name
      .toLowerCase()
      .replace(/[\\:*?"<>|~^ ]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
    violations.push(v('BR-003', 'error', '分支名含非法字符', 'branch/naming', '仅使用小写字母、数字、连字符与斜杠', { type: 'replace', value: sanitized }))
  }
  if (PROTECTED.includes(name)) {
    violations.push(v('BR-004', 'error', `禁止直接在受保护分支 "${name}" 上开发`, 'anti-patterns/direct-push-main', '从 main 切出 feature 分支'))
    return { target: 'branch', ok: false, violations }
  }
  const prefix = name.split('/')[0]
  const pattern = patterns[prefix]
  if (!pattern) {
    violations.push(v('BR-001', 'error', `未知分支前缀 "${prefix}"`, 'branch/naming', `使用受支持前缀：${Object.keys(patterns).join(', ')}`))
  } else if (!new RegExp(pattern).test(name)) {
    violations.push(v('BR-001', 'error', `分支名不符合 ${prefix} 规范`, 'branch/naming', `匹配 ${pattern}`))
  }
  return { target: 'branch', ok: !violations.some((x) => x.severity === 'error'), violations }
}
