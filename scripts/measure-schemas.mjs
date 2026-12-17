#!/usr/bin/env node
/**
 * Schema/token 度量：只测固定成本（工具 name+description+parameters、提示段与技能目录 description），
 * 不预测整任务开销。tokens ≈ ceil(bytes/4)。超预算非零退出。
 * 用法：node scripts/measure-schemas.mjs [--write]  （--write 冻结基线）
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { tools } from '../lib/tools.js'
import { parseFrontmatter } from '../lib/yaml-mini.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BUDGET = { toolsTokens: 1200, promptTokens: 400, skillDescTokens: 250 }
const tokens = (s) => Math.ceil(Buffer.byteLength(s, 'utf8') / 4)

const rows = tools.map((t) => {
  const compact = JSON.stringify({ name: t.name, description: t.description, parameters: t.parameters })
  return { name: t.name, bytes: Buffer.byteLength(compact, 'utf8'), tokens: tokens(compact) }
})
const toolsTokens = rows.reduce((s, r) => s + r.tokens, 0)
const promptPath = path.join(ROOT, 'prompts', 'hard-rules.md')
const promptTokens = existsSync(promptPath) ? tokens(readFileSync(promptPath, 'utf8')) : 0
// 宿主技能目录只向模型展示 name + description（不展示 whenToUse/正文），这是每任务固定可见成本。
const skillPath = path.join(ROOT, 'skills', 'git-dev-kb.md')
const skillDesc = existsSync(skillPath)
  ? String(parseFrontmatter(readFileSync(skillPath, 'utf8')).data.description ?? '')
  : ''
const skillDescTokens = skillDesc ? tokens(skillDesc) : 0

console.log('固定成本度量（紧凑 JSON，tokens≈ceil(bytes/4)）:')
for (const r of rows) console.log(`  ${r.name.padEnd(16)} ${String(r.bytes).padStart(5)} bytes  ${String(r.tokens).padStart(4)} tokens`)
console.log(`  工具合计 ${toolsTokens} tokens（预算 ${BUDGET.toolsTokens}）`)
console.log(`  提示段 ${promptTokens} tokens（预算 ${BUDGET.promptTokens}）`)
console.log(`  技能 description ${skillDescTokens} tokens（预算 ${BUDGET.skillDescTokens}）`)

const baselinePath = path.join(ROOT, 'docs', '05-测试', 'schema-baseline.json')
if (process.argv.includes('--write')) {
  writeFileSync(baselinePath, JSON.stringify({
    frozenAt: new Date().toISOString(),
    rows,
    toolsTokens,
    promptTokens,
    skillDescTokens,
    budget: BUDGET,
  }, null, 2) + '\n')
  console.log('已冻结基线 → docs/05-测试/schema-baseline.json')
}

const errors = []
if (toolsTokens > BUDGET.toolsTokens) errors.push(`工具 token 超预算 ${toolsTokens} > ${BUDGET.toolsTokens}`)
if (promptTokens > BUDGET.promptTokens) errors.push(`提示段 token 超预算 ${promptTokens} > ${BUDGET.promptTokens}`)
if (!skillDesc) errors.push('缺少 skills/git-dev-kb.md 的 description')
else if (skillDescTokens > BUDGET.skillDescTokens) errors.push(`技能 description token 超预算 ${skillDescTokens} > ${BUDGET.skillDescTokens}`)
if (errors.length) { console.error(errors.join('\n')); process.exit(1) }
console.log('measure-schemas: 预算内 OK。')
