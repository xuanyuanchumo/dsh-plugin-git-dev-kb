/**
 * 本地知识库检索：索引加载 + 多词加权打分。零网络、零向量依赖、只读。
 *
 * 索引双轨：优先加载构建期生成的 kb/meta/search-index.json；缺失或损坏时
 * 在内存重建（扫描 kb/builtin 与 kb/team 的 *.md frontmatter），不写回包目录。
 *
 * @module lib/kb-search
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { parseFrontmatter } from './yaml-mini.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const KB_ROOT = path.resolve(HERE, '..', 'kb')
const INDEX_PATH = path.join(KB_ROOT, 'meta', 'search-index.json')
const STALE_DAYS = 180

/** 递归收集 kb 下的 Markdown 条目。 */
function collectEntries(kbRoot) {
  const entries = []
  const layers = ['builtin', 'team']
  for (const layer of layers) {
    const base = path.join(kbRoot, layer)
    if (!existsSync(base)) continue
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name)
        const st = statSync(full)
        if (st.isDirectory()) walk(full)
        else if (name.endsWith('.md')) {
          const { data, body } = parseFrontmatter(readFileSync(full, 'utf8'))
          if (!data.id) continue
          entries.push({
            ...data,
            flow: data.flow ?? ['any'],
            stage: data.stage ?? [],
            tool: data.tool ?? [],
            ci_platform: data.ci_platform ?? [],
            tags: data.tags ?? [],
            layer,
            relPath: path.relative(kbRoot, full).replaceAll('\\', '/'),
            body,
          })
        }
      }
    }
    walk(base)
  }
  return entries
}

/** 加载索引；损坏时内存重建并标记 degraded。 */
export function loadIndex(kbRoot = KB_ROOT) {
  const indexPath = path.join(kbRoot, 'meta', 'search-index.json')
  try {
    const raw = JSON.parse(readFileSync(indexPath, 'utf8'))
    if (Array.isArray(raw.entries) && raw.entries.length > 0) {
      return { entries: raw.entries, degraded: false }
    }
  } catch {
    // 索引缺失或损坏：降级到内存重建（不写盘）。
  }
  return { entries: collectEntries(kbRoot), degraded: true }
}

/** 查询分词：拉丁按词，CJK 生成二元组，兼顾无空格中文。 */
function tokenize(query) {
  const terms = new Set()
  const q = String(query).toLowerCase().trim()
  if (!q) return []
  for (const m of q.matchAll(/[a-z0-9_]+/g)) terms.add(m[0])
  const cjk = q.replace(/[^\u4e00-\u9fff]/g, '')
  if (cjk.length === 1) terms.add(cjk)
  for (let i = 0; i + 2 <= cjk.length; i++) terms.add(cjk.slice(i, i + 2))
  if (q.length >= 2) terms.add(q)
  return [...terms]
}

function isStale(entry) {
  if (!entry.last_reviewed) return false
  const reviewed = Date.parse(entry.last_reviewed)
  if (Number.isNaN(reviewed)) return false
  return (Date.now() - reviewed) / 86400000 > STALE_DAYS
}

function matchFilters(entry, filters) {
  for (const key of ['flow', 'stage', 'tool', 'ci_platform']) {
    const want = filters?.[key]
    if (!want) continue
    const have = entry[key] ?? []
    if (have.includes('any')) continue
    if (!have.includes(want)) return false
  }
  return true
}

function scoreEntry(entry, terms, wholeQuery) {
  const title = String(entry.title ?? '').toLowerCase()
  const id = String(entry.id ?? '').toLowerCase()
  const tags = (entry.tags ?? []).join(' ').toLowerCase()
  const body = String(entry.body ?? '').toLowerCase()
  let score = 0
  for (const t of terms) {
    if (title.includes(t)) score += 3
    if (id.includes(t) || tags.includes(t)) score += 2
    if (body.includes(t)) score += 1
  }
  if (wholeQuery && (title.includes(wholeQuery) || body.includes(wholeQuery))) score += 4
  if (isStale(entry)) score *= 0.6
  return score
}

/**
 * 检索知识库。
 * @param {string} query
 * @param {{ flow?: string, stage?: string, tool?: string, ci_platform?: string }} [filters]
 * @param {{ topK?: number, includeDeprecated?: boolean, kbRoot?: string }} [opts]
 */
export function search(query, filters = {}, opts = {}) {
  const topK = opts.topK ?? 5
  const { entries, degraded } = loadIndex(opts.kbRoot ?? KB_ROOT)
  const terms = tokenize(query)
  const wholeQuery = String(query).toLowerCase().trim()
  const candidates = entries
    .filter((e) => opts.includeDeprecated || !e.deprecated_by)
    .filter((e) => matchFilters(e, filters))
    .map((e) => ({ entry: e, score: scoreEntry(e, terms, wholeQuery) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)

  const hits = candidates.slice(0, topK).map(({ entry, score }) => ({
    id: entry.id,
    version: entry.version ?? '0.0.0',
    title: entry.title,
    snippet: String(entry.body ?? '').replace(/\s+/g, ' ').trim().slice(0, 500),
    score: Number(score.toFixed(2)),
    stale: isStale(entry),
    deprecated: Boolean(entry.deprecated_by),
    relPath: entry.relPath,
  }))

  const result = { hits, degraded, note: null }
  if (hits.length === 0) {
    result.note = '未命中团队专有规范，以下为通用建议'
    result.hits = entries
      .filter((e) => !e.deprecated_by)
      .slice(0, 3)
      .map((e) => ({ id: e.id, version: e.version ?? '0.0.0', title: e.title, snippet: String(e.body ?? '').slice(0, 200), score: 0, stale: isStale(e), deprecated: false, relPath: e.relPath }))
  }
  return result
}
