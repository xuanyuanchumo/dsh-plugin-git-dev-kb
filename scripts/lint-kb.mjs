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
const REQUIRED = ['id', 'title', 'type', 'flow', 'priority', 'version', 'last_reviewed', 'owner', 'authority']
const AUTHORITY_VALUES = ['official', 'practice', 'mixed']
const NEEDS_SOURCES = new Set(['official', 'mixed'])
const SECTIONS = ['## 规则', '## 正例', '## 反例', '## 判定方法']

const errors = []
const ids = new Map()
const ruleIds = new Set()

// 收集规则总表登记的 rule_id（rules/registry.yaml 为唯一白名单来源）
const registryPath = path.join(ROOT, 'rules', 'registry.yaml')
if (!existsSync(registryPath)) errors.push('缺少 rules/registry.yaml（规则编号白名单）')
else for (const m of readFileSync(registryPath, 'utf8').matchAll(/id:\s*([A-Z]+-\d+)/g)) ruleIds.add(m[1])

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
      if (data.authority !== undefined && !AUTHORITY_VALUES.includes(data.authority)) {
        errors.push(`${rel}: authority 必须是 ${AUTHORITY_VALUES.join('/')} 之一（当前 ${JSON.stringify(data.authority)}）`)
      }
      if (data.sources !== undefined) {
        if (!Array.isArray(data.sources) || data.sources.length === 0) {
          errors.push(`${rel}: sources 必须是非空 URL 列表（不要留空的 sources 字段）`)
        } else {
          for (const src of data.sources) {
            if (typeof src !== 'string' || !/^https:\/\/\S+$/.test(src)) {
              errors.push(`${rel}: sources 含非法 URL ${JSON.stringify(src)}（仅接受 https）`)
            }
          }
        }
      }
      if (NEEDS_SOURCES.has(data.authority) && (!Array.isArray(data.sources) || data.sources.length === 0)) {
        errors.push(`${rel}: authority=${data.authority} 必须提供至少一条官方来源 sources`)
      }
      if (data.id) {
        if (ids.has(data.id) && layer === 'builtin') errors.push(`${rel}: 重复 id ${data.id}`)
        ids.set(data.id, rel)
      }
      for (const sec of SECTIONS) {
        if (!body.includes(sec)) errors.push(`${rel}: 缺少正文段落 ${sec}`)
      }
      const chars = body.replace(/\s/g, '').length
      if (chars > 3000) errors.push(`${rel}: 正文 ${chars} 字，超过 3000 字上限（应拆分条目）`)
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
