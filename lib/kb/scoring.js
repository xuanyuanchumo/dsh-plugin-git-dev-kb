/**
 * 检索评分与结果整形：概念覆盖率门槛、BM25、标题/标签/语义加权、stale 降权、同主题折叠。
 * 纯函数、无 IO；融合公式见需求 FR-RT-01：
 *   score = BM25 + 2×标题命中 + 1.5×标签命中 + 2×语义覆盖 + 3×整句命中 + 8×意图覆盖率（标题/标签/id）
 * @module lib/kb/scoring
 */

import { normalizeText, containsTerm, conceptMatches, tokenize } from './text.js'

const STALE_DAYS = 180
export const MIN_CONCEPT_COVERAGE = 0.6

export function isStale(entry) {
  if (!entry.last_reviewed) return false
  const reviewed = Date.parse(entry.last_reviewed)
  if (Number.isNaN(reviewed)) return false
  return (Date.now() - reviewed) / 86400000 > STALE_DAYS
}

/** 概念覆盖率：查询概念在条目（标题/ID/标签/正文）中的命中比例，用于挡住低相关噪声。 */
export function conceptCoverage(entry, concepts) {
  if (concepts.length === 0) return 1
  const haystack = normalizeText(`${entry.title ?? ''} ${entry.id ?? ''} ${(entry.tags ?? []).join(' ')} ${entry.body ?? ''}`)
  let matched = 0
  for (const concept of concepts) if (conceptMatches(concept, haystack)) matched++
  return matched / concepts.length
}

/** 四概念及以上的查询几乎都带主题词，缺一个核心概念（如“覆盖率”）时不应靠其余词硬凑命中。 */
export function minimumConceptCoverage(concepts) {
  return concepts.length >= 4 ? 0.76 : MIN_CONCEPT_COVERAGE
}

/** BM25 统计（在候选全集上计算 df 与平均长度）。 */
export function buildStats(entries) {
  const df = new Map()
  let total = 0
  const docs = entries.map((entry) => {
    const tokens = tokenize(`${entry.title ?? ''} ${entry.body ?? ''}`)
    total += tokens.length
    for (const t of new Set(tokens)) df.set(t, (df.get(t) ?? 0) + 1)
    return tokens
  })
  return { df, avgdl: docs.length ? total / docs.length : 1, docs, n: entries.length }
}

export function bm25(tokens, terms, stats, k1 = 1.2, b = 0.75) {
  const counts = new Map()
  for (const t of tokens) counts.set(t, (counts.get(t) ?? 0) + 1)
  let score = 0
  for (const term of terms) {
    const tf = counts.get(term) ?? 0
    if (tf === 0) continue
    const df = stats.df.get(term) ?? 0
    const idf = Math.log(1 + (stats.n - df + 0.5) / (df + 0.5))
    const dl = tokens.length || 1
    score += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (dl / stats.avgdl))))
  }
  return score
}

/** 语义分：扩展词在标题/标签/正文中的覆盖度（0–1）。 */
function semanticScore(entry, expanded) {
  const haystack = normalizeText(`${entry.title ?? ''} ${(entry.tags ?? []).join(' ')} ${entry.body ?? ''}`)
  const tags = normalizeText((entry.tags ?? []).join(' '))
  let hit = 0
  let weight = 0
  for (const word of expanded) {
    weight += 1
    if (containsTerm(tags, word)) hit += 1.2
    else if (containsTerm(haystack, word)) hit += 1
  }
  return weight ? hit / weight : 0
}

export function scoreEntry(entry, terms, expanded, wholeQuery, stats, tokens, concepts = []) {
  const title = normalizeText(entry.title)
  const tags = normalizeText((entry.tags ?? []).join(' '))
  const intent = normalizeText(`${entry.title ?? ''} ${(entry.tags ?? []).join(' ')} ${entry.id ?? ''}`)
  const keyword = bm25(tokens, terms, stats)
  // 标题与标签分别加权：标题命中说明主题吻合，标签命中说明检索意图归属；短查询尤其依赖这两个信号。
  let titleHits = 0
  let tagHits = 0
  for (const t of terms) {
    if (containsTerm(title, t)) titleHits += 1
    if (containsTerm(tags, t)) tagHits += 1
  }
  let coreHits = 0
  for (const concept of concepts) if (conceptMatches(concept, intent)) coreHits += 1
  const coreCoverage = concepts.length ? coreHits / concepts.length : 0
  const semantic = semanticScore(entry, expanded)
  const whole = wholeQuery ? (containsTerm(title, wholeQuery) || containsTerm(String(entry.body).toLowerCase(), wholeQuery) ? 1 : 0) : 0
  let score = keyword + titleHits * 2 + tagHits * 1.5 + semantic * 2 + whole * 3 + coreCoverage * 8
  if (isStale(entry)) score *= 0.6
  return score
}

export function toHit(entry, score) {
  return {
    id: entry.id,
    version: entry.version ?? '0.0.0',
    title: entry.title,
    authority: entry.authority ?? 'practice',
    snippet: String(entry.body ?? '').replace(/\s+/g, ' ').trim().slice(0, 500),
    applicability: {
      flow: entry.flow ?? ['any'],
      stage: entry.stage ?? [],
      tool: entry.tool ?? [],
      ci_platform: entry.ci_platform ?? [],
    },
    confidence: Number((1 - Math.exp(-Math.max(score, 0) / 8)).toFixed(2)),
    score: Number(score.toFixed(2)),
    stale: isStale(entry),
    deprecated: Boolean(entry.deprecated_by),
    deprecatedBy: entry.deprecated_by ?? null,
    relPath: entry.relPath,
  }
}

/** 同主题折叠：主题取 frontmatter.topic，缺省用 id 一级目录。 */
export function foldTopics(candidates, enabled) {
  if (!enabled) return candidates.map((x) => ({ ...x, related: [] }))
  const groups = new Map()
  for (const item of candidates) {
    const topic = item.entry.topic ?? String(item.entry.id ?? '').split('/')[0]
    const group = groups.get(topic)
    if (!group) {
      groups.set(topic, { ...item, related: [] })
    } else {
      group.related.push(item.entry.id)
    }
  }
  // 先按 rank（正例/反模式分区）再按分数：折叠不能把分区顺序还原回去。
  return [...groups.values()].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || b.score - a.score)
}
