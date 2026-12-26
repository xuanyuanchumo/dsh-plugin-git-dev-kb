#!/usr/bin/env node
/**
 * 反馈汇总报告（FR-GV-04 的聚合排序侧）。
 *
 * `gitkb_feedback` 把「召回不准 / 内容过期 / 规则误判」写成会话里的
 * `plugin:git-dev-kb/feedback` 记录（ignorable，可重建）。本脚本把散落在各会话日志里的
 * 这些记录读出来，按 (kind, entry_id) 聚合、按次数排序，给出待修条目清单。
 *
 * 实现已提取到 lib/feedback/aggregate.js，供客户端面板数据接口复用；本脚本保留原有导出与 CLI。
 *
 * 用法：
 *   node scripts/feedback-report.mjs                 # 扫描默认会话目录 ~/.dsh/sessions
 *   node scripts/feedback-report.mjs <目录或文件...>  # 指定扫描范围
 *   node scripts/feedback-report.mjs --json          # 输出 JSON（便于接看板）
 *   node scripts/feedback-report.mjs --limit 10      # 只打印前 N 行（默认 20）
 *
 * 只读：不写入任何会话日志，不修改知识库。
 * 零第三方依赖（zstd 用 node:zlib，需要 Node 22.15+ / 24+）。
 */
import path from 'node:path'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  aggregate, collectLogs, FEEDBACK_TYPE, readLogText, scanLogs, sessionsDir,
} from '../lib/feedback/aggregate.js'

export { aggregate, collectLogs, FEEDBACK_TYPE, readLogText }

const CLI_SCAN_LIMITS = { maxFiles: 500, maxFileBytes: 2 * 1024 * 1024, maxTotalBytes: 64 * 1024 * 1024, maxDepth: 6 }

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
  let roots = targets
  if (!roots.length) {
    const sessions = sessionsDir()
    roots = existsSync(sessions) ? [sessions] : [path.join(path.dirname(sessions))]
  }
  const scan = scanLogs(roots, CLI_SCAN_LIMITS)
  const result = aggregate(scan.files, { maxFileBytes: CLI_SCAN_LIMITS.maxFileBytes })
  if (args.includes('--json')) {
    process.stdout.write(JSON.stringify({ ...result, roots, scan: { totalBytes: scan.totalBytes, truncated: scan.truncated } }, null, 2) + '\n')
    return 0
  }
  console.log(renderReport(result, limit))
  if (scan.truncated) console.log(`注意：候选日志 ${scan.candidates} 份，按文件/字节预算仅扫描最新 ${scan.files.length} 份。`)
  return 0
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) process.exit(main(process.argv))
