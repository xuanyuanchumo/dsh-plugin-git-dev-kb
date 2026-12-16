#!/usr/bin/env node
/**
 * 重建知识库索引与规则编译产物（构建期）。
 * 产出 kb/meta/search-index.json、kb/meta/rules.json，并更新 source.json。
 * 零第三方依赖。运行时只读这些产物；缺失时内存重建（见 lib/kb-search）。
 */
import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseFrontmatter, parseYaml } from '../lib/yaml-mini.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const KB = path.join(ROOT, 'kb')

function collect() {
  const byId = new Map()
  for (const layer of ['builtin', 'team']) {
    const base = path.join(KB, layer)
    if (!existsSync(base)) continue
    const walk = (dir) => {
      for (const name of readdirSync(dir).sort()) {
        const full = path.join(dir, name)
        if (statSync(full).isDirectory()) { walk(full); continue }
        if (!name.endsWith('.md')) continue
        const { data, body } = parseFrontmatter(readFileSync(full, 'utf8'))
        if (!data.id) continue
        const entry = {
          ...data,
          flow: data.flow ?? ['any'],
          stage: data.stage ?? [],
          tool: data.tool ?? [],
          ci_platform: data.ci_platform ?? [],
          tags: data.tags ?? [],
          layer,
          relPath: path.relative(KB, full).replaceAll('\\', '/'),
          body,
          sha256: createHash('sha256').update(readFileSync(full)).digest('hex'),
        }
        // FR-KB-08：同 id 团队层覆盖内置层；索引只保留生效版本，避免检索出现重复条目。
        if (!byId.has(entry.id) || layer === 'team') byId.set(entry.id, entry)
      }
    }
    walk(base)
  }
  return [...byId.values()].sort((a, b) => String(a.id).localeCompare(String(b.id)))
}

function compileRules() {
  const read = (name) => {
    const p = path.join(ROOT, 'rules', name)
    return existsSync(p) ? parseYaml(readFileSync(p, 'utf8')) : {}
  }
  return {
    commit: read('commit.yaml'),
    branch: read('branch.yaml'),
    pr: read('pr.yaml'),
    secret: read('secret.yaml'),
  }
}

const entries = collect()
const sourcePath = path.join(KB, 'meta', 'source.json')
const source = existsSync(sourcePath) ? JSON.parse(readFileSync(sourcePath, 'utf8')) : {}

// 可复现构建：默认沿用已有 builtAt（或用 SOURCE_DATE_EPOCH），只有 --touch 才刷新。
// 否则每次 prepack 都会改动 source.json，破坏 SHA256SUMS 的稳定性。
const epoch = process.env.SOURCE_DATE_EPOCH ? new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000) : null
const builtAt = (process.argv.includes('--touch') ? new Date() : (epoch ?? (source.builtAt ? new Date(source.builtAt) : new Date()))).toISOString()

writeFileSync(path.join(KB, 'meta', 'search-index.json'), JSON.stringify({ builtAt, entries }, null, 2) + '\n')
writeFileSync(path.join(KB, 'meta', 'rules.json'), JSON.stringify(compileRules(), null, 2) + '\n')

const AUTHORITY_LABEL = { official: '官方规范', practice: '工程实践', mixed: '官方+实践' }

/** 生成人类可读的条目索引：页面 ↔ 依据 ↔ 优先级 ↔ 文件，便于评审与查漏。 */
function renderIndex(list) {
  const rows = [...list]
    .sort((a, b) => String(a.id).localeCompare(String(b.id)))
    .map((e) => `| \`${e.id}\` | ${e.title} | ${AUTHORITY_LABEL[e.authority] ?? '工程实践'} | ${e.priority} | ${e.version} | \`${e.relPath}\` |`)
  const builtin = list.filter((e) => e.layer === 'builtin').length
  return [
    '# 知识条目索引',
    '',
    '> 由 `scripts/rebuild-index.mjs` 自动生成，请勿手工编辑；改条目请编辑 `kb/builtin/**` 后重跑 `npm run verify`。',
    `> 共 ${list.length} 条（builtin ${builtin} / team ${list.length - builtin}），按 id 排序；依据列区分官方规范（official）、工程实践（practice）与两者结合（mixed）。`,
    '',
    '| id | 标题 | 依据 | 优先级 | 版本 | 路径 |',
    '| --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n')
}
writeFileSync(path.join(KB, 'INDEX.md'), renderIndex(entries))

source.builtAt = builtAt
source.entryCount = entries.length
source.layers = {
  builtin: entries.filter((e) => e.layer === 'builtin').length,
  team: entries.filter((e) => e.layer === 'team').length,
}
writeFileSync(sourcePath, JSON.stringify(source, null, 2) + '\n')

console.log(`rebuild-index: ${entries.length} entries (builtin ${source.layers.builtin} / team ${source.layers.team}), rules compiled, builtAt=${builtAt}.`)
