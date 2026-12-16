#!/usr/bin/env node
/**
 * 本地可观测性报表 / 清理（NFR-OBS-01/02/03 的 CLI 入口）。
 *
 * 用法：
 *   npm run obs:report                      # 查看最近 30 天统计与日志概况
 *   node scripts/observability-report.mjs --json
 *   node scripts/observability-report.mjs --clear        # 手动清理全部本地可观测数据
 *   node scripts/observability-report.mjs --dir <目录>   # 指定可观测目录（默认 ~/.dsh/git-dev-kb/observability）
 *
 * 默认只读：不写日志、不写统计；仅 --clear 删除目录（不跟随符号链接）。
 * 数据目录同样尊重 GITKB_HOME / GITKB_OBS_DIR 环境变量。零第三方依赖。
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createObservability } from '../lib/observability/index.js'
import { formatStatsReport } from '../lib/observability/format.js'

function parseArgs(argv) {
  const args = argv.slice(2)
  const out = { json: false, clear: false, help: false, dir: undefined, days: undefined }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--json') out.json = true
    else if (a === '--clear') out.clear = true
    else if (a === '-h' || a === '--help') out.help = true
    else if (a === '--dir') out.dir = args[++i]
    else if (a === '--days') out.days = Number(args[++i])
  }
  return out
}

const HELP = `用法：node scripts/observability-report.mjs [--json] [--clear] [--dir <目录>] [--days N]
  --json        输出 JSON（状态 + 统计）
  --clear       手动清理本地可观测数据（日志与统计）
  --dir <目录>  指定可观测目录（默认 ~/.dsh/git-dev-kb/observability）
  --days N      报表展示的留存窗口天数（默认 30，仅影响读取过滤）`

/** CLI 入口（导出供测试直接调用）。 */
export function main(argv = process.argv) {
  const opts = parseArgs(argv)
  if (opts.help) {
    console.log(HELP)
    return 0
  }
  if (opts.clear) {
    const obs = createObservability({ dir: opts.dir })
    const result = obs.clear()
    if (opts.json) {
      process.stdout.write(JSON.stringify({ dir: obs.dir, ...result }, null, 2) + '\n')
      return 0
    }
    if (result.refused) console.log(`已拒绝清理：${obs.dir} 不是普通目录（疑似符号链接），请人工检查。`)
    else if (!result.removed) console.log('本地无可观测数据（已是干净状态）。')
    else console.log(`已清理本地可观测数据：${result.files} 个文件（${result.bytes} 字节），目录 ${obs.dir}`)
    return 0
  }
  const config = Number.isFinite(opts.days) && opts.days > 0 ? { retentionDays: opts.days } : {}
  const obs = createObservability({ dir: opts.dir, config, write: false })
  const status = obs.status()
  if (opts.json) {
    process.stdout.write(JSON.stringify(status, null, 2) + '\n')
    return 0
  }
  console.log(formatStatsReport(status))
  return 0
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) process.exit(main(process.argv))
