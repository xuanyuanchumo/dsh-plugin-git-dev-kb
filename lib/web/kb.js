/**
 * 知识库面板数据适配层：把索引/检索/全文读取结果规整为有界、可序列化的 DTO。
 * 全部读操作经 lib/kb/store.js（带符号链接/越界防护）；本模块不接触网络、不写文件。
 * @module lib/web/kb
 */

import { loadIndex, readEntry, search } from '../kb-search.js'
import { isStale } from '../kb/scoring.js'
import { parseFrontmatter } from '../yaml-mini.js'

export const MAX_ENTRY_ID_CHARS = 120
export const MAX_ENTRY_BODY_BYTES = 256 * 1024
export const MAX_LIST_ENTRIES = 200
export const AUTHORITIES = ['official', 'practice', 'mixed']
const ID_RE = /^[a-z0-9][a-z0-9._/-]{0,119}$/

function str(value, max = 200) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max)
}

function stringList(value, maxItems = 24, maxLen = 120) {
  if (!Array.isArray(value)) return []
  return value.slice(0, maxItems).map((v) => str(v, maxLen)).filter(Boolean)
}

function safeUrls(value, maxItems = 12) {
  if (!Array.isArray(value)) return []
  const out = []
  for (const raw of value.slice(0, maxItems)) {
    const s = str(raw, 500)
    try {
      const u = new URL(s)
      if (u.protocol === 'https:') out.push(u.href)
    } catch {
      // 非 URL 来源（如内部路径）不进入可点击链接
    }
  }
  return out
}

function snippetOf(body, max = 170) {
  const text = String(body ?? '').replace(/```[\s\S]*?```/g, ' ').replace(/[#>*`|_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  return text.slice(0, max)
}

/** 条目元数据（不含正文）：列表/详情共用，字段全部截断。 */
export function publicEntry(entry) {
  return {
    id: str(entry.id, MAX_ENTRY_ID_CHARS),
    version: str(entry.version, 24) || '0.0.0',
    title: str(entry.title, 160),
    type: str(entry.type, 32) || 'rule',
    authority: str(entry.authority, 16) || 'practice',
    priority: str(entry.priority, 8) || null,
    topic: str(entry.topic, 64) || null,
    layer: str(entry.layer, 16) || 'builtin',
    relPath: str(entry.relPath, 240),
    tags: stringList(entry.tags),
    flow: stringList(entry.flow, 8, 32),
    stage: stringList(entry.stage, 12, 32),
    tool: stringList(entry.tool, 12, 32),
    ci_platform: stringList(entry.ci_platform, 8, 32),
    rule_refs: stringList(entry.rule_refs, 32, 32),
    sources: safeUrls(entry.sources),
    last_reviewed: str(entry.last_reviewed, 24) || null,
    stale: isStale(entry),
    deprecated_by: entry.deprecated_by ? str(entry.deprecated_by, MAX_ENTRY_ID_CHARS) : null,
    applies_when: str(entry.applies_when, 300) || null,
    snippet: snippetOf(entry.body),
  }
}

function foldCounts(entries) {
  const types = {}
  const layers = {}
  const authorities = {}
  for (const e of entries) {
    const type = str(e.type, 32) || 'rule'
    const layer = str(e.layer, 16) || 'builtin'
    const authority = str(e.authority, 16) || 'practice'
    types[type] = (types[type] ?? 0) + 1
    layers[layer] = (layers[layer] ?? 0) + 1
    authorities[authority] = (authorities[authority] ?? 0) + 1
  }
  return { types, layers, authorities }
}

/** 列出知识库条目摘要（最多 200 条，按 type/id 稳定排序）。 */
export function listEntries(opts = {}) {
  const { entries, degraded } = loadIndex(opts.kbRoot)
  const all = entries
    .filter((e) => e && typeof e.id === 'string')
    .map(publicEntry)
    .sort((a, b) => a.type.localeCompare(b.type) || a.id.localeCompare(b.id))
  return {
    entries: all.slice(0, MAX_LIST_ENTRIES),
    total: all.length,
    truncated: all.length > MAX_LIST_ENTRIES,
    degraded: Boolean(degraded),
    ...foldCounts(entries),
  }
}

/**
 * 检索知识库：空查询返回条目列表（同样应用 authority 过滤）；非空走三路融合检索并补齐 UI 需要的 type/tags/layer 字段。
 * @param {{ query?: string, authority?: string, topK?: number, kbRoot?: string }} [opts]
 */
export function searchKb(opts = {}) {
  const query = typeof opts.query === 'string' ? opts.query.trim() : ''
  const authority = typeof opts.authority === 'string' && opts.authority.trim() ? opts.authority.trim().toLowerCase() : ''
  if (authority && !AUTHORITIES.includes(authority)) {
    return {
      mode: query ? 'search' : 'list',
      query,
      hits: [],
      note: `无效的 authority 过滤条件（可选：${AUTHORITIES.join(' / ')}）`,
      degraded: false,
      invalidAuthority: true,
    }
  }
  if (!query) {
    const listed = listEntries({ kbRoot: opts.kbRoot })
    const filtered = authority ? listed.entries.filter((entry) => entry.authority === authority) : listed.entries
    return { mode: 'list', query: '', hits: filtered.slice(0, clampTopK(opts.topK, 40)), note: null, degraded: listed.degraded }
  }
  const filters = authority ? { authority } : {}
  const topK = clampTopK(opts.topK, 8)
  const res = search(query, filters, { topK, kbRoot: opts.kbRoot })
  const { entries } = loadIndex(opts.kbRoot)
  const byId = new Map(entries.map((e) => [e.id, e]))
  const hits = res.hits.map((hit) => {
    const entry = byId.get(hit.id)
    return {
      ...hit,
      title: str(hit.title, 160),
      snippet: str(hit.snippet, 500),
      type: str(entry?.type, 32) || 'rule',
      layer: str(entry?.layer, 16) || 'builtin',
      tags: stringList(entry?.tags, 12, 40),
      last_reviewed: str(entry?.last_reviewed, 24) || null,
    }
  })
  return { mode: 'search', query, hits, note: res.note ?? null, degraded: Boolean(res.degraded) }
}

function clampTopK(value, fallback) {
  const n = Math.floor(Number(value))
  if (!Number.isFinite(n)) return fallback
  return Math.min(40, Math.max(1, n))
}

function truncateUtf8(text, maxBytes) {
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return { text, truncated: false }
  const buf = Buffer.from(text, 'utf8').subarray(0, maxBytes)
  let out = buf.toString('utf8')
  if (out.endsWith('\uFFFD')) out = out.slice(0, -1)
  return { text: out, truncated: true }
}

/** 读取单条知识全文（raw Markdown，不含行号前缀），带 id 白名单与响应字节封顶。 */
export function getEntryDetail(opts = {}) {
  const id = typeof opts.id === 'string' ? opts.id.trim() : ''
  if (!id || id.length > MAX_ENTRY_ID_CHARS || !ID_RE.test(id)) {
    return { ok: false, status: 400, code: 'invalid_entry_id' }
  }
  const res = readEntry({ id, kbRoot: opts.kbRoot, raw: true, maxLines: 400 })
  if (!res) return { ok: false, status: 404, code: 'entry_not_found' }
  // 面板详情只展示正文：去掉 YAML frontmatter（元数据已结构化在 entry 字段，避免重复且原文直出）。
  const { body: contentBody } = parseFrontmatter(String(res.body ?? ''))
  const cleanBody = contentBody.replace(/^\s*\r?\n/, '')
  const bodyTrim = truncateUtf8(cleanBody, MAX_ENTRY_BODY_BYTES)
  const bodyLines = cleanBody ? cleanBody.split(/\r?\n/).length : 0
  return {
    ok: true,
    entry: publicEntry({ ...res.entry, body: cleanBody }),
    body: bodyTrim.text,
    totalLines: bodyLines,
    startLine: 1,
    endLine: Math.min(bodyLines, 400),
    truncated: Boolean(res.truncated || bodyTrim.truncated),
  }
}
