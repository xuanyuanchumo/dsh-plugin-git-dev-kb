/**
 * 仓库/用户配置的 Schema 归一化（纯函数、无 IO）：白名单键、值域校验、
 * 自定义规则编译告警（永不整体失败）与 warnings 收集。
 * @module lib/repo-config/schema
 */

import { compileCustomRules } from '../custom-rules.js'

export const CONFIG_CANDIDATES = ['.dsh/git-dev-kb.yml', '.dsh/git-dev-kb.yaml']
/** 配置文件上限：配置是声明式小文件，超过 256 KiB 视为异常，避免解析器被超大输入拖垮。 */
export const MAX_CONFIG_BYTES = 256 * 1024
const FLOWS = new Set(['gitflow', 'github-flow', 'trunk'])
const SEVERITIES = new Set(['error', 'warn', 'info'])
export const TOP_KEYS = new Set(['flow', 'commit', 'branch', 'pr', 'secret', 'check', 'search', 'gate', 'custom'])

/**
 * 构造带配置键的校验错误：`key` 用于回查源文件行号（FR-EDGE-03），
 * message 里同时保留可读的键路径，离线日志也能定位。
 */
export function bad(key, message) {
  const err = new Error(`${key} ${message}`)
  err.key = key
  throw err
}

export function ensureObject(value, key) {
  if (value === null || value === undefined) return {}
  if (typeof value !== 'object' || Array.isArray(value)) bad(key, '必须是映射')
  return value
}

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** 归一化顶层配置（仓库配置与用户 Profile 的 config 共用）。 */
export function normalizeConfig(input) {
  const data = ensureObject(input, 'root')
  const config = {}
  const warnings = []
  for (const key of Object.keys(data)) {
    if (!TOP_KEYS.has(key)) warnings.push(`未知配置键 "${key}"，已忽略`)
  }

  if (data.flow !== undefined) {
    if (!FLOWS.has(data.flow)) bad('flow', `必须是 ${[...FLOWS].join(' / ')}`)
    config.flow = data.flow
  }

  if (data.commit !== undefined) {
    const c = ensureObject(data.commit, 'commit')
    config.commit = {}
    if (c.types !== undefined) {
      if (!Array.isArray(c.types) || c.types.length === 0 || c.types.some((t) => typeof t !== 'string' || !t)) bad('commit.types', '必须是非空字符串数组')
      config.commit.types = c.types
    }
    if (c.subjectMax !== undefined) {
      if (!Number.isInteger(c.subjectMax) || c.subjectMax < 10 || c.subjectMax > 200) bad('commit.subjectMax', '必须是 10–200 的整数')
      config.commit.subjectMax = c.subjectMax
    }
    if (c.scopeRequired !== undefined) {
      if (typeof c.scopeRequired !== 'boolean') bad('commit.scopeRequired', '必须是布尔值')
      config.commit.scopeRequired = c.scopeRequired
    }
  }

  if (data.branch !== undefined) {
    const b = ensureObject(data.branch, 'branch')
    config.branch = {}
    if (b.flow !== undefined) {
      if (!FLOWS.has(b.flow)) bad('branch.flow', `必须是 ${[...FLOWS].join(' / ')}`)
      config.branch.flow = b.flow
    }
    if (b.patterns !== undefined) {
      const patterns = ensureObject(b.patterns, 'branch.patterns')
      config.branch.patterns = {}
      for (const [name, re] of Object.entries(patterns)) {
        if (typeof re !== 'string') bad(`branch.patterns.${name}`, '必须是正则字符串')
        try {
          new RegExp(re)
        } catch {
          bad(`branch.patterns.${name}`, '不是合法正则')
        }
        config.branch.patterns[name] = re
      }
    }
  }

  if (data.pr !== undefined) {
    const p = ensureObject(data.pr, 'pr')
    config.pr = {}
    if (p.requiredSections !== undefined) {
      if (!Array.isArray(p.requiredSections) || p.requiredSections.some((s) => typeof s !== 'string' || !s)) bad('pr.requiredSections', '必须是字符串数组')
      config.pr.requiredSections = p.requiredSections
    }
    if (p.filesWarn !== undefined) {
      if (!Number.isInteger(p.filesWarn) || p.filesWarn < 1) bad('pr.filesWarn', '必须是正整数')
      config.pr.filesWarn = p.filesWarn
    }
  }

  if (data.secret !== undefined) {
    const s = ensureObject(data.secret, 'secret')
    config.secret = {}
    if (s.enabled !== undefined) {
      if (typeof s.enabled !== 'boolean') bad('secret.enabled', '必须是布尔值')
      config.secret.enabled = s.enabled
    }
  }

  if (data.check !== undefined) {
    const c = ensureObject(data.check, 'check')
    config.check = {}
    if (c.disabled !== undefined) {
      if (!Array.isArray(c.disabled) || c.disabled.some((id) => typeof id !== 'string' || !/^[A-Z]+-\d{3}$/.test(id))) bad('check.disabled', '必须是规则编号数组，如 [CC-004]')
      config.check.disabled = c.disabled
    }
    if (c.severity !== undefined) {
      const sev = ensureObject(c.severity, 'check.severity')
      config.check.severity = {}
      for (const [id, value] of Object.entries(sev)) {
        if (!/^[A-Z]+-\d{3}$/.test(id)) bad('check.severity', `键 "${id}" 不是规则编号`)
        if (!SEVERITIES.has(value)) bad(`check.severity.${id}`, '必须是 error / warn / info')
        config.check.severity[id] = value
      }
    }
  }

  if (data.search !== undefined) {
    const s = ensureObject(data.search, 'search')
    config.search = {}
    if (s.topK !== undefined) {
      if (!Number.isInteger(s.topK) || s.topK < 1 || s.topK > 20) bad('search.topK', '必须是 1–20 的整数')
      config.search.topK = s.topK
    }
  }

  if (data.gate !== undefined) {
    const g = ensureObject(data.gate, 'gate')
    config.gate = {}
    if (g.enabled !== undefined) {
      if (typeof g.enabled !== 'boolean') bad('gate.enabled', '必须是布尔值')
      config.gate.enabled = g.enabled
    }
    if (g.failMode !== undefined) {
      if (!['open', 'closed'].includes(g.failMode)) bad('gate.failMode', '必须是 open / closed')
      config.gate.failMode = g.failMode
    }
    if (g.minSeverity !== undefined) {
      if (!['error', 'warn'].includes(g.minSeverity)) bad('gate.minSeverity', '必须是 error / warn')
      config.gate.minSeverity = g.minSeverity
    }
    if (g.timeoutMs !== undefined) {
      if (!Number.isInteger(g.timeoutMs) || g.timeoutMs < 1 || g.timeoutMs > 5000) bad('gate.timeoutMs', '必须是 1–5000 的整数')
      config.gate.timeoutMs = g.timeoutMs
    }
    if (g.targets !== undefined) {
      if (!Array.isArray(g.targets) || g.targets.some((t) => !['commit', 'branch', 'pr'].includes(t))) bad('gate.targets', '必须是 commit / branch / pr 的数组')
      else config.gate.targets = [...new Set(g.targets)]
    }
  }

  // 自定义规则包（FR-CF-03）：**永不整体失败**——坏规则由 compileCustomRules 逐条跳过并告警，
  // 内置规则与其余配置键照常生效（FR-EDGE-06）。
  if (data.custom !== undefined) {
    const custom = data.custom
    if (custom === null || typeof custom !== 'object' || Array.isArray(custom)) {
      warnings.push('custom 必须是映射，已忽略')
    } else {
      for (const key of Object.keys(custom)) {
        if (key !== 'rules') warnings.push(`未知配置键 "custom.${key}"，已忽略`)
      }
      const { rules, warnings: customWarnings } = compileCustomRules(custom.rules)
      warnings.push(...customWarnings)
      config.custom = { rules }
    }
  }

  return { config, warnings }
}
