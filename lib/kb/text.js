/**
 * 检索文本处理：异形词/大小写归一、中英文分词、词级命中、查询概念与离线语义扩展。
 * 纯函数、无 IO、零依赖；只服务本知识库的领域词，保持可解释、可测试。
 * @module lib/kb/text
 */

/**
 * 离线语义组：同组词互为扩展，用于无向量模型时的召回补全。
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
  ['code boundaries', '单文件行数', 'max-lines', '模块拆分', '领域边界', '职责边界', '代码规模', '模块边界'],
]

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

const CJK_RE = /[\u4e00-\u9fff]/

/** 查询中的元词/问句填充词：去掉后再形成“概念”，避免问句里的常用二元组把无关条目抬成命中。 */
const QUERY_FILLER_RE = /有什么|有哪些|是什么|为什么|怎么样|怎么写|如何写|怎么|如何|怎样|需要注意|注意|要求|规范|标准|说明|指南|最佳实践|请问|一下|我们|团队|仓库|项目|需要|应该|可以|能否/g

function normalizeVariants(text) {
  let out = String(text ?? '').toLowerCase()
  for (const [from, to] of CJK_VARIANTS) out = out.split(from).join(to)
  return out
}

/** 查询分词：拉丁按词，CJK 生成二元组，兼顾无空格中文。 */
export function tokenize(text) {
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

/** ASCII 词干归一：只做最常见的复数还原，避免引入词干化依赖。 */
export function stem(word) {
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
export function normalizeText(text) {
  return normalizeVariants(text).replace(/[-_/]+/g, ' ')
}

/** 查询概念：拉丁词按词，CJK 连续片段按片段（以二元组覆盖率判定是否命中）。 */
export function queryConcepts(query) {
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

/** 单个概念是否命中（CJK 支持允许 50% 二元组覆盖，容忍断词）。 */
export function conceptMatches(concept, haystack) {
  if (concept.kind === 'latin') return containsTerm(haystack, concept.text)
  if (haystack.includes(concept.text)) return true
  if (concept.grams.length === 0) return false
  let hit = 0
  for (const gram of concept.grams) if (haystack.includes(gram)) hit++
  return hit / concept.grams.length >= 0.5
}

/** 查询侧语义扩展：命中任一同组词，就把整组词加入召回集合。 */
export function expandSemantic(terms) {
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
