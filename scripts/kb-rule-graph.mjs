#!/usr/bin/env node
/**
 * 规则-设施一致性巡检（FR-GV-02）。
 *
 * 把「规则编号」当成图上的节点，校验四条边都真实存在：
 *   规则总表（rules/registry.yaml） ↔ 检查器实现（lib/check/*、lib/audit/repo.js）
 *                                     ↔ 知识条目（kb/** frontmatter.rule_refs）
 *                                     ↔ 检查器回链（violation.doc_ref → 条目 id）
 * 外加模板设施：lib/tools.js 声明的 `gitkb_template` 种类必须在 templates/ 真实存在。
 *
 * 产出：
 *   - kb/meta/rule-graph.json  机器可读：分组计数、未文档化清单、设施表、问题列表
 *   - kb/RULE-GRAPH.md         人可读：分组表 + 允许清单 + 结论
 *
 * 用法：
 *   node scripts/kb-rule-graph.mjs            # 生成/刷新
 *   node scripts/kb-rule-graph.mjs --check    # 校验产物与源码一致，且问题数为 0（供 verify）
 *   node scripts/kb-rule-graph.mjs --json     # 打印 JSON（不写盘）
 *
 * 退出码：0 一致；1 有问题或产物过期。零第三方依赖。
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseFrontmatter } from '../lib/yaml-mini.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const KB = path.join(ROOT, 'kb')
export const GRAPH_JSON = path.join(KB, 'meta', 'rule-graph.json')
export const GRAPH_MD = path.join(KB, 'RULE-GRAPH.md')

const CHECKERS = ['commit', 'branch', 'pr', 'workflow', 'secret', 'gitattributes', 'codeowners', 'package', 'npmrc']
const IMPL_FILES = [...CHECKERS.map((n) => `lib/check/${n}.js`), 'lib/audit/repo.js']

/**
 * 允许「已实现但无知识条目」的规则（必须写清原因；清单本身也要与总表对得上）。
 * 口径：这些编号是**判定基础设施**而非可学习规范——空输入守卫只表达「没内容可判」，
 * 审计码只表达「设施缺失」，修复动作由工具输出直接给出，不需要独立条目。
 */
export const UNDOCUMENTED_ALLOW = {
  'CC-000': '空输入守卫：message 为空时直接返回错误，无可学习规范',
  'PR-000': '空输入守卫：PR 内容为空时直接返回错误',
  'WF-000': '空输入守卫 / YAML 无法解析，结论即错误本身',
  'EOL-000': '空输入守卫：.gitattributes 为空时直接给修复动作',
  'CO-000': '空输入守卫：CODEOWNERS 为空时直接给修复动作',
  'AUD-001': '审计设施存在性：缺 .gitattributes，修复动作随输出给出',
  'AUD-004': '审计设施存在性：缺 CODEOWNERS，修复动作随输出给出',
  'AUD-005': '审计设施存在性：缺 LICENSE，修复动作随输出给出',
  'AUD-006': '审计设施存在性：缺 CHANGELOG，修复动作随输出给出',
  'AUD-009': '审计设施存在性：缺 README，修复动作随输出给出',
  'AUD-010': '审计设施存在性：未发现 CI workflow，修复动作随输出给出',
}

const RULE_RE = /^\s*-\s*id:\s*([A-Z]+-\d+)\s*$/gm
const SEVERITY_RE = /severity:\s*(error|warn|info)/

/**
 * 解析规则总表。按 `group:` 顶层块切分，保留组名与严重度。
 * @param {string} text
 * @returns {{ group: string, id: string, severity: string, summary: string }[]}
 */
export function parseRegistry(text) {
  const out = []
  let group = 'other'
  let current = null
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const head = /^([a-zA-Z][\w-]*):\s*$/.exec(line)
    if (head) {
      group = head[1]
      current = null
      continue
    }
    const id = /^\s*-\s*id:\s*([A-Z]+-\d+)\s*$/.exec(line)
    if (id) {
      current = { group, id: id[1], severity: 'warn', summary: '' }
      out.push(current)
      continue
    }
    if (!current) continue
    const sev = /^\s*severity:\s*(error|warn|info)\s*$/.exec(line)
    if (sev) {
      current.severity = sev[1]
      continue
    }
    const summary = /^\s*summary:\s*(.+?)\s*$/.exec(line)
    if (summary) current.summary = summary[1]
  }
  return out
}

/**
 * 从检查器源码提取：实际会输出的 rule_id，以及回链的 doc_ref（条目 id）。
 * 静态扫描而非运行检查器：规则集合必须能从代码直接读出，才配当门禁。
 * @param {{ file: string, text: string }[]} files
 */
export function scanImplementations(files) {
  const ids = new Set()
  const docRefs = new Map()
  for (const { file, text } of files) {
    for (const m of text.matchAll(/'([A-Z]{2,6}-\d{3})'/g)) ids.add(m[1])
    for (const m of text.matchAll(/'([a-z][a-z0-9-]*\/[a-z0-9-]+)'/g)) {
      const ref = m[1]
      if (!docRefs.has(ref)) docRefs.set(ref, new Set())
      docRefs.get(ref).add(file)
    }
  }
  return { ids, docRefs }
}

/**
 * 收集知识条目的 rule_refs（内置 + 团队层）。
 * @param {string} kbRoot
 * @returns {{ id: string, refs: string[], relPath: string }[]}
 */
export function collectEntryRefs(kbRoot = KB) {
  const out = []
  for (const layer of ['builtin', 'team']) {
    const base = path.join(kbRoot, layer)
    if (!existsSync(base)) continue
    const walk = (dir) => {
      for (const name of readdirSync(dir).sort()) {
        const full = path.join(dir, name)
        if (statSync(full).isDirectory()) {
          walk(full)
          continue
        }
        if (!name.endsWith('.md')) continue
        const { data } = parseFrontmatter(readFileSync(full, 'utf8'))
        if (!data.id) continue
        out.push({ id: data.id, refs: data.rule_refs ?? [], relPath: path.relative(kbRoot, full).replaceAll('\\', '/') })
      }
    }
    walk(base)
  }
  return out
}

/**
 * 解析 lib/tools.js 里的模板映射，并检查文件是否真实存在。
 * @param {string} toolsText
 * @param {string} templatesDir
 */
export function scanTemplates(toolsText, templatesDir) {
  const block = /const TEMPLATE_FILES = \{([\s\S]*?)\n\}/.exec(String(toolsText ?? ''))
  if (!block) return []
  const out = []
  for (const m of block[1].matchAll(/['"]?([\w-]+)['"]?:\s*'([^']+)'/g)) {
    out.push({ kind: m[1], file: m[2], exists: existsSync(path.join(templatesDir, m[2])) })
  }
  return out.sort((a, b) => a.kind.localeCompare(b.kind))
}

/**
 * 构建一致性图（纯函数，便于单测）。
 * @param {{
 *   registry: { group: string, id: string, severity: string, summary: string }[],
 *   implIds: Iterable<string>,
 *   docRefs: Map<string, Set<string>>,
 *   entries: { id: string, refs: string[], relPath: string }[],
 *   allowlist?: Record<string, string>,
 *   templates?: { kind: string, file: string, exists: boolean }[],
 * }} input
 */
export function buildGraph(input) {
  const allowlist = input.allowlist ?? UNDOCUMENTED_ALLOW
  const registry = input.registry ?? []
  const impl = new Set(input.implIds ?? [])
  const docRefs = input.docRefs ?? new Map()
  const entries = input.entries ?? []
  const templates = input.templates ?? []

  const regIds = new Set(registry.map((r) => r.id))
  const entryIds = new Set(entries.map((e) => e.id))
  const refToEntries = new Map()
  for (const e of entries) {
    for (const ref of e.refs) {
      if (!refToEntries.has(ref)) refToEntries.set(ref, [])
      refToEntries.get(ref).push(e.id)
    }
  }

  const issues = []
  const add = (code, level, message) => issues.push({ code, level, message })

  // 1) 代码输出的规则必须在总表登记（否则用户看到无法追溯的编号）。
  for (const id of [...impl].sort()) {
    if (!regIds.has(id)) add('RG-001', 'error', `检查器输出 ${id}，但 rules/registry.yaml 未登记`)
  }
  // 2) 总表登记的规则必须有实现（否则文档承诺的检查并不存在）。
  for (const id of registry.map((r) => r.id).sort()) {
    if (!impl.has(id)) add('RG-002', 'error', `${id} 已登记但无检查器实现（规则承诺未落地）`)
  }
  // 3) 检查器回链的条目必须真实存在（否则违规里的「详见」是死链）。
  for (const [ref, files] of [...docRefs].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (!entryIds.has(ref)) add('RG-003', 'error', `检查器回链 ${ref} 不存在（引用方：${[...files].sort().join(', ')}）`)
  }
  // 4) 已实现的规则应有知识条目，或在允许清单里写明原因。
  const undocumented = []
  for (const id of [...impl].sort()) {
    if (refToEntries.has(id)) continue
    if (allowlist[id]) continue
    undocumented.push(id)
    add('RG-004', 'error', `${id} 已实现但无任何条目在 rule_refs 引用（补引用或加入允许清单）`)
  }
  // 5) 允许清单不能成为垃圾场：条目必须仍是已登记规则，且确实没有条目引用。
  const allowlisted = []
  for (const id of Object.keys(allowlist).sort()) {
    if (!regIds.has(id)) {
      add('RG-005', 'error', `允许清单中的 ${id} 不在规则总表（清理过期条目）`)
      continue
    }
    if (refToEntries.has(id)) {
      add('RG-008', 'error', `允许清单中的 ${id} 已被条目引用（${refToEntries.get(id).join(', ')}），应从清单移除`)
      continue
    }
    allowlisted.push({ id, reason: allowlist[id] })
  }
  // 6) 团队层引用的规则必须存在（内置层由 lint-kb 兜底，这里统一覆盖两层）。
  for (const e of entries) {
    for (const ref of e.refs) {
      if (!regIds.has(ref)) add('RG-006', 'error', `${e.relPath} 的 rule_ref ${ref} 不在规则总表`)
    }
  }
  // 7) 模板设施必须真实存在。
  for (const t of templates) {
    if (!t.exists) add('RG-007', 'error', `gitkb_template 声明 ${t.kind} → templates/${t.file}，文件不存在`)
  }

  const byGroup = {}
  for (const r of registry) {
    const g = (byGroup[r.group] ??= { total: 0, implemented: 0, documented: 0, allowlisted: 0 })
    g.total += 1
    if (impl.has(r.id)) g.implemented += 1
    if (refToEntries.has(r.id)) g.documented += 1
    if (allowlist[r.id] && !refToEntries.has(r.id)) g.allowlisted += 1
  }

  return {
    ruleCount: registry.length,
    implCount: impl.size,
    entryCount: entries.length,
    byGroup: Object.fromEntries(Object.entries(byGroup).sort((a, b) => a[0].localeCompare(b[0]))),
    undocumented,
    allowlisted,
    docRefs: [...docRefs.keys()].sort(),
    templates,
    issues,
  }
}

/** 生成人可读报告。 */
export function renderRuleGraphMd(graph) {
  const groupRows = Object.entries(graph.byGroup).map(
    ([name, g]) => `| ${name} | ${g.total} | ${g.implemented} | ${g.documented} | ${g.allowlisted} |`,
  )
  const allowRows = graph.allowlisted.length
    ? graph.allowlisted.map((a) => `| \`${a.id}\` | ${a.reason} |`)
    : ['| — | — |']
  const templateRows = graph.templates.length
    ? graph.templates.map((t) => `| ${t.kind} | \`templates/${t.file}\` | ${t.exists ? '✅' : '❌ 缺失'} |`)
    : ['| — | — | — |']
  const conclusion = graph.issues.length
    ? ['❌ 存在一致性问题：', '', ...graph.issues.map((i) => `- ${i.code}（${i.level}）：${i.message}`)]
    : ['✅ 规则总表、检查器、知识条目、模板设施四者一致。']

  return [
    '# 规则-设施一致性报告',
    '',
    '> 由 `scripts/kb-rule-graph.mjs` 自动生成，请勿手工编辑；改规则或检查器后运行 `npm run kb:rules`。',
    `> 规则 ${graph.ruleCount} 条，检查器覆盖 ${graph.implCount} 条，知识条目 ${graph.entryCount} 条，问题 ${graph.issues.length} 个。`,
    '',
    '## 分组一致性（需求 FR-GV-02）',
    '',
    '| 组 | 规则数 | 有实现 | 有条目引用 | 允许未文档化 |',
    '| --- | --- | --- | --- | --- |',
    ...groupRows,
    '',
    '## 允许「已实现但无条目」的规则',
    '',
    '| 规则 | 原因 |',
    '| --- | --- |',
    ...allowRows,
    '',
    '## 模板设施（`gitkb_template`）',
    '',
    '| kind | 文件 | 状态 |',
    '| --- | --- | --- |',
    ...templateRows,
    '',
    '## 一致性结论',
    '',
    ...conclusion,
    '',
    '## 判定口径',
    '',
    '- `RG-001`：检查器输出的编号必须在 `rules/registry.yaml` 登记；未登记的编号无法被条目引用，也无法在文档里追溯。',
    '- `RG-002`：登记的规则必须能在检查器源码里找到输出点；「文档写了但代码没做」视为断裂。',
    '- `RG-003`：违规项的 `doc_ref` 必须是真实条目 id，避免输出「详见 xxx」却指向不存在的文档。',
    '- `RG-004` / `RG-005`：已实现的规则要有条目引用；例外只允许出现在允许清单，且清单项必须仍是登记规则。',
    '- `RG-007`：`gitkb_template` 声明的每个 kind 都必须在 `templates/` 下有对应文件。',
    '',
  ].join('\n')
}

/** 从磁盘读取全部输入并构建图。 */
export function buildFromDisk(root = ROOT) {
  const registry = parseRegistry(readFileSync(path.join(root, 'rules', 'registry.yaml'), 'utf8'))
  const implFiles = IMPL_FILES.map((file) => ({ file, text: readFileSync(path.join(root, file), 'utf8') }))
  const { ids, docRefs } = scanImplementations(implFiles)
  const entries = collectEntryRefs(path.join(root, 'kb'))
  const templates = scanTemplates(readFileSync(path.join(root, 'lib', 'tools.js'), 'utf8'), path.join(root, 'templates'))
  return buildGraph({ registry, implIds: ids, docRefs, entries, templates })
}

function main(argv) {
  const args = argv.slice(2)
  if (args.includes('-h') || args.includes('--help')) {
    console.log('用法：node scripts/kb-rule-graph.mjs [--check] [--json]')
    return 0
  }
  const sourcePath = path.join(KB, 'meta', 'source.json')
  const source = existsSync(sourcePath) ? JSON.parse(readFileSync(sourcePath, 'utf8')) : {}
  const graph = buildFromDisk(ROOT)
  const payload = { builtAt: source.builtAt ?? null, kbVersion: source.kbVersion ?? null, ...graph }
  const json = JSON.stringify(payload, null, 2) + '\n'
  const md = renderRuleGraphMd(payload)

  if (args.includes('--json')) {
    process.stdout.write(json)
    return 0
  }
  if (args.includes('--check')) {
    const problems = []
    if (!existsSync(GRAPH_JSON)) problems.push(`缺少 ${path.relative(ROOT, GRAPH_JSON)}`)
    else if (readFileSync(GRAPH_JSON, 'utf8') !== json) problems.push(`${path.relative(ROOT, GRAPH_JSON)} 与源码不一致`)
    if (!existsSync(GRAPH_MD)) problems.push(`缺少 ${path.relative(ROOT, GRAPH_MD)}`)
    else if (readFileSync(GRAPH_MD, 'utf8') !== md) problems.push(`${path.relative(ROOT, GRAPH_MD)} 与源码不一致`)
    for (const issue of graph.issues) problems.push(`${issue.code}：${issue.message}`)
    if (problems.length) {
      console.error(`kb-rule-graph: ${problems.length} 个问题\n- ${problems.join('\n- ')}\n修复：npm run kb:rules`)
      return 1
    }
    console.log(`kb-rule-graph: 一致（规则 ${graph.ruleCount} 条，实现 ${graph.implCount} 条，模板 ${graph.templates.length} 个，问题 0）`)
    return 0
  }

  writeFileSync(GRAPH_JSON, json)
  writeFileSync(GRAPH_MD, md)
  console.log(`kb-rule-graph: 写入 ${path.relative(ROOT, GRAPH_JSON)} 与 ${path.relative(ROOT, GRAPH_MD)}（规则 ${graph.ruleCount} 条，问题 ${graph.issues.length} 个）`)
  return graph.issues.length ? 1 : 0
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) process.exit(main(process.argv))
