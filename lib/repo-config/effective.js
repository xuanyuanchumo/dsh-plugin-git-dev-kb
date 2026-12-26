/**
 * 生效配置合成与控制面适配（FR-CF-01/02）：builtin → 用户默认 → 首个命中 Profile → 仓库配置；
 * 以及规则参数合并、severity/disabled 覆盖在 check 结果上的应用。
 * @module lib/repo-config/effective
 */

import { isPlainObject } from './schema.js'
import { loadRepoConfig } from './load.js'
import { loadUserProfiles, matchProfiles, readOriginUrl } from './user.js'

/**
 * 深合并配置：普通对象递归合并，数组与标量整体替换。
 * @param {object} base
 * @param {object} override
 */
export function deepMerge(base, override) {
  if (!isPlainObject(base) || !isPlainObject(override)) return override
  const out = { ...base }
  for (const [key, value] of Object.entries(override)) {
    out[key] = isPlainObject(value) ? deepMerge(isPlainObject(out[key]) ? out[key] : {}, value) : value
  }
  return out
}

/**
 * 计算生效配置：builtin → 用户默认 → 首个命中 profile → 仓库配置。
 * @param {string} [cwd]
 * @param {{ home?: string, remote?: string, logger?: any }} [deps]
 */
export function loadEffectiveConfig(cwd = process.cwd(), deps = {}) {
  const user = loadUserProfiles(deps)
  const repo = loadRepoConfig(cwd, deps)
  const remote = deps.remote !== undefined ? String(deps.remote ?? '') : readOriginUrl(cwd)
  const hits = matchProfiles(user.profiles, { remote, cwd })
  const warnings = [...user.warnings, ...repo.warnings]
  const layers = [{ layer: 'builtin', name: 'builtin', source: null }]
  const severitySources = new Map()
  const noteSeverity = (cfg, source) => {
    const map = cfg?.check?.severity
    if (!isPlainObject(map)) return
    for (const [ruleId, severity] of Object.entries(map)) {
      const prev = severitySources.get(ruleId)
      if (prev && prev.severity !== severity) {
        warnings.push(`规则 ${ruleId} 的 severity 被 ${source} 覆盖：${prev.severity}（${prev.source}）→ ${severity}（${source}）`)
      }
      severitySources.set(ruleId, { severity, source })
    }
  }
  let config = {}
  if (Object.keys(user.defaults).length) {
    noteSeverity(user.defaults, 'user-default')
    config = deepMerge(config, user.defaults)
    layers.push({ layer: 'user-default', name: 'user-default', source: user.source })
  }
  if (hits.length) {
    noteSeverity(hits[0].profile.config, `profile:${hits[0].profile.name}`)
    config = deepMerge(config, hits[0].profile.config)
    layers.push({ layer: 'profile', name: hits[0].profile.name, source: user.source, reason: hits[0].reason })
    if (hits.length > 1) warnings.push(`多个用户 Profile 命中（${hits.map((h) => h.profile.name).join(' / ')}），按声明顺序取 ${hits[0].profile.name}`)
  }
  noteSeverity(repo.config, 'repo')
  config = deepMerge(config, repo.config)
  if (repo.source) layers.push({ layer: 'repo', name: 'repo', source: repo.source })
  return {
    config,
    layers,
    matched: hits[0] ?? null,
    remote,
    source: repo.source ?? user.source,
    error: repo.error ?? user.error,
    warnings,
  }
}

/** 单行描述配置来源链，供 /gitkb-status 展示。 */
export function describeConfigLayers(layers = []) {
  return layers.map((l) => (l.layer === 'profile' ? `profile:${l.name}(${l.reason})` : l.layer)).join(' ← ')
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
