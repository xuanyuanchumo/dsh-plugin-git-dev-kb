/**
 * 可观测性统计模型（纯函数）：日桶原型、磁盘数据规整、窗口聚合与派生指标。
 * 不接触文件系统，便于单测与 CLI 报表复用；旧 stats.json 缺字段按 0 兼容。
 * @module lib/observability/stats
 */

import { OBS_SCHEMA_VERSION, clampRetentionDays, cutoffDayKey } from './config.js'
import { sanitizeId } from './privacy.js'

const COUNTER_FIELDS = [
  'searches', 'emptySearches', 'hits', 'staleHits', 'deprecatedHits',
  'checks', 'checksPassed', 'degraded', 'exceptions', 'invalidArgs',
]

export function emptyDay() {
  return {
    searches: 0,
    emptySearches: 0,
    hits: 0,
    staleHits: 0,
    deprecatedHits: 0,
    checks: 0,
    checksPassed: 0,
    violations: {},
    degraded: 0,
    exceptions: 0,
    invalidArgs: 0,
    gates: { pass: 0, ask: 0, failOpen: 0, failClosed: 0 },
  }
}

export function emptyStats() {
  return { v: OBS_SCHEMA_VERSION, updatedAt: null, days: {} }
}

export function toCount(value) {
  const n = Math.floor(Number(value))
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** 把磁盘上的 stats.json 规整成安全形状：坏字段归零，坏文件当空统计。 */
export function normalizeStats(raw) {
  const out = emptyStats()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  if (typeof raw.updatedAt === 'string') out.updatedAt = raw.updatedAt
  const days = raw.days
  if (!days || typeof days !== 'object' || Array.isArray(days)) return out
  for (const [key, value] of Object.entries(days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !value || typeof value !== 'object' || Array.isArray(value)) continue
    const day = emptyDay()
    for (const field of COUNTER_FIELDS) day[field] = toCount(value[field])
    if (value.violations && typeof value.violations === 'object' && !Array.isArray(value.violations)) {
      for (const [ruleId, count] of Object.entries(value.violations)) {
        const id = sanitizeId(ruleId, 32)
        const n = toCount(count)
        if (id && n) day.violations[id] = n
      }
    }
    if (value.gates && typeof value.gates === 'object' && !Array.isArray(value.gates)) {
      for (const g of Object.keys(day.gates)) day.gates[g] = toCount(value.gates[g])
    }
    out.days[key] = day
  }
  return out
}

/**
 * 聚合统计（纯函数，供读取与测试）：只计入留存窗口内的日桶，派生通过率 / stale 命中占比 / 高频违规。
 * @param {object} raw normalizeStats 形状
 * @param {{ nowMs?: number, retentionDays?: number, topViolations?: number }} [opts]
 */
export function aggregateStats(raw, opts = {}) {
  const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now()
  const days = clampRetentionDays(opts.retentionDays)
  const cutoff = cutoffDayKey(nowMs, days)
  const topN = Math.max(1, Math.floor(Number(opts.topViolations) || 5))
  const keys = Object.keys(raw?.days ?? {}).filter((k) => k >= cutoff).sort()
  const total = emptyDay()
  let from = null
  let to = null
  for (const key of keys) {
    const day = raw.days[key]
    for (const field of COUNTER_FIELDS) total[field] += toCount(day[field])
    for (const [ruleId, count] of Object.entries(day.violations ?? {})) {
      total.violations[ruleId] = (total.violations[ruleId] ?? 0) + toCount(count)
    }
    for (const g of Object.keys(total.gates)) total.gates[g] += toCount(day.gates?.[g])
    if (!from) from = key
    to = key
  }
  const violations = Object.entries(total.violations)
    .map(([ruleId, count]) => ({ ruleId, count }))
    .sort((a, b) => b.count - a.count || a.ruleId.localeCompare(b.ruleId))
  const round4 = (x) => Math.round(x * 10000) / 10000
  return {
    v: OBS_SCHEMA_VERSION,
    windowDays: days,
    activeDays: keys.length,
    since: from,
    until: to,
    searches: total.searches,
    emptySearches: total.emptySearches,
    hits: total.hits,
    staleHits: total.staleHits,
    deprecatedHits: total.deprecatedHits,
    staleHitRatio: total.hits ? round4(total.staleHits / total.hits) : 0,
    checks: total.checks,
    checksPassed: total.checksPassed,
    passRate: total.checks ? round4(total.checksPassed / total.checks) : 0,
    violations,
    topViolations: violations.slice(0, topN),
    degraded: total.degraded,
    exceptions: total.exceptions,
    invalidArgs: total.invalidArgs,
    gates: total.gates,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : null,
  }
}
