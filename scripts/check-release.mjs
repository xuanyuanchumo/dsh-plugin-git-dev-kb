#!/usr/bin/env node
/**
 * 发布闭包校验（借鉴 dsh-ops check-release）：
 * manifest↔package↔files↔索引互校、无安装期执行、最小权限（只读 + 受限 plugin-data-write）、版本一致。
 * 通过则生成 SHA256SUMS（发布权威清单）。零第三方依赖。
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { tools } from '../lib/tools.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'dsh-plugin.json'), 'utf8'))
const errors = []

if (pkg.version !== manifest.version) errors.push('版本不一致')
const changelog = readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8')
const topSection = changelog.slice(changelog.search(/^## /m))
const nextVersion = topSection.slice(1).search(/^## /m)
const firstSection = nextVersion === -1 ? topSection : topSection.slice(0, nextVersion + 1)
if (!/受影响规则/.test(firstSection)) errors.push('CHANGELOG 顶部版本段缺少「受影响规则」（先跑 npm run changelog:rules -- --since <上一版>）')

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

if (errors.length) {
  console.error('check-release 失败:\n' + errors.map((e) => '  - ' + e).join('\n'))
  process.exit(1)
}

// 生成 SHA256SUMS（顶层权威产物）
const sums = []
for (const rel of ['package.json', 'dsh-plugin.json', 'cordis.patch.yml', 'README.md', 'LICENSE', 'NOTICE', 'kb/INDEX.md', 'kb/COVERAGE.md', 'kb/RULE-GRAPH.md', 'kb/meta/search-index.json', 'kb/meta/coverage.json', 'kb/meta/rule-graph.json', 'kb/meta/rules.json', 'kb/meta/source.json', 'rules/registry.yaml']) {
  const p = path.join(ROOT, rel)
  if (existsSync(p)) sums.push(`${createHash('sha256').update(readFileSync(p)).digest('hex')}  ${rel}`)
}
writeFileSync(path.join(ROOT, 'SHA256SUMS'), sums.join('\n') + '\n')
console.log(`check-release: 发布闭包 OK，SHA256SUMS 已生成（${sums.length} 项）。`)
