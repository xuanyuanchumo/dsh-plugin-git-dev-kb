#!/usr/bin/env node
/**
 * 清单互校：dsh-plugin.json ↔ package.json ↔ 运行时工具集合。
 * 版本一致、工具名恰好一次、提示段同名、权限只读。零第三方依赖。
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { tools } from '../lib/tools.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'dsh-plugin.json'), 'utf8'))
const errors = []

if (pkg.version !== manifest.version) errors.push(`版本不一致 package=${pkg.version} manifest=${manifest.version}`)
if (pkg.main !== manifest.facets?.host?.entry) errors.push('main 与 facets.host.entry 不一致')

const ns = manifest.contributes?.['x-tool-namespaces'] ?? []
const declared = []
for (const n of ns) {
  for (const t of n.tools ?? []) declared.push(`${n.publicPrefix}${t}`)
}
const runtime = tools.map((t) => t.name)
const dup = declared.filter((x, i) => declared.indexOf(x) !== i)
if (dup.length) errors.push(`清单工具名重复: ${dup.join(', ')}`)
const sameSet = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())
if (!sameSet(declared, runtime)) errors.push(`清单工具集 ${declared.join(',')} 与运行时 ${runtime.join(',')} 不一致`)

const compTools = (manifest.contributes?.['x-components'] ?? []).flatMap((c) => c.tools ?? [])
if (!sameSet(compTools, runtime)) errors.push('x-components.tools 与运行时工具集不一致')

const sections = (manifest.contributes?.['x-prompt-sections'] ?? []).map((s) => s.name)
if (!sections.includes('git-dev-kb:hard-rules')) errors.push('缺少提示段 git-dev-kb:hard-rules')

for (const p of manifest.permissions ?? []) {
  if (!p.reason) errors.push(`权限 ${p.name} 缺少 reason`)
  if (/write|network|credential/i.test(p.scope)) errors.push(`越权权限 scope=${p.scope}（本插件只读）`)
}

if (errors.length) {
  console.error('validate-manifest 失败:\n' + errors.map((e) => '  - ' + e).join('\n'))
  process.exit(1)
}
console.log(`validate-manifest: OK（${runtime.length} 工具，版本 ${pkg.version}）。`)
