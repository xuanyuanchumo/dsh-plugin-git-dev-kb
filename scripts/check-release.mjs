#!/usr/bin/env node
/**
 * 发布闭包校验（借鉴 dsh-ops check-release）：
 * manifest↔package↔files↔索引互校、无安装期执行、最小权限（只读 + 受限 plugin-data-write）、版本一致、
 * 发布面（.npmrc / publishConfig / release.yml / publish.yml）合规。
 * 通过则生成 SHA256SUMS（发布权威清单）。零第三方依赖。
 *
 * 用法：
 *   node scripts/check-release.mjs
 *   node scripts/check-release.mjs --tag v0.10.0          # 额外断言 tag 与 package.json 版本一致
 *   node scripts/check-release.mjs --notes release.md     # 把 CHANGELOG 顶部版本段写入发布说明文件
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { tools } from '../lib/tools.js'
import { buildClientBundle } from './build-client.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const arg = (name) => {
  const index = argv.indexOf(name)
  return index === -1 ? null : argv[index + 1] ?? null
}
const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'dsh-plugin.json'), 'utf8'))
const errors = []

if (pkg.version !== manifest.version) errors.push('版本不一致')

// ── CHANGELOG 顶部版本段：版本号 + 受影响规则 ──────────────────
const changelog = readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8')
const topSection = changelog.slice(changelog.search(/^## /m))
const nextVersion = topSection.slice(1).search(/^## /m)
const firstSection = nextVersion === -1 ? topSection : topSection.slice(0, nextVersion + 1)
const topVersion = /^##\s+(\S+)/.exec(firstSection.trimStart())?.[1]
if (topVersion !== pkg.version) errors.push(`CHANGELOG 顶部版本段 (${topVersion ?? '无'}) 与 package.json (${pkg.version}) 不一致`)
if (!/受影响规则/.test(firstSection)) errors.push('CHANGELOG 顶部版本段缺少「受影响规则」（先跑 npm run changelog:rules -- --since <上一版>）')

// ── 发布面：registry / 发布配置 / 工作流 ───────────────────────
const OFFICIAL_REGISTRY = 'https://registry.npmjs.org/'
if (pkg.publishConfig?.access !== 'public') errors.push('package.json publishConfig.access 必须为 public')
if (pkg.publishConfig?.registry !== OFFICIAL_REGISTRY) errors.push(`package.json publishConfig.registry 必须为 ${OFFICIAL_REGISTRY}`)

const npmrcPath = path.join(ROOT, '.npmrc')
if (!existsSync(npmrcPath)) errors.push('缺少 .npmrc（统一官方 registry，令牌只从环境变量注入）')
else {
  const npmrc = readFileSync(npmrcPath, 'utf8')
  if (!/^registry=https:\/\/registry\.npmjs\.org\/?\s*$/m.test(npmrc)) errors.push('.npmrc 的 registry 必须指向 https://registry.npmjs.org/')
  for (const line of npmrc.split(/\r?\n/)) {
    const match = /^\s*(?:\/\/[^:\s]+:)?_authToken\s*=\s*(.+?)\s*$/.exec(line)
    if (match && !/^\$\{[A-Z0-9_]+\}$/.test(match[1])) errors.push('.npmrc 的 _authToken 只能是 ${ENV} 占位，不得写入明文令牌')
  }
}

const WORKFLOW_CHECKS = {
  '.github/workflows/ci.yml': ['branches: [main]', 'npm run verify', 'npm run check:release'],
  '.github/workflows/release.yml': ['tags:', "'v*'", 'contents: write', 'gh release', 'npm pack', '--verify-tag'],
  '.github/workflows/publish.yml': ['tags:', "'v*'", 'id-token: write', 'npm publish', '--provenance', '11.5.1', '--prefer-online', 'seq 1 60'],
}
for (const [rel, needles] of Object.entries(WORKFLOW_CHECKS)) {
  const file = path.join(ROOT, rel)
  if (!existsSync(file)) {
    errors.push(`缺少发布工作流 ${rel}`)
    continue
  }
  const text = readFileSync(file, 'utf8')
  for (const needle of needles) {
    if (!text.includes(needle)) errors.push(`${rel} 缺少发布配置要素：${needle}`)
  }
  if (/write-all/.test(text)) errors.push(`${rel} 不得使用 write-all 权限`)
  for (const keyword of ['timeout-minutes:', 'concurrency:']) {
    if (!text.includes(keyword)) errors.push(`${rel} 缺少 ${keyword.replace(':', '')}`)
  }
  for (const match of text.matchAll(/^\s*-?\s*uses:\s*([^\s#]+)/gm)) {
    if (!/^[^@\s]+@[a-f0-9]{40}$/i.test(match[1])) errors.push(`${rel} 的 action 未固定到 40 位 SHA：${match[1]}`)
  }
}

const releaseTag = arg('--tag')
if (releaseTag !== null && releaseTag !== `v${pkg.version}`) {
  errors.push(`tag ${releaseTag} 与 package.json 版本不匹配（期望 v${pkg.version}）`)
}

if (pkg.scripts?.postinstall || pkg.scripts?.preinstall || pkg.scripts?.install) errors.push('存在安装期执行脚本')

for (const rel of pkg.files ?? []) {
  if (!existsSync(path.join(ROOT, rel))) errors.push(`files 白名单项不存在: ${rel}`)
}
for (const rel of ['package.json', 'dsh-plugin.json', 'cordis.patch.yml', 'README.md', 'LICENSE', 'NOTICE']) {
  if (!existsSync(path.join(ROOT, rel))) errors.push(`缺少发布必需文件: ${rel}`)
}

const indexPath = path.join(ROOT, 'kb', 'meta', 'search-index.json')
const sourcePath = path.join(ROOT, 'kb', 'meta', 'source.json')
const coveragePath = path.join(ROOT, 'kb', 'meta', 'coverage.json')
const graphPath = path.join(ROOT, 'kb', 'meta', 'rule-graph.json')
if (!existsSync(indexPath)) errors.push('缺少 kb/meta/search-index.json（先跑 rebuild-index）')
else if (existsSync(sourcePath)) {
  const idx = JSON.parse(readFileSync(indexPath, 'utf8'))
  const src = JSON.parse(readFileSync(sourcePath, 'utf8'))
  if ((idx.entries ?? []).length !== src.entryCount) errors.push(`索引条目 ${idx.entries.length} ≠ source.entryCount ${src.entryCount}`)
  // 覆盖报告不能与索引脱节：两个产物同源，数量不同说明有一边是旧的。
  if (!existsSync(coveragePath)) errors.push('缺少 kb/meta/coverage.json（先跑 npm run kb:coverage）')
  else {
    const cov = JSON.parse(readFileSync(coveragePath, 'utf8'))
    if (cov.entryCount !== src.entryCount) errors.push(`覆盖报告条目 ${cov.entryCount} ≠ source.entryCount ${src.entryCount}`)
    if ((cov.shortLayers ?? []).length) errors.push(`覆盖报告存在短层：${cov.shortLayers.join(', ')}`)
  }
  // 规则-设施报告也不能与索引 / 总表脱节。
  if (!existsSync(graphPath)) errors.push('缺少 kb/meta/rule-graph.json（先跑 npm run kb:rules）')
  else {
    const graph = JSON.parse(readFileSync(graphPath, 'utf8'))
    const regCount = [...readFileSync(path.join(ROOT, 'rules', 'registry.yaml'), 'utf8').matchAll(/^\s*-\s*id:\s*([A-Z]+-\d+)\s*$/gm)].length
    if (graph.ruleCount !== regCount) errors.push(`规则图规则数 ${graph.ruleCount} ≠ registry ${regCount}`)
    if (graph.entryCount !== src.entryCount) errors.push(`规则图条目数 ${graph.entryCount} ≠ source.entryCount ${src.entryCount}`)
    if ((graph.issues ?? []).length) errors.push(`规则图存在一致性问题：${graph.issues.map((i) => i.code).join(', ')}`)
  }
}

const declared = (manifest.contributes?.['x-tool-namespaces'] ?? []).flatMap((n) => (n.tools ?? []).map((t) => n.publicPrefix + t))
if (JSON.stringify([...declared].sort()) !== JSON.stringify(tools.map((t) => t.name).sort())) errors.push('清单工具集与运行时不一致')

// ── 客户端面板发布闭包：facets.client / exports["./client"] / lib/client.js 与源码构建一致 ──
const clientEntry = manifest.facets?.client?.entry
const clientExport = pkg.exports?.['./client']
const clientExportTarget = typeof clientExport === 'string' ? clientExport : clientExport?.default
if (!clientEntry || !existsSync(path.join(ROOT, clientEntry))) errors.push('缺少 facets.client.entry 或其产物 lib/client.js')
if (!clientExportTarget || !clientEntry || path.normalize(clientExportTarget) !== path.normalize(`./${clientEntry}`)) {
  errors.push('package.json exports["./client"] 与 facets.client.entry 不一致')
}
if (clientEntry && existsSync(path.join(ROOT, clientEntry))) {
  try {
    const { bundle } = buildClientBundle()
    const current = readFileSync(path.join(ROOT, clientEntry), 'utf8')
    if (current !== bundle) errors.push(`${clientEntry} 与 client/src 源码不一致（先运行 node scripts/build-client.mjs）`)
  } catch (err) {
    errors.push(`客户端 bundle 校验失败：${err?.message ?? err}`)
  }
}

if (errors.length) {
  console.error('check-release 失败:\n' + errors.map((e) => '  - ' + e).join('\n'))
  process.exit(1)
}

// 生成 SHA256SUMS（顶层权威产物）
const sums = []
for (const rel of ['package.json', 'dsh-plugin.json', 'cordis.patch.yml', 'lib/client.js', 'README.md', 'LICENSE', 'NOTICE', 'kb/INDEX.md', 'kb/COVERAGE.md', 'kb/RULE-GRAPH.md', 'kb/meta/search-index.json', 'kb/meta/coverage.json', 'kb/meta/rule-graph.json', 'kb/meta/rules.json', 'kb/meta/source.json', 'rules/registry.yaml']) {
  const p = path.join(ROOT, rel)
  if (existsSync(p)) sums.push(`${createHash('sha256').update(readFileSync(p)).digest('hex')}  ${rel}`)
}
writeFileSync(path.join(ROOT, 'SHA256SUMS'), sums.join('\n') + '\n')

const notesPath = arg('--notes')
if (notesPath) {
  const target = path.resolve(ROOT, notesPath)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, `${firstSection.trimEnd()}\n`)
  console.log(`check-release: 发布说明已写入 ${notesPath}（CHANGELOG 顶部 ${pkg.version} 段）。`)
}

const tagNote = releaseTag ? `，tag ${releaseTag} 与版本一致` : ''
console.log(`check-release: 发布闭包 OK，SHA256SUMS 已生成（${sums.length} 项${tagNote}）。`)
