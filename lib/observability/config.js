/**
 * 可观测性配置与时间工具：目录解析（GITKB_HOME / GITKB_OBS_DIR）、留存夹取、UTC 日键。
 * 纯配置/纯函数，无文件 IO；可由 CLI 只读报表与运行时记录器共用。
 * @module lib/observability/config
 */

import { homedir } from 'node:os'
import path from 'node:path'
import { live } from '../live.js'

export const OBS_SCHEMA_VERSION = 1
export const DEFAULT_RETENTION_DAYS = 30
export const MIN_RETENTION_DAYS = 1
export const MAX_RETENTION_DAYS = 365
export const MAX_LOG_FILE_BYTES = 512 * 1024
export const MAX_STATS_FILE_BYTES = 256 * 1024
export const MAX_RULE_IDS_PER_EVENT = 50
export const MAX_VIOLATION_KEYS = 100
export const PRUNE_INTERVAL_MS = 6 * 60 * 60 * 1000
export const DAY_MS = 24 * 60 * 60 * 1000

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
