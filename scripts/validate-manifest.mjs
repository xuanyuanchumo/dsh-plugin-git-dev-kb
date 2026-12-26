#!/usr/bin/env node
/**
 * 清单互校：dsh-plugin.json ↔ package.json ↔ 运行时工具集合 ↔ 客户端 bundle。
 * 版本一致、工具名恰好一次、提示段同名、权限最小（只读 + 受限自有用户数据目录写 + 明确边界的本地/出站网络）、客户端 facets 完整。零第三方依赖。
 */
import { existsSync, readFileSync } from 'node:fs'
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

// 客户端 facets 与产物：facets.client / package.json dsh.client / exports["./client"] / lib/client.js 必须闭环。
const clientEntry = manifest.facets?.client?.entry
if (!clientEntry) errors.push('缺少 facets.client（客户端面板入口）')
else {
  if (!existsSync(path.join(ROOT, clientEntry))) errors.push(`facets.client.entry 不存在: ${clientEntry}`)
  const exported = pkg.exports?.['./client']
  const exportTarget = typeof exported === 'string' ? exported : exported?.default
  if (!exportTarget || path.normalize(exportTarget) !== path.normalize(`./${clientEntry}`)) {
    errors.push(`package.json exports["./client"] 必须指向 ./${clientEntry}`)
  }
}
if (!(manifest.facets?.client?.platforms ?? []).includes('web')) errors.push('facets.client.platforms 必须包含 web')
if (pkg.dsh?.client?.platform !== 'web') errors.push('package.json dsh.client.platform 必须为 web')
const inject = pkg.dsh?.client?.inject ?? []
for (const required of ['@deepseek-ai/dsh-client-locale', '@deepseek-ai/dsh-client-ui-renderer', '@deepseek-ai/dsh-client-ui-sidebar']) {
  if (!inject.includes(required)) errors.push(`dsh.client.inject 缺少 ${required}`)
}
if (clientEntry && existsSync(path.join(ROOT, clientEntry))) {
  const bundle = readFileSync(path.join(ROOT, clientEntry), 'utf8')
  if (!bundle.includes('window.__ModuleLoader__.load')) errors.push('客户端 bundle 缺少 __ModuleLoader__.load 注册')
  if (!bundle.includes("id: 'dsh-plugin-git-dev-kb'")) errors.push('客户端 bundle 的模块 id 必须为 dsh-plugin-git-dev-kb')
  if (!bundle.includes('stylesheets')) errors.push('客户端 bundle 缺少官方 meta().stylesheets 样式声明')
  if (!bundle.includes('sidebar.panellist') || !bundle.includes("'main'")) errors.push('客户端 bundle 缺少 sidebar.panellist / main 插槽注册')
  const comp = manifest.contributes?.['x-components']?.[0] ?? {}
  const slots = comp.slots ?? []
  for (const requiredSlot of ['main', 'sidebar.panellist']) {
    if (!slots.includes(requiredSlot)) errors.push(`x-components.slots 缺少 ${requiredSlot}`)
  }
}
const routes = manifest.contributes?.['x-routes'] ?? []
const routePrefix = routes.find((r) => r.prefix === '/api/git-dev-kb')
if (!routePrefix) errors.push('缺少 x-routes /api/git-dev-kb')
else {
  const paths = new Set((routePrefix.routes ?? []).map((r) => `${r.method} ${r.path}`))
  for (const expected of [
    'GET /api/git-dev-kb/overview',
    'GET /api/git-dev-kb/kb/search',
    'GET /api/git-dev-kb/kb/entry',
    'GET /api/git-dev-kb/github',
  ]) {
    if (!paths.has(expected)) errors.push(`x-routes 缺少 ${expected}`)
  }
}

// 权限门禁：白名单校验。核心只读 + 受限自有数据目录写 + 严格边界的本地只读路由 + 匿名只读出站（GitHub，可关闭）。
// 明确禁止 filesystem-write（写任意路径/仓库）、credential 及未列入白名单的任何 scope；所有权限必须带 reason。
const ALLOWED_SCOPES = new Set(['filesystem-read', 'plugin-data-write', 'network-local', 'network-outbound'])
const seenScopes = new Set()
for (const p of manifest.permissions ?? []) {
  if (!p.name) errors.push('权限缺少 name')
  if (!p.scope) errors.push(`权限 ${p.name ?? '?'} 缺少 scope`)
  if (!p.reason) errors.push(`权限 ${p.name ?? '?'} 缺少 reason`)
  const scope = String(p.scope ?? '')
  const reason = String(p.reason ?? '')
  if (/credential/i.test(scope)) errors.push(`越权权限 scope=${scope}（本插件不读取凭证）`)
  if (!ALLOWED_SCOPES.has(scope)) errors.push(`不在白名单内的权限 scope=${scope}`)
  seenScopes.add(scope)
  if (/write/i.test(scope) && scope !== 'plugin-data-write') errors.push(`越权写权限 scope=${scope}（只允许 plugin-data-write 写用户目录自有数据）`)
  if (scope === 'plugin-data-write' && !/observability/.test(reason)) {
    errors.push(`权限 ${p.name ?? '?'} 的 reason 必须写明受限目录（observability）`)
  }
  if (scope === 'network-local') {
    if (!/\/api\/git-dev-kb/.test(reason)) errors.push(`权限 ${p.name ?? '?'} 的 reason 必须写明本地路由前缀 /api/git-dev-kb`)
    if (!/(loopback|回环)/i.test(reason) || !/(same-origin|同源)/i.test(reason)) errors.push(`权限 ${p.name ?? '?'} 的 reason 必须写明回环与同源校验边界`)
    if (!/GET/.test(reason) || !/(只读|read-only)/i.test(reason)) errors.push(`权限 ${p.name ?? '?'} 的 reason 必须限定为只读 GET`)
  }
  if (scope === 'network-outbound') {
    if (!/api\.github\.com/.test(reason)) errors.push(`权限 ${p.name ?? '?'} 的 reason 必须限定目标 api.github.com`)
    if (!/GET/.test(reason)) errors.push(`权限 ${p.name ?? '?'} 的 reason 必须限定为 GET`)
    if (!/(无凭证|不携带.*凭证|no credential)/i.test(reason)) errors.push(`权限 ${p.name ?? '?'} 的 reason 必须写明不携带凭证`)
    if (!/(ui\.github|可关闭|可经设置关闭|disable)/i.test(reason)) errors.push(`权限 ${p.name ?? '?'} 的 reason 必须写明可关闭（ui.github=false）`)
  }
}
for (const required of ['filesystem-read', 'network-local', 'network-outbound']) {
  if (!seenScopes.has(required)) errors.push(`缺少必要权限 scope=${required}`)
}
const promptSections = manifest.contributes?.['x-prompt-sections'] ?? []
if (!promptSections.some((s) => s.name === 'git-dev-kb:hard-rules')) errors.push('缺少提示段 git-dev-kb:hard-rules')

if (errors.length) {
  console.error('validate-manifest 失败:\n' + errors.map((e) => '  - ' + e).join('\n'))
  process.exit(1)
}
console.log(`validate-manifest: OK（${runtime.length} 工具，${manifest.permissions.length} 权限，客户端 facets 完整，版本 ${pkg.version}）。`)
