#!/usr/bin/env node
/**
 * 清单互校：dsh-plugin.json ↔ package.json ↔ 运行时工具集合。
 * 版本一致、工具名恰好一次、提示段同名、权限最小（只读 + 受限自有用户数据目录写）。零第三方依赖。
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

// 权限门禁：只读 + 受限自有数据目录写（仅 plugin-data-write，用于 NFR-OBS 本地可观测性）。
// 禁止通用 filesystem-write（写任意路径/仓库）、network、credential；所有权限必须带 reason，
// 且 plugin-data-write 的 reason 必须写明受限目录（observability）以便评审时一眼核对。
const WRITE_SCOPES = new Set(['plugin-data-write'])
for (const p of manifest.permissions ?? []) {
  if (!p.name) errors.push('权限缺少 name')
  if (!p.scope) errors.push(`权限 ${p.name ?? '?'} 缺少 scope`)
  if (!p.reason) errors.push(`权限 ${p.name ?? '?'} 缺少 reason`)
  const scope = String(p.scope ?? '')
  if (/network|credential/i.test(scope)) errors.push(`越权权限 scope=${scope}（本插件不联网、不读凭证）`)
  if (/write/i.test(scope) && !WRITE_SCOPES.has(scope)) errors.push(`越权写权限 scope=${scope}（只允许 plugin-data-write 写用户目录自有数据）`)
  if (scope === 'plugin-data-write' && !/observability/.test(String(p.reason ?? ''))) {
    errors.push(`权限 ${p.name ?? '?'} 的 reason 必须写明受限目录（observability）`)
  }
}

if (errors.length) {
  console.error('validate-manifest 失败:\n' + errors.map((e) => '  - ' + e).join('\n'))
  process.exit(1)
}
console.log(`validate-manifest: OK（${runtime.length} 工具，版本 ${pkg.version}）。`)
