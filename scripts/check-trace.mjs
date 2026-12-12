#!/usr/bin/env node
/**
 * 需求追溯门禁：
 *   1. 需求文档里的每个 FR-* 必须在追溯矩阵中出现，反之亦然；
 *   2. 同一编号不得在需求文档间重复（防止命名空间冲突再次发生）；
 *   3. 状态必须是四类之一；规划中必须写目标版本（形如 0.5.0，不绑死某个具体版本号，
 *      避免每次发版都要改门禁）；非目标必须写原因；
 *   4. 「已实现 / 部分实现」列出的每个证据路径必须真实存在。
 * 任一失败即非零退出，接入 `npm run verify`。
 */
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const REQ_DOCS = ['docs/01-需求/需求分析.md', 'docs/01-需求/附录-工程与落地.md']
const MATRIX = 'docs/01-需求/需求追溯矩阵.md'
const STATUS = new Set(['已实现', '部分实现', '规划中', '非目标'])
/** 目标版本形态：任意 semver 三元组；门禁只验「写了版本」，不验「是哪个版本」。 */
const TARGET_VERSION_RE = /\d+\.\d+\.\d+/

const errors = []

function idsIn(file) {
  const ids = []
  for (const line of readFileSync(path.join(ROOT, file), 'utf8').split(/\r?\n/)) {
    const m = /^\|\s*(FR-[A-Z]+-\d{2})(?=\s|\|)/.exec(line)
    if (m) ids.push(m[1])
  }
  return ids
}

const reqIds = new Map()
for (const file of REQ_DOCS) {
  for (const id of idsIn(file)) {
    if (reqIds.has(id)) errors.push(`需求编号重复：${id} 同时出现在 ${reqIds.get(id)} 与 ${file}`)
    else reqIds.set(id, file)
  }
}

const matrixRows = new Map()
for (const line of readFileSync(path.join(ROOT, MATRIX), 'utf8').split(/\r?\n/)) {
  if (!/^\|\s*FR-/.test(line)) continue
  const cells = line.split('|').map((s) => s.trim())
  const id = cells[1]
  if (!/^FR-[A-Z]+-\d{2}$/.test(id)) continue
  if (matrixRows.has(id)) errors.push(`矩阵重复行：${id}`)
  matrixRows.set(id, { status: cells[4], evidence: cells[5], note: cells[6] ?? '' })
}

for (const [id, file] of reqIds) {
  if (!matrixRows.has(id)) errors.push(`未登记追溯：${id}（${file}）`)
}
for (const id of matrixRows.keys()) {
  if (!reqIds.has(id)) errors.push(`矩阵存在未知需求：${id}（需求文档已删除或编号写错）`)
}

const counts = { 已实现: 0, 部分实现: 0, 规划中: 0, 非目标: 0 }
for (const [id, row] of matrixRows) {
  if (!STATUS.has(row.status)) {
    errors.push(`${id}: 非法状态 "${row.status}"`)
    continue
  }
  counts[row.status]++
  if (row.status === '规划中' && !TARGET_VERSION_RE.test(row.note)) errors.push(`${id}: 规划中必须写明目标版本（如 0.5.0）`)
  if (row.status === '非目标' && !row.note) errors.push(`${id}: 非目标必须写明原因`)
  if (row.status === '已实现' || row.status === '部分实现') {
    const paths = row.evidence.split('、').map((s) => s.trim()).filter(Boolean)
    if (paths.length === 0) errors.push(`${id}: ${row.status} 但未给出证据路径`)
    for (const p of paths) {
      if (!existsSync(path.join(ROOT, p))) errors.push(`${id}: 证据路径不存在 ${p}`)
    }
  }
}

if (errors.length) {
  console.error('check-trace 失败:\n' + errors.map((e) => '  - ' + e).join('\n'))
  process.exit(1)
}
console.log(`check-trace: ${matrixRows.size} 条需求已追溯（已实现 ${counts['已实现']} / 部分 ${counts['部分实现']} / 规划 ${counts['规划中']} / 非目标 ${counts['非目标']}）。`)
