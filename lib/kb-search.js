/**
 * 本地知识库检索门面：加载索引 + 三路融合（枚举过滤 / 离线语义召回 / BM25 + 概念相关性门槛）。
 * 零网络、零向量依赖、只读；具体领域逻辑按职责拆分在 lib/kb/：
 *   - filters.js：过滤白名单、校验与条目匹配
 *   - text.js：分词、归一化、查询概念与语义扩展
 *   - scoring.js：概念覆盖门槛、BM25、加权评分、hit 整形与同主题折叠
 *   - store.js：索引加载/缓存与条目全文读取（唯一 IO 模块）
 * 本门面保留既有公共导出，外部调用方无需感知内部拆分。
 * @module lib/kb-search
 */

import { matchFilters, validateFilters, FILTER_VALUES, FILTER_KEYS } from './kb/filters.js'
import { tokenize, queryConcepts, expandSemantic, containsTerm } from './kb/text.js'
import {
  buildStats, conceptCoverage, minimumConceptCoverage, scoreEntry, toHit, foldTopics,
} from './kb/scoring.js'
import {
  KB_ROOT, MAX_ENTRY_BYTES, collectEntries, clearIndexCache, loadIndex, readEntry,
} from './kb/store.js'

export {
  KB_ROOT, MAX_ENTRY_BYTES, collectEntries, clearIndexCache, loadIndex, readEntry,
  FILTER_VALUES, FILTER_KEYS, validateFilters, containsTerm,
}

/**
 * 检索知识库。
 * @param {string} query
 * @param {{ flow?: string, stage?: string, tool?: string, ci_platform?: string, authority?: string }} [filters]
 * @param {{ topK?: number, includeDeprecated?: boolean, kbRoot?: string, foldTopics?: boolean }} [opts]
 */
export function search(query, filters = {}, opts = {}) {
  // 深防御：工具层会校验，但直接调用（命令/测试/下游复用）也必须被限制在 1–20。
  const requested = Math.floor(Number(opts.topK ?? 5))
  const topK = Number.isFinite(requested) ? Math.min(20, Math.max(1, requested)) : 5
  const checked = validateFilters(filters)
  if (!checked.ok) {
    return { hits: [], degraded: false, note: `过滤条件无效：${checked.message}（${checked.fallback}）` }
  }
  const { entries, degraded } = loadIndex(opts.kbRoot ?? KB_ROOT)
  const terms = tokenize(query)
  const expanded = expandSemantic(terms)
  const concepts = queryConcepts(query)
  const wholeQuery = String(query).toLowerCase().trim()
  const pool = entries.filter((e) => opts.includeDeprecated || !e.deprecated_by)
  const stats = buildStats(pool)
  const candidates = []
  pool.forEach((entry, i) => {
    if (!matchFilters(entry, checked.filters)) return
    // 相关性门槛：概念覆盖率不足的条目直接视为未命中，不让常见二元组（“存在/问题/数据”）制造假命中。
    if (concepts.length > 0 && conceptCoverage(entry, concepts) < minimumConceptCoverage(concepts)) return
    const score = scoreEntry(entry, terms, expanded, wholeQuery, stats, stats.docs[i] ?? [], concepts)
    if (score > 0) candidates.push({ entry, score })
  })
  candidates.sort((a, b) => b.score - a.score)
  // 反模式是「对照材料」：用户问做法时，正例条目必须排在反模式之前（与分数无关的稳定分区，
  // 避免「标题恰好含两个关键词的反模式」压过真正的规范条目）。查询本身找反模式时不分区。
  // rank 会带进 foldTopics：同主题折叠后仍按 rank 优先，否则折叠会按分数把顺序还原回去。
  const wantsAntiPattern = /anti[- ]?pattern|反模式|踩坑|错误示范/i.test(String(query))
  for (const c of candidates) c.rank = !wantsAntiPattern && c.entry.type === 'anti-pattern' ? 1 : 0
  if (!wantsAntiPattern) {
    const positive = candidates.filter((c) => c.rank === 0)
    const patterns = candidates.filter((c) => c.rank === 1)
    candidates.length = 0
    candidates.push(...positive, ...patterns)
  }

  const folded = foldTopics(candidates, opts.foldTopics !== false)
  const hits = folded.slice(0, topK).map(({ entry, score, related }) => {
    const hit = toHit(entry, score)
    if (related?.length) hit.related = related
    return hit
  })

  const result = { hits, degraded, note: null }
  if (hits.length === 0) {
    // 不返回无关的兜底条目（避免模型把任意条目当依据或反复重试）；给可执行的查询建议。
    result.note = '未命中相关规范条目：请改用更具体的关键词，或放宽/移除过滤条件后重试'
  }
  if (opts.includeDeprecated && hits.some((h) => h.deprecated)) {
    result.note = [result.note, '结果包含已废弃条目，请优先采用 deprecated_by 指向的替代项'].filter(Boolean).join('；')
  }
  return result
}
