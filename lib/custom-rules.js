/**
 * 声明式自定义规则包（FR-CF-03 / FR-EDGE-06）。
 *
 * 设计取舍（ADR-003）：自定义规则**只做声明式匹配，不执行任意脚本**。
 * - 进程内执行用户脚本没有可靠沙箱：脚本一旦可执行，就同时拿到读盘、联网、读会话的能力，
 *   与「只读、离线、可复现」的定位冲突；
 * - 声明式规则可被静态校验（命名空间、长度、ReDoS 形态、目标），坏规则**只跳过**，
 *   不会让内置规则与主流程不可用（FR-EDGE-06）。
 *
 * 命名空间：`X-001…X-999` 保留给团队自定义规则，与内置规则（CC/BR/PR/WF/SEC/EOL/CO/AUD）
 * 不重叠，因此不进入 `rules/registry.yaml`，也不允许被知识条目 `rule_refs` 引用。
 * @module lib/custom-rules
 */

import { TARGETS } from './targets.js'

/** 自定义规则编号：单字母 X 段，避免与内置多字母段冲突。 */
export const CUSTOM_ID_RE = /^X-\d{3}$/
export const MAX_CUSTOM_RULES = 16
export const MAX_PATTERN_LENGTH = 200
/** 单次校验扫描的内容上限：规则是团队自写正则，内容超长时只扫前 10k 字符（行号仍按原文计算）。 */
export const MAX_SCAN_CHARS = 10000
const SEVERITIES = new Set(['error', 'warn', 'info'])
const FLAGS_RE = /^[im]*$/

function ruleError(key, message) {
  const err = new Error(`${key} ${message}`)
  err.key = key
  throw err
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** 嵌套量词：`(a+)+`、`(a*)*`、`(\w+\s?)+` 这类指数回溯形态。 */
const NESTED_QUANTIFIER = /\([^()]*(?:\+|\*|\{\d+,\})[^()]*\)(?:[+*]|\{\d+,\})/
/** 重复通配：`.*.*` 这类平方级回溯形态。 */
const REPEATED_WILDCARD = /(?:\.\*|\.\+){2,}/

/**
 * 重叠分支重复：`(a|aa)+`、`(\d|\d\d)*`。首字符相同的分支在重复时会产生指数组合；
 * 首字符互异的分支（`(foo|bar)+`）是线性的，放行。
 * @param {string} pattern
 * @returns {string|null} 命中原因
 */
export function alternationReason(pattern) {
  const groupRe = /\(([^()]*)\)(?:[+*]|\{\d+,\})/g
  let match
  while ((match = groupRe.exec(pattern))) {
    const branches = match[1].split('|')
    if (branches.length < 2) continue
    const firsts = branches.map((b) => b.replace(/\\/g, '').trim()[0])
    const seen = new Set()
    for (const ch of firsts) {
      if (ch === undefined) continue
      if (seen.has(ch)) return '重叠分支重复（如 (a|aa)+）'
      seen.add(ch)
    }
  }
  return null
}

/**
 * ReDoS 形态筛查。只做保守启发式：命中的规则**拒绝加载**（团队可改写为线性正则）。
 * @param {string} pattern
 * @returns {string|null}
 */
export function redosReason(pattern) {
  if (NESTED_QUANTIFIER.test(pattern)) return '嵌套量词（如 (a+)+）'
  if (REPEATED_WILDCARD.test(pattern)) return '重复通配（如 .*.*）'
  return alternationReason(pattern)
}

/**
 * 归一化并校验一条自定义规则（非法即抛，带键路径）。
 * @param {object} raw
 * @param {number} index
 */
export function normalizeCustomRule(raw, index = 0) {
  const key = `custom.rules[${index}]`
  if (!isPlainObject(raw)) ruleError(key, '必须是映射')
  if (typeof raw.id !== 'string' || !CUSTOM_ID_RE.test(raw.id) || raw.id === 'X-000') {
    ruleError(`${key}.id`, '必须是 X-001…X-999 的自定义编号（X 段保留给团队规则）')
  }
  if (!TARGETS.includes(raw.target)) ruleError(`${key}.target`, `必须是 ${TARGETS.join(' / ')}`)
  const severity = raw.severity ?? 'warn'
  if (!SEVERITIES.has(severity)) ruleError(`${key}.severity`, '必须是 error / warn / info')
  if (typeof raw.message !== 'string' || !raw.message.trim() || raw.message.trim().length > 80) {
    ruleError(`${key}.message`, '必须是 1–80 字符的说明')
  }
  if (raw.fix_hint !== undefined && (typeof raw.fix_hint !== 'string' || raw.fix_hint.trim().length > 120)) {
    ruleError(`${key}.fix_hint`, '必须是不超过 120 字符的字符串')
  }
  if (typeof raw.pattern !== 'string' || !raw.pattern || raw.pattern.length > MAX_PATTERN_LENGTH) {
    ruleError(`${key}.pattern`, `必须是 1–${MAX_PATTERN_LENGTH} 字符的正则字符串`)
  }
  const flags = raw.flags ?? ''
  if (typeof flags !== 'string' || !FLAGS_RE.test(flags)) ruleError(`${key}.flags`, '只允许 i / m 标志')
  try {
    new RegExp(raw.pattern, flags)
  } catch {
    ruleError(`${key}.pattern`, '不是合法正则')
  }
  const redos = redosReason(raw.pattern)
  if (redos) ruleError(`${key}.pattern`, `疑似灾难性回溯（${redos}），请改写为线性匹配`)
  const maxMatches = raw.maxMatches ?? 5
  if (!Number.isInteger(maxMatches) || maxMatches < 1 || maxMatches > 20) ruleError(`${key}.maxMatches`, '必须是 1–20 的整数')
  const enabled = raw.enabled ?? true
  if (typeof enabled !== 'boolean') ruleError(`${key}.enabled`, '必须是布尔值')
  return {
    id: raw.id,
    target: raw.target,
    severity,
    pattern: raw.pattern,
    flags,
    message: raw.message.trim(),
    fix_hint: (raw.fix_hint ?? '按团队规范修改').trim(),
    maxMatches,
    enabled,
  }
}

/**
 * 编译一组自定义规则：**坏规则只跳过**，返回可用规则与告警（不抛异常）。
 * @param {unknown} rawList
 * @returns {{ rules: object[], warnings: string[] }}
 */
export function compileCustomRules(rawList) {
  if (rawList === undefined || rawList === null) return { rules: [], warnings: [] }
  if (!Array.isArray(rawList)) return { rules: [], warnings: ['custom.rules 必须是数组，已忽略'] }
  const warnings = []
  const rules = []
  const ids = new Set()
  const limit = Math.min(rawList.length, MAX_CUSTOM_RULES)
  if (rawList.length > MAX_CUSTOM_RULES) warnings.push(`custom.rules 最多 ${MAX_CUSTOM_RULES} 条，已保留前 ${MAX_CUSTOM_RULES} 条`)
  for (let i = 0; i < limit; i++) {
    try {
      const rule = normalizeCustomRule(rawList[i], i)
      if (ids.has(rule.id)) {
        warnings.push(`${rule.id} 重复声明（custom.rules[${i}]），已忽略后一条`)
        continue
      }
      ids.add(rule.id)
      rules.push(rule)
    } catch (err) {
      warnings.push(`${err instanceof Error ? err.message : String(err)}；已跳过`)
    }
  }
  return { rules, warnings }
}

/**
 * 执行自定义规则：返回与内置规则同形的 violations（含行号），便于统一渲染与门禁。
 * 纯函数：每次调用新建 RegExp，避免 `lastIndex` 状态泄漏；同一行只报一次。
 * @param {string} target
 * @param {string} content
 * @param {object[]} rules 已归一化的规则
 * @returns {object[]}
 */
export function runCustomRules(target, content, rules = []) {
  const text = String(content ?? '')
  if (!text || !Array.isArray(rules) || rules.length === 0) return []
  const scan = text.length > MAX_SCAN_CHARS ? text.slice(0, MAX_SCAN_CHARS) : text
  const out = []
  for (const rule of rules) {
    if (rule.target !== target || rule.enabled === false) continue
    let re
    try {
      re = new RegExp(rule.pattern, `${rule.flags}g`)
    } catch {
      continue // 运行时编译失败（理论上已被静态校验挡住）：静默跳过该规则
    }
    const seenLines = new Set()
    let match
    let count = 0
    while ((match = re.exec(scan)) !== null && count < rule.maxMatches) {
      const index = match.index ?? 0
      const line = text.slice(0, index).split('\n').length
      if (match[0].length === 0) re.lastIndex = index + 1 // 零宽匹配：强制前进，避免死循环
      if (seenLines.has(line)) continue
      seenLines.add(line)
      out.push({
        rule_id: rule.id,
        severity: rule.severity,
        message: rule.message,
        fix_hint: rule.fix_hint,
        line,
        source: 'custom',
        match: String(match[0]).slice(0, 80),
      })
      count++
    }
  }
  return out
}

/** 统计启用中的自定义规则条数（供 /gitkb-status）。 */
export function countCustomRules(rules = []) {
  return (Array.isArray(rules) ? rules : []).filter((r) => r?.enabled !== false).length
}
