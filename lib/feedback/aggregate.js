/**
 * 反馈聚合领域（唯一 IO 在 scanLogs/readLogText）：从 DSH 会话日志读取
 * `plugin:git-dev-kb/feedback` 记录并按 (kind, entryId) 聚合。
 *
 * 读取边界：
 *   - 不跟随符号链接，只读普通文件；
 *   - 文件和字节预算封顶（默认 80 份 / 单文件 1.5 MiB / 总计 12 MiB），按 mtime 取最新；
 *   - 默认只扫 DSH sessions 目录（而非整个 ~/.dsh，避免误扫 profiles/node_modules）；
 *   - 单帧损坏/坏行只计入 unreadable，单文件失败不影响其余文件。
 * @module lib/feedback/aggregate
 */

import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { zstdDecompressSync } from 'node:zlib'
import { homedir } from 'node:os'
import path from 'node:path'
import { splitZstdFrames } from './zstd.js'

export const FEEDBACK_TYPE = 'plugin:git-dev-kb/feedback'
export const LOG_SUFFIXES = ['.jsonl.zstd', '.jsonl']
export const DEFAULT_SCAN_LIMITS = Object.freeze({
  maxFiles: 80,
  maxFileBytes: 1.5 * 1024 * 1024,
  maxTotalBytes: 12 * 1024 * 1024,
  maxDepth: 5,
})
const IGNORED_DIRS = new Set(['node_modules', '.git', 'profiles', 'cache', 'storages', 'attachments', 'dsh-runtimes', 'skills'])

/** 默认会话日志目录：尊重 GITKB_SESSIONS_DIR / GITKB_HOME（测试隔离）/ DSH_HOME。 */
export function sessionsDir() {
  if (typeof process.env.GITKB_SESSIONS_DIR === 'string' && process.env.GITKB_SESSIONS_DIR.trim()) {
    return path.resolve(process.env.GITKB_SESSIONS_DIR)
  }
  if (typeof process.env.GITKB_HOME === 'string' && process.env.GITKB_HOME.trim()) {
    return path.join(path.resolve(process.env.GITKB_HOME), '.dsh', 'sessions')
  }
  if (typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim()) {
    return path.join(path.resolve(process.env.DSH_HOME), 'sessions')
  }
  return path.join(homedir(), '.dsh', 'sessions')
}

/** 从日志文件解出 JSONL 文本（zstd 多帧 / 纯文本都支持）；单帧损坏跳过。 */
export function readLogText(file) {
  const buf = readFileSync(file)
  if (!file.endsWith('.jsonl.zstd')) return buf.toString('utf8')
  const { frames } = splitZstdFrames(buf)
  const parts = []
  for (const frame of frames) {
    if (frame.skippable) continue
    try {
      parts.push(zstdDecompressSync(buf.subarray(frame.start, frame.end)).toString('utf8'))
    } catch {
      // 单帧损坏时跳过该帧，不让一份日志坏掉整份报告。
    }
  }
  return parts.join('\n')
}

function limitOr(value, fallback) {
  const n = Math.floor(Number(value))
  return Number.isFinite(n) && n > 0 ? n : fallback
}

/**
 * 有界扫描日志文件：只读普通文件、不跟随符号链接、按 mtime 取最新并受文件/字节预算约束。
 * @param {string|string[]} roots
 * @param {{ maxFiles?: number, maxFileBytes?: number, maxTotalBytes?: number, maxDepth?: number }} [opts]
 */
export function scanLogs(roots, opts = {}) {
  const list = (Array.isArray(roots) ? roots : [roots]).filter((r) => typeof r === 'string' && r.length > 0)
  const maxFiles = limitOr(opts.maxFiles, DEFAULT_SCAN_LIMITS.maxFiles)
  const maxFileBytes = limitOr(opts.maxFileBytes, DEFAULT_SCAN_LIMITS.maxFileBytes)
  const maxTotalBytes = limitOr(opts.maxTotalBytes, DEFAULT_SCAN_LIMITS.maxTotalBytes)
  const maxDepth = limitOr(opts.maxDepth, DEFAULT_SCAN_LIMITS.maxDepth)
  const candidates = []
  let skippedSymlink = 0
  let skippedLarge = 0

  const walk = (dir, depth) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      let st
      try {
        st = lstatSync(full)
      } catch {
        continue
      }
      if (st.isSymbolicLink()) { skippedSymlink++; continue }
      if (st.isDirectory()) {
        if (depth < maxDepth && !IGNORED_DIRS.has(entry.name)) walk(full, depth + 1)
        continue
      }
      if (!st.isFile()) continue
      if (!LOG_SUFFIXES.some((suffix) => entry.name.endsWith(suffix)) || entry.name.includes('.bak-')) continue
      if (st.size > maxFileBytes) { skippedLarge++; continue }
      candidates.push({ file: full, size: st.size, mtimeMs: st.mtimeMs })
    }
  }

  for (const root of list) {
    let st
    try {
      st = lstatSync(root)
    } catch {
      continue
    }
    if (st.isSymbolicLink()) { skippedSymlink++; continue }
    if (st.isFile()) {
      if (LOG_SUFFIXES.some((suffix) => root.endsWith(suffix)) && st.size <= maxFileBytes) {
        candidates.push({ file: root, size: st.size, mtimeMs: st.mtimeMs })
      } else if (st.size > maxFileBytes) skippedLarge++
    } else if (st.isDirectory()) {
      walk(root, 0)
    }
  }

  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs || a.file.localeCompare(b.file))
  const files = []
  let totalBytes = 0
  for (const item of candidates) {
    if (files.length >= maxFiles) break
    if (totalBytes + item.size > maxTotalBytes && files.length > 0) break
    files.push(item.file)
    totalBytes += item.size
  }
  return {
    files,
    totalBytes,
    candidates: candidates.length,
    truncated: files.length < candidates.length,
    skippedLarge,
    skippedSymlink,
  }
}

/** 向后兼容的日志收集：返回排序后的文件数组（默认不设数量上限，仍受深度/忽略目录约束）。 */
export function collectLogs(target, opts = {}) {
  const res = scanLogs(target, {
    ...opts,
    maxFiles: opts.maxFiles ?? Number.MAX_SAFE_INTEGER,
    maxTotalBytes: opts.maxTotalBytes ?? Number.MAX_SAFE_INTEGER,
  })
  return [...res.files].sort()
}

function cleanText(value, maxLen) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen)
}

function sanitizeKind(value) {
  const kind = cleanText(value, 32).toLowerCase()
  return /^[a-z][a-z0-9-]*$/.test(kind) ? kind : 'other'
}

/** 聚合反馈：按 (kind, entryId) 计数，保留最近时间与最多 3 条去重备注。 */
export function aggregate(files, opts = {}) {
  const groups = new Map()
  const maxFileBytes = limitOr(opts.maxFileBytes, DEFAULT_SCAN_LIMITS.maxFileBytes)
  const maxGroups = limitOr(opts.maxGroups, 500)
  let events = 0
  let unreadable = 0
  let skipped = 0
  for (const file of Array.isArray(files) ? files : []) {
    let st
    try {
      st = lstatSync(file)
    } catch {
      unreadable++
      continue
    }
    if (st.isSymbolicLink() || !st.isFile() || st.size > maxFileBytes) { skipped++; continue }
    let text
    try {
      text = readLogText(file)
    } catch {
      unreadable++
      continue
    }
    for (const line of text.split('\n')) {
      if (!line.includes(FEEDBACK_TYPE)) continue
      let event
      try {
        event = JSON.parse(line)
      } catch {
        unreadable++
        continue
      }
      if (event?.type !== FEEDBACK_TYPE) continue
      const data = event.data && typeof event.data === 'object' ? event.data : {}
      const kind = sanitizeKind(data.kind)
      const entryId = data.entryId ? cleanText(data.entryId, 120) || '-' : '-'
      const key = `${kind}|${entryId}`
      if (!groups.has(key) && groups.size >= maxGroups) continue
      const hit = groups.get(key) ?? { kind, entryId, count: 0, lastAt: null, notes: [], files: new Set() }
      hit.count++
      hit.files.add(path.basename(file))
      const at = typeof data.at === 'string' && data.at.length <= 40 ? data.at : null
      if (at && (!hit.lastAt || at > hit.lastAt)) hit.lastAt = at
      const note = cleanText(data.note, 80)
      if (note && !hit.notes.includes(note) && hit.notes.length < 3) hit.notes.push(note)
      groups.set(key, hit)
      events++
    }
  }
  const list = [...groups.values()]
    .map((g) => ({ ...g, files: [...g.files].sort() }))
    .sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind) || a.entryId.localeCompare(b.entryId))
  return { groups: list, scanned: (Array.isArray(files) ? files : []).length, events, unreadable, skipped }
}
