#!/usr/bin/env node
/**
 * 反馈汇总报告（FR-GV-04 的聚合排序侧）。
 *
 * `gitkb_feedback` 把「召回不准 / 内容过期 / 规则误判」写成会话里的
 * `plugin:git-dev-kb/feedback` 记录（ignorable，可重建）。本脚本把散落在各会话日志里的
 * 这些记录读出来，按 (kind, entry_id) 聚合、按次数排序，给出待修条目清单。
 *
 * 用法：
 *   node scripts/feedback-report.mjs                 # 扫描默认目录 ~/.dsh
 *   node scripts/feedback-report.mjs <目录或文件...>  # 指定扫描范围
 *   node scripts/feedback-report.mjs --json          # 输出 JSON（便于接看板）
 *   node scripts/feedback-report.mjs --limit 10      # 只打印前 N 行（默认 20）
 *
 * 只读：不写入任何会话日志，不修改知识库。
 * 零第三方依赖（zstd 用 node:zlib，需要 Node 22.15+ / 24+）。
 */
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs'
import { zstdDecompressSync } from 'node:zlib'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { splitZstdFrames } from './repair-session-log.mjs'

const FEEDBACK_TYPE = 'plugin:git-dev-kb/feedback'
const LOG_SUFFIXES = ['.jsonl.zstd', '.jsonl']

/** 从日志文件解出 JSONL 文本（zstd 多帧 / 纯文本都支持）。 */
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

/** 递归收集日志文件。 */
export function collectLogs(target) {
  if (!existsSync(target)) return []
  const st = statSync(target)
  if (st.isFile()) return LOG_SUFFIXES.some((s) => target.endsWith(s)) ? [target] : []
  const out = []
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    const full = path.join(target, entry.name)
    if (entry.isDirectory()) out.push(...collectLogs(full))
    else if (LOG_SUFFIXES.some((s) => entry.name.endsWith(s)) && !entry.name.includes('.bak-')) out.push(full)
  }
  return out.sort()
}

/**
 * 聚合反馈：按 (kind, entryId) 计数，保留最近时间与最多 3 条去重备注。
 * @param {string[]} files
 * @returns {{ groups: object[], scanned: number, events: number, unreadable: number }}
 */
export function aggregate(files) {
  const groups = new Map()
  let events = 0
  let unreadable = 0
  for (const file of files) {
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
      const data = event.data ?? {}
      const kind = String(data.kind ?? 'other')
      const entryId = data.entryId ? String(data.entryId) : '-'
      const key = `${kind}|${entryId}`
      const hit = groups.get(key) ?? { kind, entryId, count: 0, lastAt: null, notes: [], files: new Set() }
      hit.count++
      hit.files.add(path.basename(file))
      const at = typeof data.at === 'string' ? data.at : null
      if (at && (!hit.lastAt || at > hit.lastAt)) hit.lastAt = at
      const note = String(data.note ?? '').trim().slice(0, 80)
      if (note && !hit.notes.includes(note) && hit.notes.length < 3) hit.notes.push(note)
      groups.set(key, hit)
      events++
    }
  }
  const list = [...groups.values()]
    .map((g) => ({ ...g, files: [...g.files].sort() }))
    .sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind) || a.entryId.localeCompare(b.entryId))
  return { groups: list, scanned: files.length, events, unreadable }
}

/** 人可读表格。 */
export function renderReport(result, limit = 20) {
  if (result.events === 0) {
    return `feedback-report: 扫描 ${result.scanned} 个日志，未发现 ${FEEDBACK_TYPE} 记录。\n（用 gitkb_feedback 登记反馈后，再运行本脚本即可看到汇总。）`
  }
  const lines = [
    `feedback-report: 扫描 ${result.scanned} 个日志，共 ${result.events} 条反馈，分 ${result.groups.length} 组${result.unreadable ? `（${result.unreadable} 行不可解析，已跳过）` : ''}`,
    '',
    '| # | 次数 | 类型 | 条目 | 最近 | 备注 |',
    '| --- | --- | --- | --- | --- | --- |',
  ]
  for (const [i, g] of result.groups.slice(0, limit).entries()) {
    lines.push(`| ${i + 1} | ${g.count} | ${g.kind} | ${g.entryId} | ${g.lastAt ?? '-'} | ${g.notes.join(' / ') || '-'} |`)
  }
  if (result.groups.length > limit) lines.push(`| … | | | 另有 ${result.groups.length - limit} 组（用 --limit 调整） | | |`)
  lines.push('', '处理口径：`outdated` → 更新条目并重跑 verify；`recall-miss` → 补 tags/语义组/标题；`wrong-rule` → 复核规则严重度与 fix_hint。')
  return lines.join('\n')
}

function main(argv) {
  const args = argv.slice(2)
  if (args.includes('-h') || args.includes('--help')) {
    console.log('用法：node scripts/feedback-report.mjs [目录或文件...] [--json] [--limit N]')
    return 0
  }
  const limitAt = args.indexOf('--limit')
  const limit = limitAt === -1 ? 20 : Math.max(1, Number(args[limitAt + 1]) || 20)
  const targets = args.filter((a, i) => !a.startsWith('--') && (limitAt === -1 || i !== limitAt + 1))
  const roots = targets.length ? targets : [path.join(homedir(), '.dsh')]
  const files = roots.flatMap((r) => collectLogs(r))
  const result = aggregate(files)
  if (args.includes('--json')) {
    process.stdout.write(JSON.stringify({ ...result, roots }, null, 2) + '\n')
    return 0
  }
  console.log(renderReport(result, limit))
  return 0
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) process.exit(main(process.argv))
