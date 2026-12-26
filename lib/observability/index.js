/**
 * 本地可观测性门面（NFR-OBS-01 / NFR-OBS-02 / NFR-OBS-03）。
 *
 * 领域拆分（每个模块单一职责，门面保留既有公共导出）：
 *   - config.js：目录解析、留存夹取、UTC 日键（无 IO）
 *   - stats.js：日桶模型、磁盘数据规整、窗口聚合（纯函数）
 *   - store.js：目录/日志/统计文件读写、清理与裁剪（唯一 IO）
 *   - privacy.js：落盘前脱敏（纯函数）
 *   - format.js：命令/CLI 报表文本（纯函数）
 *
 * 落点仅用户目录 `~/.dsh/git-dev-kb/observability/`（可经 GITKB_HOME / GITKB_OBS_DIR 重定向）；
 * 不写仓库、不写宿主配置、不联网、默认不上报。关闭（observability.enabled=false）时清理已有数据且零本地持久化。
 * 所有方法 fail-soft（吞掉 IO 异常并只告警一次），绝不影响检索/校验/门禁主流程。
 * @module lib/observability
 */

import { live } from '../live.js'
import { sanitizeId, sanitizeQuery, sanitizeText } from './privacy.js'
import {
  DEFAULT_RETENTION_DAYS, MAX_LOG_FILE_BYTES, MAX_RETENTION_DAYS, MAX_RULE_IDS_PER_EVENT,
  MAX_STATS_FILE_BYTES, MAX_VIOLATION_KEYS, MIN_RETENTION_DAYS, OBS_SCHEMA_VERSION,
  PRUNE_INTERVAL_MS, clampRetentionDays, cutoffDayKey, dayKey, observabilityDir,
} from './config.js'
import { aggregateStats } from './stats.js'
import { createObsStore } from './store.js'

export {
  DEFAULT_RETENTION_DAYS, MAX_LOG_FILE_BYTES, MAX_RETENTION_DAYS, MAX_RULE_IDS_PER_EVENT,
  MAX_STATS_FILE_BYTES, MAX_VIOLATION_KEYS, MIN_RETENTION_DAYS, OBS_SCHEMA_VERSION,
  PRUNE_INTERVAL_MS, aggregateStats, clampRetentionDays, cutoffDayKey, dayKey, observabilityDir,
}

const GATE_KEYS = { pass: 'pass', ask: 'ask', 'fail-open': 'failOpen', 'fail-closed': 'failClosed' }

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

  const store = createObsStore({ dir, now, retentionDays, warnOnce })
  const { appendEvent, mutateStats, readStatsFile, maybePrune, logSummary } = store

  /** 关闭态守卫：未启用时清理已有数据并拒绝一切写入（NFR-OBS-03 零本地持久化）。 */
  function ready() {
    if (enabled()) return true
    if (!readOnly) store.clear()
    return false
  }

  /** 挂载时同步一次：启用则裁剪过期内容，关闭则清空本地可观测数据。 */
  function start() {
    if (readOnly) return { enabled: enabled(), retentionDays: retentionDays() }
    if (enabled()) {
      store.markPruned()
      store.prune()
    } else {
      store.clear()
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
      topK: Number.isFinite(Number(input.topK)) && Number(input.topK) > 0 ? Math.floor(Number(input.topK)) : null,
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

  function sanitizeRuleIds(rawIds) {
    const ruleIds = []
    for (const raw of Array.isArray(rawIds) ? rawIds : []) {
      const id = sanitizeId(raw, 32)
      if (id && !ruleIds.includes(id) && ruleIds.length < MAX_RULE_IDS_PER_EVENT) ruleIds.push(id)
    }
    return ruleIds
  }

  /** 记录校验结果：target / ok / ruleIds / severityMax，不含 commit 或 PR 原文。 */
  function recordCheck(input = {}) {
    if (readOnly || !ready()) return false
    const ms = now()
    const ruleIds = sanitizeRuleIds(input.ruleIds)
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
    const ruleIds = sanitizeRuleIds(input.ruleIds)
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
    if (!readOnly && !enabled()) store.clear()
    return aggregateStats(readStatsFile(), {
      nowMs: Number.isFinite(opts.nowMs) ? opts.nowMs : now(),
      retentionDays: retentionDays(),
      topViolations: opts.topViolations,
    })
  }

  function status() {
    const isOn = enabled()
    if (!isOn && !readOnly) store.clear()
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
    clear: store.clear,
    prune: store.prune,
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
