#!/usr/bin/env node
/**
 * 换行与编码守卫（把 .gitattributes 的策略变成可执行门禁）。
 *
 * 规则：
 *   - 全仓库文本文件：LF、UTF-8 无 BOM、末尾恰好一个换行；
 *   - Windows 专用批处理（.bat/.cmd）：CRLF；
 *   - 二进制（.png/.jpg/.zip/.tgz 等）与非文本不检查。
 *
 * 退出码非 0 即失败，供 CI 与本地 verify 共用。零第三方依赖。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// 本地工具工作目录（.dsh 运行时技能缓存、.cycles 迭代状态、data 论文索引等）不属于仓库内容，与 .dsh-sandbox 一样跳过。
const SKIP_DIRS = new Set(['.git', 'node_modules', 'coverage', '.tmp', '.dsh-sandbox', '.dsh', '.cycles', 'data'])
const CRLF_EXT = new Set(['.bat', '.cmd'])
const TEXT_EXT = new Set([
  '.js', '.mjs', '.cjs', '.json', '.md', '.yaml', '.yml', '.txt', '.html', '.css',
  '.ps1', '.sh', '.toml', '.ini', '.xml', '.csv',
])
const TEXT_NAMES = new Set([
  'LICENSE', 'NOTICE', 'CODEOWNERS', '.gitattributes', '.editorconfig', '.gitignore', '.npmrc', 'SHA256SUMS',
])

function isText(file) {
  return TEXT_EXT.has(path.extname(file)) || TEXT_NAMES.has(path.basename(file))
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue
    const full = path.join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) walk(full, out)
    else if (isText(full)) out.push(full)
  }
  return out
}

const errors = []
let checked = 0

for (const file of walk(ROOT)) {
  const rel = path.relative(ROOT, file).replaceAll('\\', '/')
  const buf = readFileSync(file)
  checked++

  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    errors.push(`${rel}: 含 UTF-8 BOM`)
  }
  const text = buf.toString('utf8')
  const wantCrlf = CRLF_EXT.has(path.extname(file).toLowerCase())
  const hasCrlf = text.includes('\r\n')
  const loneLf = /(^|[^\r])\n/.test(text)

  if (wantCrlf) {
    if (loneLf) errors.push(`${rel}: .bat/.cmd 必须全 CRLF，存在裸 LF`)
  } else if (hasCrlf) {
    errors.push(`${rel}: 必须 LF，发现 CRLF`)
  }
  if (text.endsWith('\n\n')) errors.push(`${rel}: 末尾多余空行（应恰好一个换行）`)
  if (!text.endsWith('\n')) errors.push(`${rel}: 缺少末尾换行`)
}

if (errors.length) {
  console.error(`verify-eol 失败（${errors.length} 项）：\n${errors.map((e) => '  - ' + e).join('\n')}`)
  process.exit(1)
}
console.log(`verify-eol: ${checked} 个文本文件符合 LF/BOM/末尾换行策略。`)
