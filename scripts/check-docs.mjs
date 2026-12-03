#!/usr/bin/env node
/**
 * 文档治理检查（对齐 NearSlot-docs 的确定性检查）：
 * frontmatter 必填、版本三处一致、文档链完整、站内链接可达、source_of_truth 存在、无未登记文档。
 * 任一失败即非零退出，已纳入 `npm run verify`。零第三方依赖。
 */
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseFrontmatter } from '../lib/yaml-mini.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DOCS = path.join(ROOT, 'docs')
const MANIFEST_REL = 'docs/doc-manifest.json'
const README_REL = 'docs/README.md'
const STATUSES = ['draft', 'current', 'legacy']
const REQUIRED = ['title', 'doc_id', 'status', 'version', 'updated', 'owner', 'source_of_truth']

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (name.endsWith('.md')) out.push(full)
  }
  return out
}

/** 校验 docs 目录；返回 { errors, warnings, count }，便于单测直接调用。 */
export function validateDocs(root = ROOT) {
  const errors = []
  const warnings = []
  const docsDir = path.join(root, 'docs')
  const manifestPath = path.join(root, MANIFEST_REL)
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))

  if (!existsSync(manifestPath)) return { errors: ['缺少 docs/doc-manifest.json'], warnings, count: 0 }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))

  if (manifest.pluginVersion !== pkg.version) {
    errors.push(`清单 pluginVersion ${manifest.pluginVersion} ≠ package.version ${pkg.version}`)
  }
  const entries = Array.isArray(manifest.docs) ? manifest.docs : []
  if (entries.length === 0) errors.push('doc-manifest.json 未登记任何文档')
  const byId = new Map()

  for (const entry of entries) {
    const tag = entry.id ?? entry.path
    if (!entry.id || !entry.path) { errors.push(`${tag}: id/path 必填`); continue }
    if (byId.has(entry.id)) errors.push(`${tag}: 重复 doc_id`)
    byId.set(entry.id, entry)

    const abs = path.join(docsDir, entry.path)
    if (!existsSync(abs)) { errors.push(`${entry.path}: 文件不存在`); continue }

    const { data } = parseFrontmatter(readFileSync(abs, 'utf8'))
    for (const field of REQUIRED) {
      const value = data[field]
      if (value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0 && field !== 'source_of_truth')) {
        errors.push(`${entry.path}: frontmatter 缺少 ${field}`)
      }
    }
    if (data.doc_id !== entry.id) errors.push(`${entry.path}: doc_id ${data.doc_id} ≠ 清单 ${entry.id}`)
    if (data.title !== entry.title) errors.push(`${entry.path}: title "${data.title}" ≠ 清单 "${entry.title}"`)
    if (!STATUSES.includes(data.status)) errors.push(`${entry.path}: status "${data.status}" 不在 ${STATUSES.join('/')}`)
    if (data.status !== entry.status) errors.push(`${entry.path}: status ${data.status} ≠ 清单 ${entry.status}`)
    if (data.status === 'legacy' && !data.superseded_by) errors.push(`${entry.path}: legacy 文档必须写 superseded_by`)

    if (data.version !== manifest.pluginVersion) errors.push(`${entry.path}: version ${data.version} ≠ 插件 ${manifest.pluginVersion}`)
    if (entry.version !== manifest.pluginVersion) errors.push(`${entry.path}: 清单 version ${entry.version} ≠ 插件 ${manifest.pluginVersion}`)
    if (data.updated !== manifest.updated) warnings.push(`${entry.path}: updated ${data.updated} ≠ 清单 ${manifest.updated}`)

    const declared = Array.isArray(entry.derivedFrom) ? entry.derivedFrom : []
    const inFm = Array.isArray(data.derived_from) ? data.derived_from : []
    if (JSON.stringify([...declared].sort()) !== JSON.stringify([...inFm].sort())) {
      errors.push(`${entry.path}: derived_from ${inFm.join(',')} ≠ 清单 ${declared.join(',')}`)
    }
    for (const dep of declared) if (!byId.has(dep)) errors.push(`${entry.path}: derivedFrom 指向未登记文档 ${dep}`)

    for (const src of data.source_of_truth ?? []) {
      if (!existsSync(path.join(root, src))) errors.push(`${entry.path}: source_of_truth 不存在 ${src}`)
    }
  }

  // 文档链无环
  const state = new Map()
  const dfs = (id, stack) => {
    if (state.get(id) === 'done') return
    if (state.get(id) === 'visiting') { errors.push(`文档链成环：${[...stack, id].join(' -> ')}`); return }
    state.set(id, 'visiting')
    for (const dep of byId.get(id)?.derivedFrom ?? []) if (byId.has(dep)) dfs(dep, [...stack, id])
    state.set(id, 'done')
  }
  for (const id of byId.keys()) dfs(id, [])

  // 未登记文档
  const registered = new Set(entries.map((e) => path.normalize(e.path)))
  const readmeAbs = path.join(root, README_REL)
  const allMd = walk(docsDir)
  for (const abs of allMd) {
    const rel = path.relative(docsDir, abs)
    if (abs === readmeAbs) continue
    if (!registered.has(path.normalize(rel))) errors.push(`${rel.replaceAll('\\', '/')}: 未在 doc-manifest.json 登记`)
  }

  // 文档中心可达性
  const readmeText = existsSync(readmeAbs) ? readFileSync(readmeAbs, 'utf8') : ''
  if (!readmeText) errors.push('缺少 docs/README.md')
  else {
    if (!readmeText.includes(manifest.pluginVersion)) errors.push('docs/README.md 未声明当前插件版本')
    for (const entry of entries) if (!readmeText.includes(entry.path)) errors.push(`docs/README.md 导航缺少 ${entry.path}`)
  }

  // 站内链接可达
  for (const abs of [...allMd, readmeAbs]) {
    if (!existsSync(abs)) continue
    const relFromDocs = path.relative(docsDir, abs)
    const text = readFileSync(abs, 'utf8').replace(/```[\s\S]*?```/g, '')
    for (const m of text.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
      const target = m[1]
      if (/^(https?:|mailto:|#|data:)/i.test(target)) continue
      const clean = decodeURIComponent(target.split('#')[0])
      if (!clean) continue
      const resolved = path.resolve(path.dirname(abs), clean)
      if (!existsSync(resolved)) errors.push(`${relFromDocs.replaceAll('\\', '/')}: 链接不可达 ${target}`)
    }
  }

  return { errors, warnings, count: entries.length }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) {
  const { errors, warnings, count } = validateDocs()
  for (const w of warnings) console.warn(`check-docs 提示: ${w}`)
  if (errors.length) {
    console.error('check-docs 失败:\n' + errors.map((e) => '  - ' + e).join('\n'))
    process.exit(1)
  }
  console.log(`check-docs: ${count} 篇文档 OK（版本与 package.json 一致）。`)
}
