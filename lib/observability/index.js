/**
 * 本地可观测性（NFR-OBS-01 / NFR-OBS-02 / NFR-OBS-03）。
 *
 * 落点：仅用户目录 `~/.dsh/git-dev-kb/observability/`（可用 `GITKB_HOME` / `GITKB_OBS_DIR` 重定向，
 * 便于测试隔离）；不写仓库、不写宿主配置、不联网、默认不上报。仓库与 `.git` 仍全程只读。
 *
 * 存储模型：
 *   - `events-YYYY-MM-DD.jsonl`：按 UTC 日切分的追加日志（单日文件上限 512 KiB，超限停写不轮转）；
 *     事件类型 search / check / gate / exception，只存关键词（脱敏截断）、条目 ID、规则 ID、
 *     决策与短原因，不存 commit 原文、代码片段、凭证、内网地址。
 *   - `stats.json`：按日分桶的本地统计（原子 rename 写入，上限 256 KiB）：
 *     检索次数/空命中、命中/stale 命中、校验通过与次数、违规规则计数、降级/异常/非法参数计数、门禁决策计数。
 *
 * 留存与清理：默认 30 天（1–365 可配，经 `live()` 即时生效）；按 UTC 日键裁剪日志文件与统计桶；
 * 可经 `/gitkb-observability clean` 或 `npm run obs:clear` 手动清理。
 *
 * 可配置关闭（NFR-OBS-03）：`observability.enabled=false` 时不写任何事件/统计、不创建目录，
 * 并清理已有的可观测目录，保证关闭后零本地持久化数据。
 *
 * 健壮性：所有 IO 异常吞掉并只告警一次，绝不影响检索/校验/门禁主流程；目录或文件若为符号链接
 * 一律拒绝读写与删除，避免越界；统计文件损坏按空统计重建。
 * @module lib/observability
 */

import {
  appendFileSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { live } from '../live.js'
import { sanitizeId, sanitizeQuery, sanitizeText } from './privacy.js'

export const OBS_SCHEMA_VERSION = 1
export const DEFAULT_RETENTION_DAYS = 30
export const MIN_RETENTION_DAYS = 1
export const MAX_RETENTION_DAYS = 365
export const MAX_LOG_FILE_BYTES = 512 * 1024
export const MAX_STATS_FILE_BYTES = 256 * 1024
export const MAX_RULE_IDS_PER_EVENT = 50
export const MAX_VIOLATION_KEYS = 100
export const PRUNE_INTERVAL_MS = 6 * 60 * 60 * 1000

const DAY_MS = 24 * 60 * 60 * 1000
const LOG_FILE_RE = /^events-(\d{4}-\d{2}-\d{2})\.jsonl$/
const STATS_FILE = 'stats.json'
const GATE_KEYS = { pass: 'pass', ask: 'ask', 'fail-open': 'failOpen', 'fail-closed': 'failClosed' }

/** 进程内裁剪节流表：dir → 上次裁剪时间（毫秒）。 */
const lastPruneAt = new Map()

/** 可观测目录默认位置：`<home>/.dsh/git-dev-kb/observability`（尊重 GITKB_HOME / GITKB_OBS_DIR）。 */
export function observabilityDir({ home, dir } = {}) {
  if (typeof dir === 'string' && dir.trim()) return path.resolve(dir)
  if (typeof process.env.GITKB_OBS_DIR === 'string' && process.env.GITKB_OBS_DIR.trim()) return path.resolve(process.env.GITKB_OBS_DIR)
  const base = typeof home === 'string' && home.trim() ? home : (process.env.GITKB_HOME || homedir())
  return path.join(path.resolve(base), '.dsh', 'git-dev-kb', 'observability')
}

/** 留存天数夹取：1–365 整数，非法值回退默认 30。 */
export function clampRetentionDays(value) {
  const n = Math.floor(Number(live(value)))
  if (!Number.isFinite(n)) return DEFAULT_RETENTION_DAYS
  return Math.min(MAX_RETENTION_DAYS, Math.max(MIN_RETENTION_DAYS, n))
}

/** UTC 日键 YYYY-MM-DD。 */
export function dayKey(ms = Date.now()) {
  return new Date(ms).toISOString().slice(0, 10)
}

/** 留存窗口内最早保留的日键（含当天共 retentionDays 天）。 */
export function cutoffDayKey(ms = Date.now(), retentionDays = DEFAULT_RETENTION_DAYS) {
  const days = clampRetentionDays(retentionDays)
  return dayKey(ms - (days - 1) * DAY_MS)
}

function safeLstat(target) {
  try {
    return lstatSync(target)
  } catch {
    return null
  }
}

function isSafeDirStat(st) {
  return Boolean(st && st.isDirectory() && !st.isSymbolicLink())
}

function emptyDay() {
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

function emptyStats() {
  return { v: OBS_SCHEMA_VERSION, updatedAt: null, days: {} }
}

function toCount(value) {
  const n = Math.floor(Number(value))
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** 把磁盘上的 stats.json 规整成安全形状：坏字段归零，坏文件当空统计。 */
function normalizeStats(raw) {
  const out = emptyStats()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  if (typeof raw.updatedAt === 'string') out.updatedAt = raw.updatedAt
  const days = raw.days
  if (!days || typeof days !== 'object' || Array.isArray(days)) return out
  for (const [key, value] of Object.entries(days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || !value || typeof value !== 'object' || Array.isArray(value)) continue
    const day = emptyDay()
    for (const field of ['searches', 'emptySearches', 'hits', 'staleHits', 'deprecatedHits', 'checks', 'checksPassed', 'degraded', 'exceptions', 'invalidArgs']) {
      day[field] = toCount(value[field])
    }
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
    for (const field of ['searches', 'emptySearches', 'hits', 'staleHits', 'deprecatedHits', 'checks', 'checksPassed', 'degraded', 'exceptions', 'invalidArgs']) {
      total[field] += toCount(day[field])
    }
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

/**
 * 创建可观测性记录器。所有方法 fail-soft（绝不向调用方抛异常）。
 * @param {{ config?: { enabled?: any, retentionDays?: any }, logger?: any, home?: string, dir?: string,
 *   now?: () => number, write?: boolean }} [deps]
 *   config 字段可为宿主 volatile 引用，经 live() 每次取当前值（保存即生效）。
 *   write=false 时只读（CLI 报表用），不创建目录也不写文件。
 */
export function createObservability(deps = {}) {
  const cfg = deps.config && typeof deps.config === 'object' ? deps.config : {}
  const logger = deps.logger
  const now = typeof deps.now === 'function' ? deps.now : () => Date.now()
  const dir = observabilityDir({ home: deps.home, dir: deps.dir })
  const readOnly = deps.write === false
  let warned = false

  function warnOnce(message) {
    if (warned) return
    warned = true
    try {
      logger?.warn?.(message)
    } catch {
      // logger 自身不可用时静默
    }
  }

  function enabled() {
    return live(cfg.enabled) !== false
  }

  function retentionDays() {
    return clampRetentionDays(cfg.retentionDays)
  }

  function ensureDir() {
    const st = safeLstat(dir)
    if (st) {
      if (!isSafeDirStat(st)) {
        warnOnce('git-dev-kb: 可观测目录不是普通目录（疑似符号链接或文件），已跳过本地写入')
        return false
      }
      return true
    }
    try {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      const after = safeLstat(dir)
      if (!isSafeDirStat(after)) {
        warnOnce('git-dev-kb: 可观测目录创建后状态异常，已跳过本地写入')
        return false
      }
      return true
    } catch (err) {
      warnOnce(`git-dev-kb: 可观测目录创建失败（${err?.code ?? 'ERR'}），本地日志与统计已停用`)
      return false
    }
  }

  function appendEvent(event, ms) {
    if (!ensureDir()) return false
    const file = path.join(dir, `events-${dayKey(ms)}.jsonl`)
    const st = safeLstat(file)
    if (st && (st.isSymbolicLink() || !st.isFile())) {
      warnOnce('git-dev-kb: 可观测日志文件不是普通文件（疑似符号链接），已跳过写入')
      return false
    }
    const size = st ? toCount(st.size) : 0
    const line = JSON.stringify(event) + '\n'
    const bytes = Buffer.byteLength(line, 'utf8')
    if (size + bytes > MAX_LOG_FILE_BYTES) return false // 单日文件封顶：停写，不滚雪球
    try {
      appendFileSync(file, line, { encoding: 'utf8', mode: 0o600 })
      return true
    } catch (err) {
      warnOnce(`git-dev-kb: 可观测日志写入失败（${err?.code ?? 'ERR'}），已降级为仅内存统计`)
      return false
    }
  }

  function readStatsFile() {
    const file = path.join(dir, STATS_FILE)
    const st = safeLstat(file)
    if (!st || st.isSymbolicLink() || !st.isFile() || st.size > MAX_STATS_FILE_BYTES) return emptyStats()
    try {
      return normalizeStats(JSON.parse(readFileSync(file, 'utf8')))
    } catch {
      return emptyStats()
    }
  }

  function writeStatsFile(stats) {
    if (!ensureDir()) return false
    const file = path.join(dir, STATS_FILE)
    const st = safeLstat(file)
    if (st && (st.isSymbolicLink() || !st.isFile())) {
      warnOnce('git-dev-kb: 统计文件不是普通文件（疑似符号链接），已跳过写入')
      return false
    }
    // 先按留存窗口裁剪；若仍超过体积上限，从最旧日桶开始丢弃直到放得下。
    const cutoff = cutoffDayKey(now(), retentionDays())
    const keys = Object.keys(stats.days).filter((k) => k >= cutoff).sort()
    const pruned = {}
    for (const key of keys) pruned[key] = stats.days[key]
    stats.days = pruned
    let json = JSON.stringify(stats)
    while (Buffer.byteLength(json, 'utf8') + 1 > MAX_STATS_FILE_BYTES && keys.length > 1) {
      delete stats.days[keys.shift()]
      json = JSON.stringify(stats)
    }
    const tmp = path.join(dir, `${STATS_FILE}.tmp-${process.pid}`)
    try {
      writeFileSync(tmp, json + '\n', { encoding: 'utf8', mode: 0o600 })
      renameSync(tmp, file)
      return true
    } catch (err) {
      try {
        unlinkSync(tmp)
      } catch {
        // 临时文件可能尚未创建
      }
      warnOnce(`git-dev-kb: 统计写入失败（${err?.code ?? 'ERR'}），本次计数未落盘`)
      return false
    }
  }

  function mutateStats(mutator) {
    const stats = readStatsFile()
    const ms = now()
    const key = dayKey(ms)
    const day = stats.days[key] ?? emptyDay()
    day.violations = day.violations ?? {}
    day.gates = day.gates ?? emptyDay().gates
    mutator(day)
    stats.v = OBS_SCHEMA_VERSION
    stats.updatedAt = new Date(ms).toISOString()
    stats.days[key] = day
    writeStatsFile(stats)
  }

  function countFiles(target) {
    let files = 0
    let bytes = 0
    const walk = (p) => {
      let entries
      try {
        entries = readdirSync(p, { withFileTypes: true })
      } catch {
        return
      }
      for (const entry of entries) {
        const full = path.join(p, entry.name)
        const st = safeLstat(full)
        if (!st) continue
        if (st.isSymbolicLink()) continue
        if (st.isDirectory()) walk(full)
        else if (st.isFile()) {
          files++
          bytes += toCount(st.size)
        }
      }
    }
    walk(target)
    return { files, bytes }
  }

  /** 清理整个可观测目录（手动清理与关闭开关共用）；不跟随符号链接。 */
  function clear() {
    const st = safeLstat(dir)
    if (!st) return { removed: false, files: 0, bytes: 0, refused: false }
    if (!isSafeDirStat(st)) {
      warnOnce('git-dev-kb: 可观测目录不是普通目录（疑似符号链接），已拒绝清理')
      return { removed: false, files: 0, bytes: 0, refused: true }
    }
    const { files, bytes } = countFiles(dir)
    try {
      rmSync(dir, { recursive: true, force: true })
      lastPruneAt.delete(dir)
      return { removed: true, files, bytes, refused: false }
    } catch (err) {
      warnOnce(`git-dev-kb: 可观测目录清理失败（${err?.code ?? 'ERR'}）`)
      return { removed: false, files: 0, bytes: 0, refused: false }
    }
  }

  /** 裁剪过期日志文件与统计桶（强制版本）。 */
  function prune() {
    const st = safeLstat(dir)
    if (!isSafeDirStat(st)) return { removedFiles: 0, removedBytes: 0, removedDays: 0 }
    const ms = now()
    const cutoff = cutoffDayKey(ms, retentionDays())
    let removedFiles = 0
    let removedBytes = 0
    let names = []
    try {
      names = readdirSync(dir)
    } catch {
      return { removedFiles: 0, removedBytes: 0, removedDays: 0 }
    }
    for (const name of names) {
      const match = LOG_FILE_RE.exec(name)
      const full = path.join(dir, name)
      if (match) {
        if (match[1] >= cutoff) continue
        const fst = safeLstat(full)
        if (!fst || fst.isSymbolicLink() || !fst.isFile()) continue
        try {
          unlinkSync(full)
          removedFiles++
          removedBytes += toCount(fst.size)
        } catch {
          // 单个文件删不掉不影响其余裁剪
        }
        continue
      }
      if (name.startsWith(`${STATS_FILE}.tmp-`)) {
        const fst = safeLstat(full)
        if (fst && fst.isFile() && !fst.isSymbolicLink() && ms - fst.mtimeMs > DAY_MS) {
          try {
            unlinkSync(full)
          } catch {
            // 忽略陈旧临时文件
          }
        }
      }
    }
    const stats = readStatsFile()
    let removedDays = 0
    for (const key of Object.keys(stats.days)) {
      if (key < cutoff) {
        delete stats.days[key]
        removedDays++
      }
    }
    if (removedDays) writeStatsFile(stats)
    return { removedFiles, removedBytes, removedDays }
  }

  function maybePrune() {
    const ms = now()
    const last = lastPruneAt.get(dir)
    if (last !== undefined && ms >= last && ms - last < PRUNE_INTERVAL_MS) return
    lastPruneAt.set(dir, ms)
    prune()
  }

  /** 关闭态守卫：未启用时清理已有数据并拒绝一切写入（NFR-OBS-03 零本地持久化）。 */
  function ready() {
    if (enabled()) return true
    if (!readOnly) clear()
    return false
  }

  /** 挂载时同步一次：启用则裁剪过期内容，关闭则清空本地可观测数据。 */
  function start() {
    if (readOnly) return { enabled: enabled(), retentionDays: retentionDays() }
    if (enabled()) {
      lastPruneAt.set(dir, now())
      prune()
    } else {
      clear()
    }
    return { enabled: enabled(), retentionDays: retentionDays() }
  }

  /** 记录检索：关键词（脱敏截断）+ 命中条目 ID + stale/废弃计数。 */
  function recordSearch(input = {}) {
    if (readOnly || !ready()) return false
    const ms = now()
    const hits = Array.isArray(input.hits) ? input.hits : []
    const ids = []
    let staleHits = 0
    let deprecatedHits = 0
    for (const hit of hits) {
      if (!hit || typeof hit !== 'object') continue
      const id = sanitizeId(hit.id, 80)
      if (id) ids.push(id)
      if (hit.stale === true) staleHits++
      if (hit.deprecated === true) deprecatedHits++
    }
    const degraded = input.degraded === true
    const event = {
      v: OBS_SCHEMA_VERSION,
      ts: new Date(ms).toISOString(),
      type: 'search',
      query: sanitizeQuery(input.query),
      topK: toCount(input.topK) || null,
      hits: ids,
      staleHits,
      deprecatedHits,
    }
    if (input.includeDeprecated === true) event.includeDeprecated = true
    if (degraded) event.degraded = true
    if (ids.length === 0) event.empty = true
    appendEvent(event, ms)
    mutateStats((day) => {
      day.searches++
      day.hits += ids.length
      day.staleHits += staleHits
      day.deprecatedHits += deprecatedHits
      if (ids.length === 0) day.emptySearches++
      if (degraded) day.degraded++
    })
    maybePrune()
    return true
  }

  /** 记录校验结果：target / ok / ruleIds / severityMax，不含 commit 或 PR 原文。 */
  function recordCheck(input = {}) {
    if (readOnly || !ready()) return false
    const ms = now()
    const rawIds = Array.isArray(input.ruleIds) ? input.ruleIds : []
    const ruleIds = []
    for (const raw of rawIds) {
      const id = sanitizeId(raw, 32)
      if (id && !ruleIds.includes(id) && ruleIds.length < MAX_RULE_IDS_PER_EVENT) ruleIds.push(id)
    }
    const degraded = input.degraded === true
    const severityMax = sanitizeId(input.severityMax, 16) || null
    const event = {
      v: OBS_SCHEMA_VERSION,
      ts: new Date(ms).toISOString(),
      type: 'check',
      target: sanitizeId(input.target, 32) || 'unknown',
      ok: input.ok === true,
      ruleIds,
      severityMax,
    }
    if (degraded) event.degraded = true
    appendEvent(event, ms)
    mutateStats((day) => {
      day.checks++
      if (input.ok === true) day.checksPassed++
      for (const ruleId of ruleIds) {
        if (!(ruleId in day.violations) && Object.keys(day.violations).length >= MAX_VIOLATION_KEYS) {
          day.violations.__other__ = (day.violations.__other__ ?? 0) + 1
        } else {
          day.violations[ruleId] = (day.violations[ruleId] ?? 0) + 1
        }
      }
      if (degraded) day.degraded++
    })
    maybePrune()
    return true
  }

  /** 记录门禁决策：pass / ask / fail-open / fail-closed（只记规则 ID，不记内容）。 */
  function recordGate(input = {}) {
    if (readOnly || !ready()) return false
    const ms = now()
    const decision = typeof input.decision === 'string' ? input.decision : 'unknown'
    const rawIds = Array.isArray(input.ruleIds) ? input.ruleIds : []
    const ruleIds = []
    for (const raw of rawIds) {
      const id = sanitizeId(raw, 32)
      if (id && !ruleIds.includes(id) && ruleIds.length < MAX_RULE_IDS_PER_EVENT) ruleIds.push(id)
    }
    const event = {
      v: OBS_SCHEMA_VERSION,
      ts: new Date(ms).toISOString(),
      type: 'gate',
      target: sanitizeId(input.target, 32) || 'unknown',
      decision: sanitizeId(decision, 24) || 'unknown',
      ruleIds,
      severityMax: sanitizeId(input.severityMax, 16) || 'none',
    }
    appendEvent(event, ms)
    const gateKey = GATE_KEYS[decision]
    mutateStats((day) => {
      if (gateKey) day.gates[gateKey] = (day.gates[gateKey] ?? 0) + 1
      if (decision === 'fail-open' || decision === 'fail-closed') day.degraded++
    })
    maybePrune()
    return true
  }

  /** 记录异常/降级事件（配置失效、宿主能力缺失、后台任务降级等），只保留短原因。 */
  function recordException(input = {}) {
    if (readOnly || !ready()) return false
    const ms = now()
    const degraded = input.degraded !== false
    const scope = sanitizeId(input.scope, 32) || 'unknown'
    const event = {
      v: OBS_SCHEMA_VERSION,
      ts: new Date(ms).toISOString(),
      type: 'exception',
      scope,
      code: sanitizeId(input.code, 32) || null,
      message: sanitizeText(input.message, 160),
    }
    appendEvent(event, ms)
    mutateStats((day) => {
      day.exceptions++
      if (scope === 'args') day.invalidArgs++
      if (degraded) day.degraded++
    })
    maybePrune()
    return true
  }

  function readStats(opts = {}) {
    if (!readOnly && !enabled()) clear()
    return aggregateStats(readStatsFile(), {
      nowMs: Number.isFinite(opts.nowMs) ? opts.nowMs : now(),
      retentionDays: retentionDays(),
      topViolations: opts.topViolations,
    })
  }

  function logSummary() {
    const st = safeLstat(dir)
    if (!isSafeDirStat(st)) return { files: 0, bytes: 0 }
    let names = []
    try {
      names = readdirSync(dir)
    } catch {
      return { files: 0, bytes: 0 }
    }
    let files = 0
    let bytes = 0
    for (const name of names) {
      if (!LOG_FILE_RE.test(name)) continue
      const fst = safeLstat(path.join(dir, name))
      if (!fst || fst.isSymbolicLink() || !fst.isFile()) continue
      files++
      bytes += toCount(fst.size)
    }
    return { files, bytes }
  }

  function status() {
    const isOn = enabled()
    if (!isOn && !readOnly) clear()
    const days = retentionDays()
    const logs = logSummary()
    const stats = readStats()
    return {
      enabled: isOn,
      dir,
      retentionDays: days,
      logFiles: logs.files,
      logBytes: logs.bytes,
      stats,
      note: isOn ? null : '已关闭：不采集日志与统计，且不保留本地可观测数据',
    }
  }

  return {
    dir,
    enabled,
    retentionDays,
    start,
    clear,
    prune,
    recordSearch,
    recordCheck,
    recordGate,
    recordException,
    readStats,
    status,
  }
}

/** 默认（无宿主实例时的离线工具）记录器：每次按当前环境与配置构造，开销极小且无跨测试状态。 */
export function defaultObservability(host = {}) {
  return createObservability({
    config: host?.config?.observability ?? {},
    logger: host?.logger,
  })
}
