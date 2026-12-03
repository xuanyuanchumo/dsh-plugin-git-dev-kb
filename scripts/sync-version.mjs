#!/usr/bin/env node
/**
 * 版本统一工具（单一来源：package.json）。
 *
 *   node scripts/sync-version.mjs --check         校验所有版本口径一致（默认）
 *   node scripts/sync-version.mjs --set 0.3.0     统一写入指定版本
 *   node scripts/sync-version.mjs --bump patch    按 semver 递增后统一写入
 *
 * 同步对象：dsh-plugin.json、kb/meta/source.json（version，不动 kbVersion）、
 * docs/doc-manifest.json（pluginVersion + 每篇 version）、文档 frontmatter、docs/README.md 版本矩阵。
 * 零第三方依赖，保持 LF 与末尾单换行。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PKG = 'package.json'
const MANIFEST = 'dsh-plugin.json'
const SOURCE = 'kb/meta/source.json'
const DOC_MANIFEST = 'docs/doc-manifest.json'
const DOCS_README = 'docs/README.md'

const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n')
const readJson = (rel) => JSON.parse(read(rel))
const write = (rel, text) => writeFileSync(path.join(ROOT, rel), text.endsWith('\n') ? text : text + '\n')
const writeJson = (rel, value) => write(rel, JSON.stringify(value, null, 2))

const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/

/** 读取当前所有版本口径，返回 { pkg, manifest, source, docManifest, docs, readme, docsReadme }。 */
export function readVersions(root = ROOT) {
  const p = (rel) => path.join(root, rel)
  const pkg = JSON.parse(readFileSync(p(PKG), 'utf8'))
  const manifest = JSON.parse(readFileSync(p(MANIFEST), 'utf8'))
  const source = JSON.parse(readFileSync(p(SOURCE), 'utf8'))
  const docManifest = JSON.parse(readFileSync(p(DOC_MANIFEST), 'utf8'))
  const docs = docManifest.docs.map((entry) => {
    const text = readFileSync(p(path.join('docs', entry.path)), 'utf8').replace(/\r\n/g, '\n')
    const m = text.match(/^---\n([\s\S]*?)\n---\n/)
    const fmVersion = m ? (m[1].match(/^version:\s*(.+)$/m) ?? [])[1] : undefined
    return { id: entry.id, path: entry.path, manifest: entry.version, frontmatter: fmVersion?.trim() }
  })
  const readmeText = readFileSync(p(DOCS_README), 'utf8').replace(/\r\n/g, '\n')
  const readmeFm = readmeText.match(/^---\n([\s\S]*?)\n---\n/)
  const readmeVersion = readmeFm ? (readmeFm[1].match(/^version:\s*(.+)$/m) ?? [])[1] : undefined
  return { pkg, manifest, source, docManifest, docs, readmeVersion: readmeVersion?.trim() }
}

/** 校验一致性；返回错误列表，空数组表示通过。 */
export function checkVersions(root = ROOT) {
  const v = readVersions(root)
  const expect = v.pkg.version
  const errors = []
  if (!SEMVER.test(expect)) errors.push(`package.json 版本不合法：${expect}`)
  if (v.manifest.version !== expect) errors.push(`dsh-plugin.json ${v.manifest.version} ≠ ${expect}`)
  if (v.source.version !== expect) errors.push(`kb/meta/source.json version ${v.source.version} ≠ ${expect}`)
  if (v.docManifest.pluginVersion !== expect) errors.push(`doc-manifest.pluginVersion ${v.docManifest.pluginVersion} ≠ ${expect}`)
  if (v.readmeVersion !== expect) errors.push(`docs/README.md frontmatter ${v.readmeVersion} ≠ ${expect}`)
  for (const d of v.docs) {
    if (d.manifest !== expect) errors.push(`${d.path}: 清单 ${d.manifest} ≠ ${expect}`)
    if (d.frontmatter !== expect) errors.push(`${d.path}: frontmatter ${d.frontmatter} ≠ ${expect}`)
  }
  return { errors, expected: expect }
}

/** 写入新版本，返回被修改的文件列表。 */
export function applyVersion(next, root = ROOT) {
  if (!SEMVER.test(next)) throw new Error(`版本号不合法：${next}`)
  const before = checkVersions(root).expected
  const changed = []

  const pkg = JSON.parse(readFileSync(path.join(root, PKG), 'utf8'))
  pkg.version = next
  writeJson(PKG, pkg)
  changed.push(PKG)

  const manifest = JSON.parse(readFileSync(path.join(root, MANIFEST), 'utf8'))
  manifest.version = next
  writeJson(MANIFEST, manifest)
  changed.push(MANIFEST)

  const source = JSON.parse(readFileSync(path.join(root, SOURCE), 'utf8'))
  source.version = next
  writeJson(SOURCE, source)
  changed.push(SOURCE)

  const docManifest = JSON.parse(readFileSync(path.join(root, DOC_MANIFEST), 'utf8'))
  docManifest.pluginVersion = next
  docManifest.updated = new Date().toISOString().slice(0, 10)
  for (const entry of docManifest.docs) entry.version = next
  writeJson(DOC_MANIFEST, docManifest)
  changed.push(DOC_MANIFEST)

  const bumpFm = (rel) => {
    const abs = path.join(root, rel)
    const text = readFileSync(abs, 'utf8').replace(/\r\n/g, '\n')
    const m = text.match(/^---\n([\s\S]*?)\n---\n/)
    if (!m) return
    const fm = m[1].replace(/^version:.*$/m, `version: ${next}`)
    if (fm === m[1]) return
    writeFileSync(abs, text.replace(m[0], `---\n${fm}\n---\n`))
    changed.push(rel)
  }
  for (const entry of docManifest.docs) bumpFm(path.join('docs', entry.path))
  bumpFm(DOCS_README)

  // docs/README.md 的版本矩阵：把旧版本标量替换为新版本
  const readmeAbs = path.join(root, DOCS_README)
  const readme = readFileSync(readmeAbs, 'utf8').replace(/\r\n/g, '\n')
  const escaped = before.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const updated = readme.replace(new RegExp(`(^|[|\\s\`])${escaped}(?=[|\\s\`]|$)`, 'gm'), `$1${next}`)
  if (updated !== readme) writeFileSync(readmeAbs, updated)

  return changed
}

/** semver 递增。 */
export function bumpVersion(current, kind) {
  const [core] = current.split('-')
  const [major, minor, patch] = core.split('.').map(Number)
  if (kind === 'major') return `${major + 1}.0.0`
  if (kind === 'minor') return `${major}.${minor + 1}.0`
  if (kind === 'patch') return `${major}.${minor}.${patch + 1}`
  throw new Error(`未知递增类型：${kind}`)
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) {
  const args = process.argv.slice(2)
  const setIdx = args.indexOf('--set')
  const bumpIdx = args.indexOf('--bump')
  try {
    if (setIdx >= 0) {
      const next = args[setIdx + 1]
      const changed = applyVersion(next)
      console.log(`sync-version: 已统一为 ${next}（${changed.length} 个文件）`)
    } else if (bumpIdx >= 0) {
      const kind = args[bumpIdx + 1]
      const current = readVersions().pkg.version
      const next = bumpVersion(current, kind)
      const changed = applyVersion(next)
      console.log(`sync-version: ${current} → ${next}（${changed.length} 个文件）`)
    } else {
      const { errors, expected } = checkVersions()
      if (errors.length) {
        console.error('sync-version 失败：\n' + errors.map((e) => '  - ' + e).join('\n') + `\n提示：node scripts/sync-version.mjs --set ${expected}`)
        process.exit(1)
      }
      console.log(`sync-version: 全部版本一致（${expected}）。`)
    }
  } catch (err) {
    console.error(`sync-version 错误：${err.message}`)
    process.exit(1)
  }
}
