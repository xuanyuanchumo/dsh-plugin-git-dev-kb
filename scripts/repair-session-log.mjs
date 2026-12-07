#!/usr/bin/env node
/**
 * 存量会话日志修复（0.2.0 及更早版本的缺陷迁移）。
 *
 * 背景：0.2.0 用裸 `session.append('git-dev-kb/<kind>', data)` 写插件记录，
 * 未带 `ignorable` 标记。宿主（dsh-session）加载会话时，遇到「本构建未知且
 * 未标 ignorable」的事件类型会拒绝解释整份日志：
 *   contains event type "git-dev-kb/check-result" (seq N) unknown to this harness
 *   and not marked ignorable; refusing to interpret the log
 * 代码修复（改走 appendPluginRecord，写 `plugin:git-dev-kb/*` + ignorable:true）
 * 只防未来；本脚本把已经落盘的旧事件就地迁移成同一形态。
 *
 * 迁移口径（最小、可逆、不重排）：
 *   1) `type` 加 `plugin:` 前缀，进入插件记录命名空间；
 *   2) 补 `ignorable: true`；
 *   3) 只重编码含目标事件的 zstd 帧，其余帧字节不动；
 *   4) seq / time / data 原样保留。
 *
 * 只处理本插件自己的历史类型（`git-dev-kb/*`）。其他未知类型只报告不修改——
 * 它们的写入方与本插件无关，是否 ignorable 应由其作者决定。
 *
 * 用法：
 *   node scripts/repair-session-log.mjs <文件或目录> [--dry-run] [--no-backup]
 *   node scripts/repair-session-log.mjs ~/.dsh/sessions --dry-run
 *
 * 退出码：0 成功（含「无需修复」）；1 失败（解析/写入/自校验不通过）。
 * 零第三方依赖，仅 node 内置（需要 Node 22.15+ / 24+ 的 zlib Zstandard）。
 */
import { readFileSync, writeFileSync, existsSync, statSync, readdirSync, copyFileSync } from 'node:fs'
import { constants, zstdCompressSync, zstdDecompressSync } from 'node:zlib'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const LOG_SUFFIXES = ['.jsonl.zstd', '.jsonl']
const LEGACY_PREFIX = 'git-dev-kb/'
const PLUGIN_PREFIX = 'plugin:'
/** 帧内 checksum 与宿主写入口径一致（dsh-session-persistence-jsonl）。 */
const CHECKSUM_OPTIONS = { params: { [constants.ZSTD_c_checksumFlag]: 1 } }

/**
 * 按 zstd 帧结构切分拼接帧容器，不依赖流式解码（Node 的可读流不接受拼接帧）。
 * 末尾不完整/非法片段作为 tail 原样保留，避免把「撕裂尾帧」当成损坏。
 * @param {Buffer} buf - 整个日志文件内容。
 * @returns {{ frames: {start: number, end: number}[], tailStart: number }} 完整帧区间与尾部起点。
 */
export function splitZstdFrames(buf) {
  const frames = []
  let off = 0
  while (off + 4 <= buf.length) {
    const magic = buf.readUInt32LE(off)
    if (magic === 0xfd2fb528) {
      let p = off + 4
      const descriptor = buf[p++]
      const fcsFlag = descriptor >> 6
      const singleSegment = (descriptor >> 5) & 1
      const hasChecksum = (descriptor >> 2) & 1
      const dictFlag = descriptor & 3
      if (!singleSegment) p += 1
      p += [0, 1, 2, 4][dictFlag]
      p += [singleSegment ? 1 : 0, 2, 4, 8][fcsFlag]
      // 逐块前进：3 字节块头（last/type/size），RLE 块只占 1 字节数据。
      for (;;) {
        if (p + 3 > buf.length) return { frames, tailStart: off }
        const header = buf[p] | (buf[p + 1] << 8) | (buf[p + 2] << 16)
        p += 3
        const last = header & 1
        const type = (header >> 1) & 3
        const size = header >> 3
        p += type === 1 ? 1 : size
        if (p > buf.length) return { frames, tailStart: off }
        if (last) break
      }
      if (hasChecksum) p += 4
      if (p > buf.length) return { frames, tailStart: off }
      frames.push({ start: off, end: p })
      off = p
    } else if ((magic & 0xffffff00) === 0x184d2a00) {
      // 可跳过帧（skippable frame）：8 字节头 + 负载长度。
      if (off + 8 > buf.length) return { frames, tailStart: off }
      const size = buf.readUInt32LE(off + 4)
      const next = off + 8 + size
      if (next > buf.length) return { frames, tailStart: off }
      frames.push({ start: off, end: next, skippable: true })
      off = next
    } else {
      return { frames, tailStart: off }
    }
  }
  return { frames, tailStart: off }
}

/** 该事件是否需要迁移（旧命名空间 + 未标 ignorable）。 */
export function needsRepair(event) {
  return typeof event?.type === 'string' && event.type.startsWith(LEGACY_PREFIX) && event.ignorable !== true
}

/**
 * 迁移单行 JSON。保持键序与其余字节不变：只替换 type 前缀、在末尾补 ignorable。
 * @param {string} line - 一行 JSON 文本（无换行符）。
 * @returns {{ line: string, changed: boolean }} 迁移结果。
 */
export function repairLine(line) {
  const event = JSON.parse(line)
  if (!needsRepair(event)) return { line, changed: false }
  const from = `"type":"${event.type}"`
  if (!line.includes(from)) throw new Error(`无法定位 type 字段：${event.type}`)
  let next = line.replace(from, `"type":"${PLUGIN_PREFIX}${event.type}"`)
  if (!next.endsWith('}')) throw new Error(`事件行结构意外（不以 } 结尾）：seq ${event.seq}`)
  next = next.slice(0, -1) + ',"ignorable":true}'
  const check = JSON.parse(next)
  if (!check.ignorable || check.type !== PLUGIN_PREFIX + event.type) throw new Error(`迁移后自检失败：seq ${event.seq}`)
  if (check.seq !== event.seq || check.time !== event.time) throw new Error(`迁移改动越界：seq ${event.seq}`)
  return { line: next, changed: true }
}

/** 对一段 JSONL 文本做迁移，返回新文本与统计。 */
export function repairText(text) {
  const lines = text.split('\n')
  let changed = 0
  const repaired = lines.map((line) => {
    if (!line.trim()) return line
    let event
    try {
      event = JSON.parse(line)
    } catch {
      throw new Error('日志含不可解析的行，拒绝改写（请先人工确认）')
    }
    const result = repairLine(line)
    if (result.changed) changed++
    return result.changed ? result.line : line
  })
  return { text: repaired.join('\n'), changed }
}

/**
 * 迁移一份会话日志内容。
 * @param {Buffer} buf - 文件字节。
 * @param {{ compression?: 'zstd' | 'plain' }} [options] - 物理编码。
 * @returns {{ buffer: Buffer, changed: number, frames: number, skippedTypes: string[] }} 新内容与统计。
 */
export function repairLogBuffer(buf, options = {}) {
  const compression = options.compression ?? 'zstd'
  if (compression === 'plain') {
    const { text, changed } = repairText(buf.toString('utf8'))
    return { buffer: Buffer.from(text, 'utf8'), changed, frames: 0 }
  }
  const { frames, tailStart } = splitZstdFrames(buf)
  if (frames.length === 0) throw new Error('不是有效的 zstd 会话日志（未找到任何完整帧）')
  const parts = []
  let changed = 0
  for (const frame of frames) {
    const raw = buf.subarray(frame.start, frame.end)
    if (frame.skippable) {
      parts.push(raw)
      continue
    }
    const text = zstdDecompressSync(raw).toString('utf8')
    if (!text.includes(`"type":"${LEGACY_PREFIX}`)) {
      parts.push(raw)
      continue
    }
    const result = repairText(text)
    if (result.changed === 0) {
      parts.push(raw)
      continue
    }
    changed += result.changed
    parts.push(zstdCompressSync(Buffer.from(result.text, 'utf8'), CHECKSUM_OPTIONS))
  }
  // 撕裂尾部的残帧原样保留：宿主侧有既定的尾帧修复流程，脚本不越权处理。
  if (tailStart < buf.length) parts.push(buf.subarray(tailStart))
  return { buffer: Buffer.concat(parts), changed, frames: frames.length }
}

/** 从目标路径收集日志文件（文件本身或目录递归）。 */
export function collectLogFiles(target) {
  if (!existsSync(target)) throw new Error(`路径不存在：${target}`)
  const stat = statSync(target)
  if (stat.isFile()) return [target]
  const files = []
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    const full = path.join(target, entry.name)
    if (entry.isDirectory()) files.push(...collectLogFiles(full))
    else if (LOG_SUFFIXES.some((suffix) => entry.name.endsWith(suffix)) && !entry.name.includes('.bak-')) files.push(full)
  }
  return files.sort()
}

/**
 * 迁移单个文件：默认先备份，再就地写入，并做写入后自校验。
 * @param {string} file - 日志文件绝对路径。
 * @param {{ dryRun?: boolean, backup?: boolean, now?: Date }} [options] - dryRun 只报告。
 * @returns {{ file: string, changed: number, frames: number, backup?: string, dryRun: boolean }} 结果。
 */
export function repairFile(file, options = {}) {
  const dryRun = options.dryRun === true
  const withBackup = options.backup !== false
  const compression = file.endsWith('.jsonl.zstd') ? 'zstd' : 'plain'
  const buf = readFileSync(file)
  const { buffer, changed, frames } = repairLogBuffer(buf, { compression })
  if (changed === 0) return { file, changed: 0, frames, dryRun }
  assertSameShape(buf, buffer, compression)
  if (dryRun) return { file, changed, frames, dryRun }
  let backup
  if (withBackup) {
    const stamp = (options.now ?? new Date()).toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-')
    backup = `${file}.bak-${stamp}`
    copyFileSync(file, backup)
  }
  writeFileSync(file, buffer)
  return { file, changed, frames, backup, dryRun }
}

/** 写入前自校验：帧数/行数/seq 序列必须与原文一致，且不再有未迁移的旧事件。 */
function assertSameShape(before, after, compression) {
  const decode = (buf) => {
    if (compression === 'plain') return [buf.toString('utf8')]
    const { frames } = splitZstdFrames(buf)
    return frames.filter((f) => !f.skippable).map((f) => zstdDecompressSync(buf.subarray(f.start, f.end)).toString('utf8'))
  }
  const beforeTexts = decode(before)
  const afterTexts = decode(after)
  if (beforeTexts.length !== afterTexts.length) throw new Error('自校验失败：帧数变化')
  const beforeLines = beforeTexts.join('').split('\n')
  const afterLines = afterTexts.join('').split('\n')
  if (beforeLines.length !== afterLines.length) throw new Error('自校验失败：行数变化')
  const seqs = []
  for (const [index, line] of afterLines.entries()) {
    if (!line.trim()) continue
    const event = JSON.parse(line)
    if (needsRepair(event)) throw new Error(`自校验失败：仍有未迁移事件 ${event.type} @seq ${event.seq}`)
    if (event.type !== 'session') seqs.push(event.seq)
    if (beforeLines[index] !== line && !beforeLines[index].includes(LEGACY_PREFIX)) {
      throw new Error(`自校验失败：改动了无关行 ${index}`)
    }
  }
  const beforeSeqs = beforeLines.filter((l) => l.trim()).map((l) => JSON.parse(l)).filter((e) => e.type !== 'session').map((e) => e.seq)
  if (JSON.stringify(seqs) !== JSON.stringify(beforeSeqs)) throw new Error('自校验失败：seq 序列变化')
}

const HELP = `用法：node scripts/repair-session-log.mjs <文件或目录> [选项]

把旧版插件写入的 git-dev-kb/* 非 ignorable 事件迁移为
plugin:git-dev-kb/* + ignorable:true，避免宿主拒绝加载整份会话历史。

选项：
  --dry-run      只统计，不写盘
  --no-backup    不生成 .bak-<时间戳> 备份
  -h, --help     显示本帮助`

async function main(argv) {
  const args = argv.slice(2)
  if (args.includes('-h') || args.includes('--help') || args.length === 0) {
    console.log(HELP)
    return 0
  }
  const targets = args.filter((a) => !a.startsWith('-'))
  const dryRun = args.includes('--dry-run')
  const backup = !args.includes('--no-backup')
  let totalFiles = 0
  let touched = 0
  let totalEvents = 0
  for (const target of targets) {
    for (const file of collectLogFiles(target)) {
      totalFiles++
      const result = repairFile(file, { dryRun, backup })
      if (result.changed > 0) {
        touched++
        totalEvents += result.changed
        const tail = result.backup ? `，备份 ${path.basename(result.backup)}` : ''
        console.log(`${dryRun ? '[dry-run] ' : ''}修复 ${result.changed} 条事件 / ${result.frames} 帧：${file}${tail}`)
      }
    }
  }
  console.log(`repair-session-log: 扫描 ${totalFiles} 个日志，${touched} 个需要修复，共迁移 ${totalEvents} 条事件${dryRun ? '（未写盘）' : ''}。`)
  return 0
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) {
  main(process.argv)
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(`repair-session-log 失败：${error.message}`)
      process.exit(1)
    })
}
