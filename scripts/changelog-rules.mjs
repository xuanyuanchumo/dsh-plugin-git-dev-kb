#!/usr/bin/env node
/**
 * 变更日志的「受影响规则」生成器（需求 FR-GV-06）。
 *
 * 从 git 差异里回收规则编号，产出可粘进 CHANGELOG 的 Markdown：
 *   - 检查器里规则编号的新增 / 删除（lib/check/*.js、lib/audit/repo.js）
 *   - 规则总表登记与严重度 / 摘要变化（rules/registry.yaml）
 *   - 规则参数变化（rules/*.yaml，需人工确认影响面）
 *   - 知识条目变动及其引用的规则（kb/builtin/**）
 *
 * 只读 git 与工作区，不联网、不写文件。发布流程：
 *   node scripts/changelog-rules.mjs --since <上一版 commit/tag> [--check]
 * `--check` 断言当前 CHANGELOG 顶部版本段包含全部受影响 rule_id。
 */

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseFrontmatter } from '../lib/yaml-mini.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CHECK_FILES = {
  'lib/check/commit.js': 'commit',
  'lib/check/branch.js': 'branch',
  'lib/check/pr.js': 'pr',
  'lib/check/workflow.js': 'workflow',
  'lib/check/secret.js': 'secret',
  'lib/check/gitattributes.js': 'gitattributes',
  'lib/check/codeowners.js': 'codeowners',
  'lib/audit/repo.js': 'audit',
}
const ID_RE = /['"]([A-Z]+-\d{3})['"]/g
const RULE_ID_RE = /^[A-Z]+-\d{3}$/

function git(args, root = ROOT) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

/** 解析规则总表：id → { id, group, severity, summary }（保持声明顺序）。 */
export function parseRegistry(text) {
  const map = new Map()
  let group = ''
  let current = null
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, '').trimEnd()
    const head = /^([a-zA-Z][\w-]*):\s*$/.exec(line)
    if (head) {
      group = head[1]
      current = null
      continue
    }
    const id = /^\s*-\s*id:\s*([A-Z]+-\d{3})\s*$/.exec(line)
    if (id) {
      current = { id: id[1], group, severity: '', summary: '' }
      map.set(id[1], current)
      continue
    }
    if (!current) continue
    const severity = /^\s*severity:\s*(\w+)\s*$/.exec(line)
    if (severity) current.severity = severity[1]
    const summary = /^\s*summary:\s*(.+)$/.exec(line)
    if (summary) current.summary = summary[1].trim()
  }
  return map
}

/** 从统一 diff 文本里收集规则编号的增删（忽略文件头 ---/+++）。 */
export function ruleIdsInDiff(diff) {
  const added = new Set()
  const removed = new Set()
  for (const line of String(diff ?? '').split(/\r?\n/)) {
    if (line.startsWith('+++') || line.startsWith('---')) continue
    if (!line.startsWith('+') && !line.startsWith('-')) continue
    ID_RE.lastIndex = 0
    let match
    while ((match = ID_RE.exec(line))) {
      if (line.startsWith('+')) added.add(match[1])
      else removed.add(match[1])
    }
  }
  return { added, removed }
}

/** 收集文件中出现的全部规则编号（用于「同编号实现变更」的保守标注）。 */
export function idsInFile(text) {
  const ids = new Set()
  ID_RE.lastIndex = 0
  let match
  while ((match = ID_RE.exec(String(text ?? '')))) ids.add(match[1])
  return ids
}

/** 从 registry diff 里收集 `- id: XX-000` 的增删。 */
export function registryIdsInDiff(diff) {
  const added = new Set()
  const removed = new Set()
  for (const line of String(diff ?? '').split(/\r?\n/)) {
    const match = /^([+-])\s*-\s*id:\s*([A-Z]+-\d{3})\s*$/.exec(line)
    if (!match) continue
    if (match[1] === '+') added.add(match[2])
    else removed.add(match[2])
  }
  return { added, removed }
}

/** 把多处证据合并成规则变更列表。 */
export function buildRuleChanges({ idDiff, registryDiff, oldRegistry, newRegistry, touched = [] }) {
  const changes = new Map()
  const touch = (id) => {
    if (!changes.has(id)) changes.set(id, { id, change: null, reasons: new Set() })
    return changes.get(id)
  }
  const { added, removed } = idDiff
  for (const id of new Set([...added, ...removed])) {
    const item = touch(id)
    item.reasons.add('实现变更')
    item.change = added.has(id) && removed.has(id) ? '修改' : added.has(id) ? '新增' : '删除'
  }
  const reg = registryIdsInDiff(registryDiff)
  for (const id of new Set([...reg.added, ...reg.removed])) {
    const item = touch(id)
    item.reasons.add('总表登记变更')
    if (!item.change) item.change = reg.added.has(id) && reg.removed.has(id) ? '修改' : reg.added.has(id) ? '新增' : '删除'
  }
  for (const [id, next] of newRegistry) {
    const prev = oldRegistry.get(id)
    if (!prev) {
      const item = touch(id)
      item.reasons.add('新登记')
      item.change ??= '新增'
      continue
    }
    if (prev.severity !== next.severity) {
      const item = touch(id)
      item.reasons.add(`严重度 ${prev.severity || '?'}→${next.severity || '?'}`)
      item.change = item.change === '新增' ? '新增' : '修改'
    }
    if (prev.summary !== next.summary) {
      const item = touch(id)
      item.reasons.add('摘要变更')
      item.change ??= '修改'
    }
  }
  for (const id of touched) {
    const item = touch(id)
    item.reasons.add('实现变更（同编号）')
    item.change ??= '修改'
  }
  const out = []
  for (const [id, item] of changes) {
    const meta = newRegistry.get(id) ?? oldRegistry.get(id) ?? {}
    out.push({
      id,
      change: item.change ?? '修改',
      severity: meta.severity ?? '—',
      summary: meta.summary ?? '（已删除，见上一版总表）',
      reasons: [...item.reasons],
    })
  }
  return out.sort((a, b) => a.id.localeCompare(b.id))
}

/** 生成迁移提示：按变更类型分组，避免 42 条规则刷屏。 */
export function migrationHints(changes) {
  const groups = { 新增: [], 修改: [], 删除: [] }
  for (const item of changes) groups[item.change]?.push(item.id)
  const hints = []
  if (groups.新增.length) hints.push(`新增（${groups.新增.length}）：${groups.新增.join('、')} —— 默认参与校验；如需豁免，写入 .dsh/git-dev-kb.yml 的 check.disabled。`)
  if (groups.修改.length) hints.push(`修改（${groups.修改.length}）：${groups.修改.join('、')} —— 按新判定复核历史提交/分支/PR，CI 可能新增失败项。`)
  if (groups.删除.length) hints.push(`删除（${groups.删除.length}）：${groups.删除.join('、')} —— 从 check.disabled / check.severity 与条目 rule_refs 中移除这些编号，避免死配置。`)
  if (!hints.length) hints.push('无规则编号变化；如仅调整阈值，请在迁移提示中说明旧值与新值。')
  return hints
}

/** 渲染 Markdown 片段。 */
export function renderReport(report) {
  const { version, range, changes, entries, notes } = report
  const lines = [`### 受影响规则（${version}）`, '', `> 差异范围 \`${range}\`；新增 ${changes.filter((c) => c.change === '新增').length} / 修改 ${changes.filter((c) => c.change === '修改').length} / 删除 ${changes.filter((c) => c.change === '删除').length}。`, '']
  if (changes.length) {
    lines.push('| 规则 | 严重度 | 变更 | 说明 |', '| --- | --- | --- | --- |')
    for (const item of changes) {
      const summary = String(item.summary).replace(/\|/g, '\\|').slice(0, 80)
      lines.push(`| ${item.id} | ${item.severity} | ${item.change} | ${summary}（${item.reasons.join('、')}） |`)
    }
    lines.push('')
  } else {
    lines.push('（未检测到规则编号变化）', '')
  }
  lines.push('### 迁移提示', '')
  for (const hint of migrationHints(changes)) lines.push(`- ${hint}`)
  if (entries.length) {
    lines.push('', '### 受影响条目', '')
    for (const entry of entries) lines.push(`- \`${entry.id}\`${entry.refs.length ? `（引用 ${entry.refs.join('、')}）` : ''}`)
  }
  if (notes.length) {
    lines.push('', '### 需人工确认', '')
    for (const note of notes) lines.push(`- ${note}`)
  }
  return `${lines.join('\n')}\n`
}

/** 提取 CHANGELOG 顶部版本段正文（第一个 `## ` 到下一个 `## `）。 */
export function topChangelogSection(markdown) {
  const text = String(markdown ?? '')
  const start = text.search(/^## /m)
  if (start === -1) return ''
  const rest = text.slice(start)
  const next = rest.slice(1).search(/^## /m)
  return next === -1 ? rest : rest.slice(0, next + 1)
}

/** 校验顶部段是否覆盖全部受影响规则。 */
export function missingRuleIds(section, changes) {
  return changes.map((c) => c.id).filter((id) => !new RegExp(`\\b${id}\\b`).test(section))
}

function collect(root, since, head = 'HEAD') {
  const worktree = head === null
  const range = worktree ? `${since}..工作区` : `${since}..${head}`
  const base = worktree ? [since] : [`${since}..${head}`]
  const nameStatus = git(['diff', '--name-status', '--no-renames', ...base, '--'], root)
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [status, ...rest] = line.split('\t')
      return { status: status[0], file: rest.join('\t') }
    })
  const idDiff = { added: new Set(), removed: new Set() }
  const touched = new Set()
  for (const { file } of nameStatus) {
    if (!CHECK_FILES[file]) continue
    const diff = git(['diff', '--unified=0', ...base, '--', file], root)
    const found = ruleIdsInDiff(diff)
    for (const id of found.added) idDiff.added.add(id)
    for (const id of found.removed) idDiff.removed.add(id)
    try {
      for (const id of idsInFile(readFileSync(path.join(root, file), 'utf8'))) touched.add(id)
    } catch {
      // 文件被删除：编号只来自 diff
    }
  }
  const registryDiff = git(['diff', '--unified=0', ...base, '--', 'rules/registry.yaml'], root)
  let oldRegistry = new Map()
  try {
    oldRegistry = parseRegistry(git(['show', `${since}:rules/registry.yaml`], root))
  } catch {
    // 起点尚无总表（首个版本）：按空表处理，全部登记项视为新增
  }
  const newRegistry = parseRegistry(readFileSync(path.join(root, 'rules/registry.yaml'), 'utf8'))
  const changes = buildRuleChanges({ idDiff, registryDiff, oldRegistry, newRegistry, touched })

  const entries = []
  const notes = []
  for (const { status, file } of nameStatus) {
    if (/^rules\/.+\.ya?ml$/.test(file) && file !== 'rules/registry.yaml') notes.push(`规则参数变更：\`${file}\`（阈值/白名单变化不产生 rule_id，请在迁移提示里写旧值与新值）`)
    if (!file.startsWith('kb/builtin/') || !file.endsWith('.md')) continue
    let text = ''
    try {
      text = status === 'D' ? git(['show', `${since}:${file}`], root) : readFileSync(path.join(root, file), 'utf8')
    } catch {
      continue
    }
    const { data } = parseFrontmatter(text)
    const id = typeof data.id === 'string' && data.id ? data.id : file.replace(/^kb\/builtin\//, '').replace(/\.md$/, '')
    const refs = Array.isArray(data.rule_refs) ? data.rule_refs.filter((r) => RULE_ID_RE.test(r)) : []
    entries.push({ id, refs, status })
  }
  return { range, changes, entries, notes }
}

function main() {
  const argv = process.argv.slice(2)
  const arg = (name, fallback = null) => {
    const index = argv.indexOf(name)
    return index === -1 ? fallback : argv[index + 1]
  }
  const root = arg('--root', ROOT)
  let since = arg('--since')
  if (!since) {
    try {
      since = git(['describe', '--tags', '--abbrev=0'], root).trim()
    } catch {
      since = 'HEAD~1'
    }
  }
  const head = argv.includes('--worktree') ? null : arg('--head', 'HEAD')
  const version = arg('--version', JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version)
  const report = { version, ...collect(root, since, head) }
  if (argv.includes('--json')) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
    return
  }
  const markdown = renderReport(report)
  if (argv.includes('--check')) {
    const changelog = readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8')
    const missing = missingRuleIds(topChangelogSection(changelog), report.changes)
    if (missing.length) {
      console.error(`CHANGELOG 顶部版本段缺少受影响规则：${missing.join('、')}`)
      process.exitCode = 1
      return
    }
    console.log(`CHANGELOG 已覆盖 ${report.changes.length} 条受影响规则（${report.range}）`)
    return
  }
  process.stdout.write(markdown)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
