/**
 * 可观测性磁盘存储（唯一 IO 模块）：目录/文件安全边界、追加日志、原子统计写入、
 * 留存裁剪、手动清理与目录摘要。所有方法 fail-soft，不向调用方抛异常。
 *
 * 安全约束：目录或文件若为符号链接一律拒绝读写与删除；日志单日 512 KiB 封顶，
 * 统计文件 256 KiB 封顶并原子 rename 写入。
 * @module lib/observability/store
 */

import {
  appendFileSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, unlinkSync, writeFileSync,
} from 'node:fs'
import path from 'node:path'
import {
  MAX_LOG_FILE_BYTES, MAX_STATS_FILE_BYTES, OBS_SCHEMA_VERSION, PRUNE_INTERVAL_MS,
  cutoffDayKey, dayKey,
} from './config.js'
import { emptyDay, emptyStats, normalizeStats, toCount } from './stats.js'

const LOG_FILE_RE = /^events-(\d{4}-\d{2}-\d{2})\.jsonl$/
const STATS_FILE = 'stats.json'
const DAY_MS = 24 * 60 * 60 * 1000

/** 进程内裁剪节流表：dir → 上次裁剪时间（毫秒）。 */
const lastPruneAt = new Map()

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

/**
 * 创建存储实例（闭包持有 dir/now/retentionDays/warnOnce，避免模块级可变配置）。
 * @param {{ dir: string, now: () => number, retentionDays: () => number, warnOnce: (message: string) => void }} deps
 */
export function createObsStore(deps) {
  const { dir, now, retentionDays, warnOnce } = deps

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

  function markPruned() {
    lastPruneAt.set(dir, now())
  }

  function maybePrune() {
    const ms = now()
    const last = lastPruneAt.get(dir)
    if (last !== undefined && ms >= last && ms - last < PRUNE_INTERVAL_MS) return
    lastPruneAt.set(dir, ms)
    prune()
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

  return {
    ensureDir, appendEvent, readStatsFile, writeStatsFile, mutateStats, clear, prune,
    markPruned, maybePrune, logSummary,
  }
}
