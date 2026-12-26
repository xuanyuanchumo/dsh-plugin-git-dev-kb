/**
 * 反馈读取器（面板/HTTP 层使用）：带 TTL 缓存的有界扫描 + 聚合。
 * 缓存避免每次打开面板都解压大量会话帧；无定时器、无资源泄漏，dispose 仅清状态。
 * @module lib/feedback/reader
 */

import path from 'node:path'
import { aggregate, DEFAULT_SCAN_LIMITS, scanLogs, sessionsDir } from './aggregate.js'

export const DEFAULT_FEEDBACK_TTL_MS = 30_000
export const DEFAULT_FEEDBACK_MIN_REFRESH_MS = 2_000
export const DEFAULT_FEEDBACK_MAX_GROUPS = 40

function emptySummary(generatedAt, degraded, message) {
  return {
    events: 0,
    groups: 0,
    top: [],
    scannedFiles: 0,
    totalBytes: 0,
    unreadable: 0,
    truncated: false,
    skippedLarge: 0,
    skippedSymlink: 0,
    cached: false,
    generatedAt,
    degraded,
    message: message ?? null,
  }
}

export function summarize(result, meta, nowIso) {
  const top = (result.groups ?? []).slice(0, DEFAULT_FEEDBACK_MAX_GROUPS).map((g) => ({
    kind: g.kind,
    entryId: g.entryId,
    count: g.count,
    lastAt: g.lastAt,
    notes: g.notes ?? [],
    fileCount: g.files?.length ?? 0,
  }))
  return {
    events: result.events ?? 0,
    groups: (result.groups ?? []).length,
    top,
    scannedFiles: result.scanned ?? 0,
    totalBytes: meta?.totalBytes ?? 0,
    unreadable: result.unreadable ?? 0,
    truncated: Boolean(meta?.truncated),
    skippedLarge: meta?.skippedLarge ?? 0,
    skippedSymlink: meta?.skippedSymlink ?? 0,
    cached: false,
    generatedAt: nowIso,
    degraded: false,
    message: null,
  }
}

/**
 * @param {{ roots?: string[], ttlMs?: number, limits?: object, now?: () => number, logger?: any }} [deps]
 */
export function createFeedbackReader(deps = {}) {
  const roots = Array.isArray(deps.roots) && deps.roots.length > 0
    ? deps.roots
    : [sessionsDir()]
  const ttlMs = Number.isFinite(deps.ttlMs) && deps.ttlMs >= 0 ? deps.ttlMs : DEFAULT_FEEDBACK_TTL_MS
  const now = typeof deps.now === 'function' ? deps.now : () => Date.now()
  const limits = { ...DEFAULT_SCAN_LIMITS, ...(deps.limits ?? {}) }
  let cache = null
  let lastAttemptAt = 0
  let warned = false

  function read(opts = {}) {
    const ms = now()
    if (!opts.refresh && cache && ms - cache.at < ttlMs) {
      return { ...cache.value, cached: true }
    }
    // 显式刷新也做节流：避免连续点击/脚本刷接口反复解压会话日志。
    if (opts.refresh && cache && ms - lastAttemptAt < DEFAULT_FEEDBACK_MIN_REFRESH_MS) {
      return { ...cache.value, cached: true }
    }
    lastAttemptAt = ms
    const nowIso = new Date(ms).toISOString()
    try {
      const scan = scanLogs(roots, limits)
      const result = aggregate(scan.files, { maxFileBytes: limits.maxFileBytes })
      const value = summarize(result, scan, nowIso)
      cache = { at: ms, value }
      return value
    } catch (err) {
      if (!warned) {
        warned = true
        try {
          deps.logger?.warn?.(`git-dev-kb: 反馈日志读取失败，面板显示降级数据（${err instanceof Error ? err.message : String(err)}）`)
        } catch {
          // logger 不可用时静默
        }
      }
      if (cache) return { ...cache.value, cached: true, degraded: true, message: 'feedback_scan_failed' }
      return emptySummary(nowIso, true, 'feedback_scan_failed')
    }
  }

  function dispose() {
    cache = null
  }

  return { roots: roots.map((r) => path.resolve(r)), read, dispose }
}
