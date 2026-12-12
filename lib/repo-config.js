/**
 * 仓库级配置 `.dsh/git-dev-kb.yml`（需求 FR-CF-01 / FR-EDGE-03）。
 *
 * 设计取舍：
 *   - 只读本地文件，零网络；解析失败时**降级为空配置**并返回错误信息，
 *     不阻断检索与校验（caller 决定是否 WARN/展示）。
 *   - 只接受白名单键；未知键收集为 warnings，不阻塞（前向兼容）。
 *   - 值域非法视为配置错误（大声失败），但同样降级，避免插件把宿主拖死。
 *
 * @module lib/repo-config
 */

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { parseYaml } from './yaml-mini.js'

export const CONFIG_CANDIDATES = ['.dsh/git-dev-kb.yml', '.dsh/git-dev-kb.yaml']
const FLOWS = new Set(['gitflow', 'github-flow', 'trunk'])
const SEVERITIES = new Set(['error', 'warn', 'info'])
const TOP_KEYS = new Set(['flow', 'commit', 'branch', 'pr', 'secret', 'check', 'search', 'gate', 'language'])

/**
 * 构造带配置键的校验错误：`key` 用于回查源文件行号（FR-EDGE-03），
 * message 里同时保留可读的键路径，离线日志也能定位。
 */
function bad(key, message) {
  const err = new Error(`${key} ${message}`)
  err.key = key
  throw err
}

function ensureObject(value, key) {
  if (value === null || value === undefined) return {}
  if (typeof value !== 'object' || Array.isArray(value)) bad(key, '必须是映射')
  return value
}

function normalizeConfig(input) {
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
    if (c.enabled !== undefined) {
      if (typeof c.enabled !== 'boolean') bad('check.enabled', '必须是布尔值')
      config.check.enabled = c.enabled
    }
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

  if (data.language !== undefined) {
    if (!['zh', 'en'].includes(data.language)) bad('language', '必须是 zh / en')
    config.language = data.language
  }

  return { config, warnings }
}

/**
 * 读取仓库级配置。
 * 解析失败时返回 `error.message` 含「第 N 行」定位（能定位到键时），并降级为空配置，
 * 保证检索与校验继续可用（P0：配置坏了也不能把插件拖死）。
 * @param {string} [cwd]
 * @param {{ logger?: any }} [deps]
 * @returns {{ config: object, source: string|null, error: { path: string, message: string, line: number|null }|null, warnings: string[] }}
 */
export function loadRepoConfig(cwd = process.cwd(), deps = {}) {
  for (const rel of CONFIG_CANDIDATES) {
    const file = path.join(cwd, rel)
    if (!existsSync(file)) continue
    let parsed = null
    try {
      parsed = parseYaml(readFileSync(file, 'utf8'), { withLines: true })
      const { config, warnings } = normalizeConfig(parsed.data)
      for (const w of warnings) deps.logger?.warn?.(`git-dev-kb: ${rel} ${w}`)
      return { config, source: file, error: null, warnings }
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err)
      const line = parsed && err?.key ? parsed.lineOf(err.key) : null
      const message = line ? `第 ${line} 行：${raw}` : raw
      deps.logger?.warn?.(`git-dev-kb: ${rel} 配置无效，降级为内置默认：${message}`)
      return { config: {}, source: file, error: { path: file, message, line }, warnings: [] }
    }
  }
  return { config: {}, source: null, error: null, warnings: [] }
}

/** 把仓库配置覆盖到规则参数（只覆盖出现的键）。 */
export function mergeRules(rules = {}, config = {}) {
  const out = { ...rules }
  for (const key of ['commit', 'branch', 'pr', 'secret']) {
    if (config[key]) out[key] = { ...(rules[key] ?? {}), ...config[key] }
  }
  if (config.branch?.patterns) {
    out.branch = { ...(out.branch ?? {}), patterns: { ...(rules.branch?.patterns ?? {}), ...config.branch.patterns } }
  }
  return out
}

/**
 * 对校验结果应用规则开关与 severity 覆盖，并重算 ok。
 * @param {{ target?: string, ok?: boolean, violations?: object[] }} result
 * @param {object} config
 */
export function applyCheckConfig(result, config = {}) {
  const disabled = new Set(config.check?.disabled ?? [])
  const severity = config.check?.severity ?? {}
  const violations = (result.violations ?? [])
    .filter((v) => !disabled.has(v.rule_id))
    .map((v) => (severity[v.rule_id] ? { ...v, severity: severity[v.rule_id] } : v))
  return { ...result, violations, ok: !violations.some((v) => v.severity === 'error') }
}
