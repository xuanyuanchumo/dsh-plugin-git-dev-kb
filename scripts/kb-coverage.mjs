#!/usr/bin/env node
/**
 * 知识库覆盖报告（FR-KB-08）：把 builtin / team 两层的覆盖关系显式化。
 *
 * 产出两个文件（都在包内，随发布一起走）：
 *   - kb/meta/coverage.json  机器可读：层级计数、同 id 覆盖表、team 独有条目、六层达标情况
 *   - kb/COVERAGE.md         人可读：覆盖表 + 缺层提示，评审时直接看
 *
 * 用法：
 *   node scripts/kb-coverage.mjs            # 生成/刷新
 *   node scripts/kb-coverage.mjs --check    # 只校验已提交产物是否与知识库一致（供 verify）
 *   node scripts/kb-coverage.mjs --json     # 打印 JSON（不写盘）
 *
 * 退出码：0 一致/已写入；1 不一致（--check）或参数错误。
 * 零第三方依赖。
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseFrontmatter } from '../lib/yaml-mini.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const KB = path.join(ROOT, 'kb')
export const COVERAGE_JSON = path.join(KB, 'meta', 'coverage.json')
export const COVERAGE_MD = path.join(KB, 'COVERAGE.md')

/**
 * 六层定义（需求 FR-KB-01）：主题目录 → 层。目录归属写死在这里，
 * 这样「层是否达标」不靠人肉数标题，改知识库就会被门禁发现。
 * L6 是团队自建层：只统计、不作 ≥3 断言（团队可以不建约定）。
 */
export const LAYERS = [
  { id: 'L1', name: '分支与流程模型', dirs: ['flows', 'branch'] },
  { id: 'L2', name: '提交规范', dirs: ['commits'] },
  { id: 'L3', name: 'PR 与评审规范', dirs: ['pr', 'review'] },
  { id: 'L4', name: 'CI/CD 与工程设施', dirs: ['ci', 'security', 'release', 'hygiene', 'engineering'] },
  { id: 'L5', name: '反模式与故障案例', dirs: ['anti-patterns'] },
  { id: 'L6', name: '团队特有约定', dirs: ['team'], teamOnly: true },
]
const ASSERTED_LAYERS = LAYERS.filter((l) => !l.teamOnly)
export const MIN_PER_LAYER = 3

/** 递归收集条目元信息（id / layer / 主题目录 / relPath / version）。 */
export function collectEntries(kbRoot = KB) {
  const entries = []
  for (const layer of ['builtin', 'team']) {
    const base = path.join(kbRoot, layer)
    if (!existsSync(base)) continue
    const walk = (dir) => {
      for (const name of readdirSync(dir).sort()) {
        const full = path.join(dir, name)
        if (statSync(full).isDirectory()) { walk(full); continue }
        if (!name.endsWith('.md')) continue
        const { data } = parseFrontmatter(readFileSync(full, 'utf8'))
        if (!data.id) continue
        const relPath = path.relative(kbRoot, full).replaceAll('\\', '/')
        entries.push({ id: data.id, layer, topic: relPath.split('/')[1] ?? '', relPath, version: data.version ?? '0.0.0' })
      }
    }
    walk(base)
  }
  return entries
}

/** 计算覆盖报告（纯函数，便于测试）。 */
export function buildCoverage(entries, builtAt = null) {
  const builtin = entries.filter((e) => e.layer === 'builtin')
  const team = entries.filter((e) => e.layer === 'team')
  const builtinById = new Map(builtin.map((e) => [e.id, e]))
  const overrides = team
    .filter((e) => builtinById.has(e.id))
    .map((e) => ({ id: e.id, builtin: builtinById.get(e.id).relPath, team: e.relPath }))
    .sort((a, b) => a.id.localeCompare(b.id))
  const overriddenIds = new Set(overrides.map((o) => o.id))
  const teamOnly = team.filter((e) => !overriddenIds.has(e.id)).map((e) => e.id).sort()

  const layers = LAYERS.map((layer) => {
    const own = layer.teamOnly
      ? entries.filter((e) => e.layer === 'team')
      : entries.filter((e) => layer.dirs.includes(e.topic))
    const count = own.length
    return {
      id: layer.id,
      name: layer.name,
      teamOnly: Boolean(layer.teamOnly),
      count,
      ok: layer.teamOnly ? true : count >= MIN_PER_LAYER,
      entries: own.map((e) => e.id).sort(),
    }
  })

  return {
    builtAt,
    kbVersion: null,
    entryCount: entries.length,
    layers: { builtin: builtin.length, team: team.length },
    effective: entries.length - overrides.length,
    overrides,
    teamOnly,
    contentLayers: layers,
    shortLayers: layers.filter((l) => !l.ok).map((l) => l.id),
  }
}

/** 生成人可读报告。 */
export function renderCoverageMd(coverage) {
  const layerRows = coverage.contentLayers.map((l) => `| ${l.id} | ${l.name} | ${l.count} | ${l.teamOnly ? '团队自建（不断言）' : l.ok ? '✅' : `❌ 少于 ${MIN_PER_LAYER}`} |`)
  const overrideRows = coverage.overrides.length
    ? coverage.overrides.map((o) => `| \`${o.id}\` | \`${o.builtin}\` | \`${o.team}\` |`)
    : ['| — | — | — |']
  return [
    '# 知识库覆盖报告',
    '',
    '> 由 `scripts/kb-coverage.mjs` 自动生成，请勿手工编辑；改知识库后运行 `npm run kb:coverage`。',
    `> 共 ${coverage.entryCount} 条：builtin ${coverage.layers.builtin} / team ${coverage.layers.team}；去重后生效 ${coverage.effective} 条。`,
    '',
    '## 六层达标（需求 FR-KB-01）',
    '',
    '| 层 | 内容 | 条目数 | 结论 |',
    '| --- | --- | --- | --- |',
    ...layerRows,
    '',
    '## builtin ← team 覆盖关系（同 id 时团队层优先）',
    '',
    '| id | 内置条目 | 团队条目 |',
    '| --- | --- | --- |',
    ...overrideRows,
    '',
    '## 团队独有条目',
    '',
    coverage.teamOnly.length ? coverage.teamOnly.map((id) => `- \`${id}\``).join('\n') : '（无；`kb/team/` 为空时表示团队尚未自建约定）',
    '',
    '## 判定口径',
    '',
    '- 同 id：`kb/team/**` 覆盖 `kb/builtin/**`，检索按团队层优先；覆盖事实必须出现在上表，避免「静默替换」。',
    '- 层计数：按主题目录归属统计（见脚本内 `LAYERS`），L1–L5 每层至少 3 条；L6 只统计不断言。',
    '- 本报告与 `kb/meta/search-index.json` 同源（同一套 frontmatter 解析），不会出现「索引有、报告没有」。',
    '',
  ].join('\n')
}

/** 读入口，只在直接运行时执行。 */
function readEntries() {
  return collectEntries(KB)
}

function main(argv) {
  const args = argv.slice(2)
  if (args.includes('-h') || args.includes('--help')) {
    console.log('用法：node scripts/kb-coverage.mjs [--check] [--json]')
    return 0
  }
  const sourcePath = path.join(KB, 'meta', 'source.json')
  const source = existsSync(sourcePath) ? JSON.parse(readFileSync(sourcePath, 'utf8')) : {}
  const coverage = buildCoverage(readEntries(), source.builtAt ?? null)
  coverage.kbVersion = source.kbVersion ?? null
  const json = JSON.stringify(coverage, null, 2) + '\n'
  const md = renderCoverageMd(coverage)

  if (args.includes('--json')) {
    process.stdout.write(json)
    return 0
  }
  if (args.includes('--check')) {
    const problems = []
    if (!existsSync(COVERAGE_JSON)) problems.push(`缺少 ${path.relative(ROOT, COVERAGE_JSON)}`)
    else if (readFileSync(COVERAGE_JSON, 'utf8') !== json) problems.push(`${path.relative(ROOT, COVERAGE_JSON)} 与知识库不一致`)
    if (!existsSync(COVERAGE_MD)) problems.push(`缺少 ${path.relative(ROOT, COVERAGE_MD)}`)
    else if (readFileSync(COVERAGE_MD, 'utf8') !== md) problems.push(`${path.relative(ROOT, COVERAGE_MD)} 与知识库不一致`)
    for (const layer of coverage.contentLayers.filter((l) => !l.ok)) {
      problems.push(`${layer.id}（${layer.name}）仅 ${layer.count} 条，少于 ${MIN_PER_LAYER}`)
    }
    if (problems.length) {
      console.error(`kb-coverage: ${problems.length} 个问题\n- ${problems.join('\n- ')}\n修复：npm run kb:coverage`)
      return 1
    }
    console.log(`kb-coverage: 一致（${coverage.entryCount} 条，覆盖 ${coverage.overrides.length} 条，短层 ${coverage.shortLayers.length}）`)
    return 0
  }

  writeFileSync(COVERAGE_JSON, json)
  writeFileSync(COVERAGE_MD, md)
  console.log(`kb-coverage: 写入 ${path.relative(ROOT, COVERAGE_JSON)} 与 ${path.relative(ROOT, COVERAGE_MD)}（${coverage.entryCount} 条，覆盖 ${coverage.overrides.length} 条）`)
  if (coverage.shortLayers.length) console.warn(`kb-coverage: 短层 ${coverage.shortLayers.join(', ')}（L1–L5 每层应 ≥${MIN_PER_LAYER} 条）`)
  return 0
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) process.exit(main(process.argv))
