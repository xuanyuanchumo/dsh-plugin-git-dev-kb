#!/usr/bin/env node
/**
 * 知识库 lint：必填字段、四段正文、重复 id、rule_refs 孤链。
 * 任一失败即非零退出（发布门禁）。零第三方依赖。
 */
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseFrontmatter } from '../lib/yaml-mini.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const KB = path.join(ROOT, 'kb')
const REQUIRED = ['id', 'title', 'type', 'flow', 'priority', 'version', 'last_reviewed', 'owner']
const SECTIONS = ['## 规则', '## 正例', '## 反例', '## 判定方法']

const errors = []
const ids = new Map()
const ruleIds = new Set()

// 收集规则清单中登记的 rule_id（附录 B / rules/*.yaml）
for (const f of ['workflow.yaml']) {
  const p = path.join(ROOT, 'rules', f)
  if (existsSync(p)) {
    for (const m of readFileSync(p, 'utf8').matchAll(/id:\s*([A-Z]+-\d+)/g)) ruleIds.add(m[1])
  }
}
// 内置规则 id（与 lib/check 对齐）
for (const id of ['CC-000', 'CC-001', 'CC-002', 'CC-003', 'CC-004', 'CC-005', 'BR-000', 'BR-001', 'BR-002', 'BR-003', 'BR-004', 'PR-000', 'PR-001', 'PR-002', 'PR-003', 'PR-004', 'WF-000', 'WF-001', 'WF-002', 'WF-003', 'WF-004', 'WF-005', 'SEC-001', 'SEC-002', 'SEC-003']) ruleIds.add(id)

for (const layer of ['builtin', 'team']) {
  const base = path.join(KB, layer)
  if (!existsSync(base)) continue
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name)
      if (statSync(full).isDirectory()) { walk(full); continue }
      if (!name.endsWith('.md')) continue
      const { data, body } = parseFrontmatter(readFileSync(full, 'utf8'))
      const rel = path.relative(KB, full)
      for (const field of REQUIRED) {
        if (data[field] === undefined || data[field] === null) errors.push(`${rel}: 缺少字段 ${field}`)
      }
      if (data.id) {
        if (ids.has(data.id) && layer === 'builtin') errors.push(`${rel}: 重复 id ${data.id}`)
        ids.set(data.id, rel)
      }
      for (const sec of SECTIONS) {
        if (!body.includes(sec)) errors.push(`${rel}: 缺少正文段落 ${sec}`)
      }
      for (const ref of data.rule_refs ?? []) {
        if (!ruleIds.has(ref)) errors.push(`${rel}: rule_ref ${ref} 无对应规则（孤链）`)
      }
    }
  }
  walk(base)
}

if (errors.length) {
  console.error('lint-kb 失败:\n' + errors.map((e) => '  - ' + e).join('\n'))
  process.exit(1)
}
console.log(`lint-kb: ${ids.size} entries OK.`)
