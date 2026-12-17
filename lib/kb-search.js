/**
 * 本地知识库检索：索引加载 + 三路融合（标签过滤 / 离线语义召回 / BM25）。
 * 零网络、零向量依赖、只读。
 *
 * 索引双轨：优先加载构建期生成的 kb/meta/search-index.json；缺失或损坏时
 * 在内存重建（扫描 kb/builtin 与 kb/team 的 *.md frontmatter），不写回包目录。
 *
 * 融合公式（需求 FR-RT-01）：
 *   score = BM25(body/title) + 2×标题命中 + 1.5×标签精确命中 + 2×语义组命中 + 3×整句命中 + 8×意图覆盖率（标题/标签/id）
 *   stale 条目 ×0.6；同主题折叠只保留最高分并列出 related（FR-RT-04）。
 *
 * @module lib/kb-search
 */

import { readFileSync, readdirSync, existsSync, statSync, lstatSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { parseFrontmatter } from './yaml-mini.js'
import { isInsideRoot } from './path-boundary.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const KB_ROOT = path.resolve(HERE, '..', 'kb')
const STALE_DAYS = 180
/** 单条知识文件上限：超过即视为异常内容，不进入索引/读取结果，避免一次检索被超大文件拖垮。 */
export const MAX_ENTRY_BYTES = 2 * 1024 * 1024

/** 过滤字段合法值（与 kb/meta 的 frontmatter 口径一致；工具 schema 与运行时校验共用）。 */
export const FILTER_VALUES = Object.freeze({
  flow: Object.freeze(['gitflow', 'github-flow', 'trunk', 'any']),
  stage: Object.freeze(['branch', 'ci', 'commit', 'merge', 'pr', 'release', 'review', 'any']),
  ci_platform: Object.freeze(['github', 'github-actions', 'any']),
  tool: Object.freeze(['git', 'gh', 'github', 'npm', 'any']),
  authority: Object.freeze(['official', 'practice', 'mixed', 'any']),
})
export const FILTER_KEYS = Object.freeze(Object.keys(FILTER_VALUES))

/**
 * 校验并归一化过滤条件：大小写不敏感、下划线归一为连字符；未知键或非法值返回可修正提示。
 * 避免非法过滤静默退化为无过滤结果或任意条目。
 * @param {unknown} filters
 * @returns {{ ok: true, filters: object } | { ok: false, message: string, fallback: string }}
 */
export function validateFilters(filters) {
  if (filters === undefined || filters === null) return { ok: true, filters: {} }
  if (typeof filters !== 'object' || Array.isArray(filters)) {
    return { ok: false, message: 'filters 必须是对象', fallback: `可用键：${FILTER_KEYS.join(' / ')}` }
  }
  const normalized = {}
  for (const [key, raw] of Object.entries(filters)) {
    if (!Object.hasOwn(FILTER_VALUES, key)) {
      return { ok: false, message: `未知过滤条件 "${key}"`, fallback: `可用键：${FILTER_KEYS.join(' / ')}` }
    }
    if (raw === undefined || raw === null || raw === '') continue
    if (typeof raw !== 'string') {
      return { ok: false, message: `过滤条件 ${key} 必须是字符串`, fallback: `可选：${FILTER_VALUES[key].join(' / ')}` }
    }
    const value = raw.trim().toLowerCase().replaceAll('_', '-')
    if (value === '' || value === 'any') continue
    if (!FILTER_VALUES[key].includes(value)) {
      return { ok: false, message: `无效过滤条件 ${key}="${raw}"`, fallback: `可选：${FILTER_VALUES[key].join(' / ')}` }
    }
    normalized[key] = value
  }
  return { ok: true, filters: normalized }
}

/**
 * 离线语义组：同组词互为扩展，用于无向量模型时的召回补全。
 * 只覆盖本知识库的领域词，保持可解释、可测试。
 */
const SEMANTIC_GROUPS = [
  ['commit', '提交', 'message', 'conventional commits', '提交信息'],
  ['branch', '分支', 'branching', '命名'],
  ['pr', 'pull request', '合并请求', '评审', 'review'],
  ['review', '评审', 'code review', '审批', 'codeowners', '属主'],
  ['merge', '合并', 'merge queue', '合并队列', 'merge_group'],
  ['rebase', '变基', '线性历史', 'linear', 'force-with-lease'],
  ['workflow', 'actions', 'ci', '流水线', 'pull_request_target'],
  ['permission', '权限', 'token', '最小权限', 'permissions'],
  ['secret', '密钥', '凭据', '泄露', '扫描', 'push protection'],
  ['release', '发布', 'tag', '标签', '版本', 'releases'],
  ['semver', '语义化版本', '版本号', 'changelog', '变更日志'],
  ['eol', '换行', 'line ending', 'crlf', 'lf', '行尾', 'gitattributes'],
  ['gitignore', '忽略', 'ignore', 'untracked', '未跟踪'],
  ['large file', '大文件', 'lfs', '体积', '100m', '仓库瘦身'],
  ['sign', '签名', 'gpg', 'ssh', '验签', '签名提交'],
  ['supply chain', '供应链', 'attestation', 'provenance', 'slsa', 'sbom'],
  ['protect', '保护', 'protected', 'ruleset', '受保护分支'],
  ['template', '模板', '骨架', 'scaffold'],
  ['trunk', '主干', 'trunk-based', '短分支'],
  ['gitflow', 'git flow', 'develop', 'release branch'],
  ['github flow', 'github-flow', 'feature branch'],
  ['anti-pattern', '反模式', '直推', 'direct push'],
]

/**
 * 递归收集 kb 下的 Markdown 条目，并按 id 合并两层。
 * FR-KB-08：同 id 时团队层覆盖内置层（团队优先），去重后按 id 排序保证跨平台稳定。
 * @param {string} kbRoot
 * @param {string[]} [layers] 默认 builtin + team；传 ['team'] 可只读团队层
 * @returns {object[]}
 */
export function collectEntries(kbRoot = KB_ROOT, layers = ['builtin', 'team']) {
  const byId = new Map()
  for (const layer of layers) {
    const base = path.join(kbRoot, layer)
    if (!existsSync(base)) continue
    const walk = (dir) => {
      for (const name of readdirSync(dir).sort()) {
        const full = path.join(dir, name)
        // 不跟随符号链接：kb/team 可由团队仓库写入，指向包外的链接不得进入索引。
        const st = lstatSync(full)
        if (st.isSymbolicLink()) continue
        if (st.isDirectory()) { walk(full); continue }
        if (!name.endsWith('.md') || st.size > MAX_ENTRY_BYTES) continue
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
          relPath: path.relative(kbRoot, full).replaceAll('\\', '/'),
          body,
        }
        // 团队层后写：同 id 时覆盖内置层；内置层内重复 id 由 lint-kb 拦截。
        if (!byId.has(entry.id) || layer === 'team') byId.set(entry.id, entry)
      }
    }
    walk(base)
  }
  return [...byId.values()].sort((a, b) => String(a.id).localeCompare(String(b.id)))
}

/** 团队层文件签名：目录内每个文件的 mtime + size，用于索引缓存失效。 */
function teamSignature(kbRoot) {
  const base = path.join(kbRoot, 'team')
  if (!existsSync(base)) return '-'
  const parts = []
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      const full = path.join(dir, name)
      const st = lstatSync(full)
      if (st.isSymbolicLink()) continue
      if (st.isDirectory()) { walk(full); continue }
      if (!name.endsWith('.md') || st.size > MAX_ENTRY_BYTES) continue
      parts.push(`${path.relative(kbRoot, full).replaceAll('\\', '/')}:${st.mtimeMs}:${st.size}`)
    }
  }
  try {
    walk(base)
  } catch {
    return '-'
  }
  return parts.join('|') || '-'
}

/**
 * 把运行期团队层合并进构建期索引：
 *   - 同 id 团队优先；
 *   - 索引里存在但团队层已删除的 team 条目要移除，避免删除后仍被检索到。
 */
function mergeTeamLayer(indexEntries, teamEntries) {
  const byId = new Map()
  for (const entry of indexEntries) byId.set(entry.id, entry)
  const teamIds = new Set(teamEntries.map((e) => e.id))
  for (const entry of indexEntries) {
    if (entry.layer === 'team' && !teamIds.has(entry.id)) byId.delete(entry.id)
  }
  for (const entry of teamEntries) byId.set(entry.id, entry)
  return [...byId.values()].sort((a, b) => String(a.id).localeCompare(String(b.id)))
}

/** 索引文件签名：mtime + 大小。用于缓存失效（FR-CTX-04），不读文件内容。 */
function fileSignature(file) {
  try {
    const st = statSync(file)
    return `${st.mtimeMs}:${st.size}`
  } catch {
    return '-'
  }
}

/** 已解析索引缓存：同一进程内多次检索/读条目不必重复 JSON.parse（约 1–3ms/次，21 条时）。 */
let indexCache = null

/** 清空索引缓存（测试、或索引文件被原地覆盖但 mtime 未变时手动调用）。 */
export function clearIndexCache() {
  indexCache = null
}

/** 加载索引；损坏时内存重建并标记 degraded（FR-EDGE-05）。 */
export function loadIndex(kbRoot = KB_ROOT) {
  const indexPath = path.join(kbRoot, 'meta', 'search-index.json')
  // 缓存签名同时覆盖索引文件与团队层：安装后往 kb/team 新增/修改条目无需重建索引即可检索，
  // 删除团队条目也不会被旧索引“复活”（FR-KB-08）。
  const signature = `${fileSignature(indexPath)}|${teamSignature(kbRoot)}`
  if (indexCache && indexCache.path === indexPath && indexCache.signature === signature) {
    return indexCache.value
  }
  let indexed = null
  try {
    const raw = JSON.parse(readFileSync(indexPath, 'utf8'))
    if (Array.isArray(raw.entries) && raw.entries.length > 0) indexed = raw.entries
  } catch {
    // 索引缺失或损坏：降级到内存重建（不写盘）。
  }
  const teamEntries = collectEntries(kbRoot, ['team'])
  const entries = indexed ? mergeTeamLayer(indexed, teamEntries) : collectEntries(kbRoot)
  const value = { entries, degraded: !indexed }
  // 索引正常时缓存解析结果；降级重建不缓存（kb 目录可能正在被编辑，重建本来就便宜且属异常路径）。
  indexCache = indexed ? { path: indexPath, signature, value } : null
  return value
}

/**
 * 元词停用表：这些词描述“文档类型”而非主题，参与打分会把所有含“规范”的标题抬高。
 * 只在过滤后仍有主题词时生效，避免把纯元词查询打成空结果。
 */
const STOP_TERMS = new Set([
  '规范', '标准', '要求', '说明', '指南', '最佳实践', '怎么写', '如何写', '怎么', '如何', '怎样',
  'the', 'a', 'an', 'how', 'to', 'what', 'is', 'best', 'practice', 'guide', 'rules', 'rule', 'spec',
])

/** 中文异形词归一：知识库与用户用词不一致时（泄漏/泄露）不应漏召回。 */
const CJK_VARIANTS = [
  ['泄漏', '泄露'],
  ['洩漏', '泄露'],
  ['提交讯息', '提交信息'],
  ['合并请求', 'pr'],
]

function normalizeVariants(text) {
  let out = String(text ?? '').toLowerCase()
  for (const [from, to] of CJK_VARIANTS) out = out.split(from).join(to)
  return out
}

/** 查询分词：拉丁按词，CJK 生成二元组，兼顾无空格中文。 */
function tokenize(text) {
  const terms = new Set()
  const q = normalizeVariants(text).trim()
  if (!q) return []
  for (const m of q.matchAll(/[a-z0-9_]+/g)) terms.add(m[0])
  const cjk = q.replace(/[^\u4e00-\u9fff]/g, '')
  if (cjk.length === 1) terms.add(cjk)
  for (let i = 0; i + 2 <= cjk.length; i++) terms.add(cjk.slice(i, i + 2))
  if (q.length >= 2) terms.add(q)
  // 元词（规范/如何/指南…）不参与打分；全部是元词时保留原词，避免空查询打空结果。
  const topic = [...terms].filter((t) => !STOP_TERMS.has(t))
  return topic.length > 0 ? topic : [...terms]
}

const CJK_RE = /[\u4e00-\u9fff]/

/** ASCII 词干归一：只做最常见的复数还原，避免引入词干化依赖。 */
function stem(word) {
  return word.endsWith('s') && word.length > 3 ? word.slice(0, -1) : word
}

function asciiTokens(text) {
  return (String(text).match(/[a-z0-9_]+/g) ?? []).map(stem)
}

function escapeRe(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * 词级命中判定：CJK 允许子串；ASCII 必须按词边界，否则 `ci` 会命中 `decision`。
 * @param {string} haystack 已小写
 * @param {string} term 已小写
 */
export function containsTerm(haystack, term) {
  if (!haystack || !term) return false
  if (CJK_RE.test(term)) return haystack.includes(term)
  // ASCII 允许最简单的复数形态（commit → commits、message → messages），
  // 否则标题写 Commits 的条目拿不到标题分，会被正文更长的条目压过。
  return new RegExp(`(^|[^a-z0-9_])${escapeRe(term)}(?:s|es)?([^a-z0-9_]|$)`).test(haystack)
}

/** 统一把连字符 / 下划线归一成空格：tags 写 conventional-commits，语义词组写 conventional commits。 */
function normalizeText(text) {
  return normalizeVariants(text).replace(/[-_/]+/g, ' ')
}

/** 查询中的元词/问句填充词：去掉后再形成“概念”，避免问句里的常用二元组把无关条目抬成命中。 */
const QUERY_FILLER_RE = /有什么|有哪些|是什么|为什么|怎么样|怎么写|如何写|怎么|如何|怎样|需要注意|注意|要求|规范|标准|说明|指南|最佳实践|请问|一下|我们|团队|仓库|项目|需要|应该|可以|能否/g

/** 查询概念：拉丁词按词，CJK 连续片段按片段（以二元组覆盖率判定是否命中）。 */
function queryConcepts(query) {
  const normalized = normalizeVariants(query)
    .replace(/https?:\/\/\S+|www\.\S+/gi, ' ')
    .replace(QUERY_FILLER_RE, ' ')
  const concepts = []
  const seen = new Set()
  const add = (concept) => {
    const key = `${concept.kind}:${concept.text}`
    if (seen.has(key)) return
    seen.add(key)
    concepts.push(concept)
  }
  for (const piece of normalized.split(/[^a-z0-9_\u4e00-\u9fff]+/).filter(Boolean)) {
    for (const token of piece.match(/[a-z0-9_]+|[\u4e00-\u9fff]+/g) ?? []) {
      if (/^[a-z0-9_]+$/.test(token)) {
        const term = stem(token)
        if (term.length >= 2 && !/^\d+$/.test(term) && !STOP_TERMS.has(term)) add({ kind: 'latin', text: term })
        continue
      }
      if (token.length < 2) continue
      const grams = []
      for (let i = 0; i + 1 < token.length; i++) grams.push(token.slice(i, i + 2))
      add({ kind: 'cjk', text: token, grams })
    }
  }
  return concepts
}

function conceptMatches(concept, haystack) {
  if (concept.kind === 'latin') return containsTerm(haystack, concept.text)
  if (haystack.includes(concept.text)) return true
  if (concept.grams.length === 0) return false
  let hit = 0
  for (const gram of concept.grams) if (haystack.includes(gram)) hit++
  return hit / concept.grams.length >= 0.5
}

/** 概念覆盖率：查询概念在条目（标题/ID/标签/正文）中的命中比例，用于挡住低相关噪声。 */
function conceptCoverage(entry, concepts) {
  if (concepts.length === 0) return 1
  const haystack = normalizeText(`${entry.title ?? ''} ${entry.id ?? ''} ${(entry.tags ?? []).join(' ')} ${entry.body ?? ''}`)
  let matched = 0
  for (const concept of concepts) if (conceptMatches(concept, haystack)) matched++
  return matched / concepts.length
}

const MIN_CONCEPT_COVERAGE = 0.6

/** 四概念及以上的查询几乎都带主题词，缺一个核心概念（如“覆盖率”）时不应靠其余词硬凑命中。 */
function minimumConceptCoverage(concepts) {
  return concepts.length >= 4 ? 0.76 : MIN_CONCEPT_COVERAGE
}

/** 查询侧语义扩展：命中任一同组词，就把整组词加入召回集合。 */
function expandSemantic(terms) {
  const expanded = new Set(terms)
  const termTokens = terms.map((t) => asciiTokens(t)).filter((x) => x.length > 0)
  for (const group of SEMANTIC_GROUPS) {
    const hit = group.some((word) => {
      const wordTokens = asciiTokens(word)
      if (CJK_RE.test(word)) return terms.some((t) => t.includes(word) || word.includes(t))
      // ASCII：按词集合双向包含（含复数还原），避免子串误命中。
      if (terms.includes(word)) return true
      if (wordTokens.length === 0) return false
      return termTokens.some((tokens) => {
        const set = new Set(tokens)
        return wordTokens.every((x) => set.has(x)) || tokens.every((x) => new Set(wordTokens).has(x))
      })
    })
    if (hit) for (const word of group) expanded.add(word)
  }
  return [...expanded]
}

function isStale(entry) {
  if (!entry.last_reviewed) return false
  const reviewed = Date.parse(entry.last_reviewed)
  if (Number.isNaN(reviewed)) return false
  return (Date.now() - reviewed) / 86400000 > STALE_DAYS
}

function matchFilters(entry, filters) {
  const authority = filters?.authority
  if (authority && authority !== 'any' && (entry.authority ?? 'practice') !== authority) return false
  for (const key of ['flow', 'stage', 'tool', 'ci_platform']) {
    const want = filters?.[key]
    if (!want || want === 'any') continue
    const have = entry[key] ?? []
    if (have.includes('any')) continue
    if (!have.includes(want)) return false
  }
  return true
}

/** BM25 统计（在候选全集上计算 df 与平均长度）。 */
function buildStats(entries) {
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

function bm25(entry, tokens, terms, stats, k1 = 1.2, b = 0.75) {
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

function scoreEntry(entry, terms, expanded, wholeQuery, stats, tokens, concepts = []) {
  const title = normalizeText(entry.title)
  const tags = normalizeText((entry.tags ?? []).join(' '))
  const intent = normalizeText(`${entry.title ?? ''} ${(entry.tags ?? []).join(' ')} ${entry.id ?? ''}`)
  const keyword = bm25(entry, tokens, terms, stats)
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

function toHit(entry, score) {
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

/**
 * 检索知识库。
 * @param {string} query
 * @param {{ flow?: string, stage?: string, tool?: string, ci_platform?: string }} [filters]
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

/**
 * 读取单条知识条目全文（按 id 或 relPath 定位），带行号窗口。
 * 检索只给 500 字片段，规则全文需要靠本函数闭环；路径必须落在 kb 根内（防穿越）。
 * @param {{ id?: string, relPath?: string, kbRoot?: string, startLine?: number, maxLines?: number }} opts
 * @returns {{ entry: object, relPath: string, totalLines: number, startLine: number, endLine: number, body: string, truncated: boolean }|null}
 */
export function readEntry(opts = {}) {
  const kbRoot = path.resolve(opts.kbRoot ?? KB_ROOT)
  const { entries } = loadIndex(kbRoot)
  const entry = opts.relPath
    ? entries.find((e) => e.relPath === opts.relPath)
    : typeof opts.id === 'string'
      ? entries.find((e) => e.id === opts.id)
      : undefined
  if (!entry) return null
  const abs = path.resolve(kbRoot, entry.relPath)
  if (abs !== kbRoot && !abs.startsWith(kbRoot + path.sep)) return null
  // 词法在根内不代表真实文件在根内（符号链接可指向包外）；realpath 再判一次。
  if (!isInsideRoot(kbRoot, abs)) return null
  try {
    const st = statSync(abs)
    if (!st.isFile() || st.size > MAX_ENTRY_BYTES) return null
  } catch {
    return null
  }
  const lines = readFileSync(abs, 'utf8').split(/\r?\n/)
  const totalLines = lines.length
  const startLine = Math.min(Math.max(1, Math.floor(Number(opts.startLine) || 1)), Math.max(1, totalLines))
  const maxLines = Math.min(1000, Math.max(1, Math.floor(Number(opts.maxLines) || 200)))
  const endLine = Math.min(totalLines, startLine + maxLines - 1)
  const body = lines
    .slice(startLine - 1, endLine)
    .map((line, i) => `${String(startLine + i).padStart(4, ' ')}| ${line}`)
    .join('\n')
  return { entry, relPath: entry.relPath, totalLines, startLine, endLine, body, truncated: endLine < totalLines }
}

/** 同主题折叠：主题取 frontmatter.topic，缺省用 id 一级目录。 */
function foldTopics(candidates, enabled) {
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
