#!/usr/bin/env node
/**
 * 代码边界门禁（知识条目 engineering/code-boundaries，工程实践）。
 *
 * 规则：手写源码/脚本/测试单文件硬上限 400 行、预警线 300 行；超限按领域/职责边界拆分，
 * 不允许通过压缩空行规避。扫描范围固定为 lib/、scripts/、tests/ 下的 .js/.mjs。
 *
 * 用法：
 *   node scripts/check-boundaries.mjs            # 校验，超上限退出码 1
 *   node scripts/check-boundaries.mjs --json     # 机器可读结果
 *   node scripts/check-boundaries.mjs --max-lines 450 --warn-lines 320
 *
 * 零第三方依赖；实现保持 <200 行并导出纯函数供单测使用。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const DEFAULT_MAX_LINES = 400
export const DEFAULT_WARN_LINES = 300
export const SCAN_ROOTS = ['lib', 'scripts', 'tests']
const EXTENSIONS = new Set(['.js', '.mjs'])
const IGNORED_DIRS = new Set(['node_modules', '.git', 'coverage', 'dist'])

/** 物理行数：末尾换行不额外算一行，CRLF 与 LF 同口径。 */
export function countLines(text) {
  const source = String(text ?? '')
  if (!source) return 0
  const lines = source.split(/\r?\n/)
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return lines.length
}

/** 递归收集待检查文件（稳定排序）。 */
export function collectSourceFiles(root, scanRoots = SCAN_ROOTS) {
  const files = []
  const walk = (dir) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) walk(full)
        continue
      }
      if (entry.isFile() && EXTENSIONS.has(path.extname(entry.name))) files.push(full)
    }
  }
  for (const rel of scanRoots) walk(path.join(root, rel))
  return files.sort((a, b) => a.localeCompare(b))
}

/**
 * 扫描并返回结构化结果。
 * @param {{ root?: string, maxLines?: number, warnLines?: number, scanRoots?: string[] }} [opts]
 */
export function scanBoundaries(opts = {}) {
  const root = path.resolve(opts.root ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'))
  const maxLines = Number.isInteger(opts.maxLines) && opts.maxLines > 0 ? opts.maxLines : DEFAULT_MAX_LINES
  const warnLines = Number.isInteger(opts.warnLines) && opts.warnLines > 0 ? opts.warnLines : DEFAULT_WARN_LINES
  const rows = []
  for (const file of collectSourceFiles(root, opts.scanRoots ?? SCAN_ROOTS)) {
    let lines = 0
    try {
      lines = countLines(readFileSync(file, 'utf8'))
    } catch {
      continue
    }
    rows.push({ file: path.relative(root, file).replaceAll('\\', '/'), lines })
  }
  rows.sort((a, b) => b.lines - a.lines || a.file.localeCompare(b.file))
  const violations = rows.filter((r) => r.lines > maxLines)
  const warnings = rows.filter((r) => r.lines > warnLines && r.lines <= maxLines)
  return { maxLines, warnLines, files: rows.length, largest: rows.slice(0, 5), violations, warnings }
}

function parseArgs(argv) {
  const out = { json: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--json') out.json = true
    else if (arg === '--max-lines' && argv[i + 1]) out.maxLines = Number(argv[++i])
    else if (arg === '--warn-lines' && argv[i + 1]) out.warnLines = Number(argv[++i])
    else if (arg === '--root' && argv[i + 1]) out.root = argv[++i]
  }
  return out
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const res = scanBoundaries(args)
  if (args.json) {
    console.log(JSON.stringify(res, null, 2))
  } else {
    console.log(`boundaries: 扫描 ${res.files} 个文件，硬上限 ${res.maxLines} 行 / 预警线 ${res.warnLines} 行`)
    const top = res.largest.map((r) => `${r.file}(${r.lines})`).join(', ')
    if (top) console.log(`  最大文件: ${top}`)
    if (res.warnings.length) console.log(`  预警（>${res.warnLines} 行，建议按职责评估拆分）: ${res.warnings.map((r) => `${r.file}(${r.lines})`).join(', ')}`)
    if (res.violations.length) console.error(`  ❌ 超限（>${res.maxLines} 行，必须按领域/职责边界拆分）: ${res.violations.map((r) => `${r.file}(${r.lines})`).join(', ')}`)
    else console.log('boundaries: OK（无文件超过硬上限）')
  }
  process.exitCode = res.violations.length ? 1 : 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
