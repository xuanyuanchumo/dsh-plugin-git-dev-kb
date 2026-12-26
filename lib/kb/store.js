/**
 * 知识库索引加载、缓存与条目全文读取（唯一接触文件系统的检索模块）。
 *
 * 索引双轨：优先加载构建期生成的 kb/meta/search-index.json；缺失或损坏时
 * 在内存重建（扫描 kb/builtin 与 kb/team 的 *.md frontmatter），不写回包目录。
 * 团队层运行期覆盖：同 id 团队优先，删除团队条目不会被旧索引“复活”（FR-KB-08）。
 * @module lib/kb/store
 */

import { readFileSync, readdirSync, existsSync, statSync, lstatSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { parseFrontmatter } from '../yaml-mini.js'
import { isInsideRoot } from '../path-boundary.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const KB_ROOT = path.resolve(HERE, '..', '..', 'kb')
/** 单条知识文件上限：超过即视为异常内容，不进入索引/读取结果，避免一次检索被超大文件拖垮。 */
export const MAX_ENTRY_BYTES = 2 * 1024 * 1024

/**
 * 递归收集 kb 下的 Markdown 条目，并按 id 合并两层。
 * FR-KB-08：同 id 时团队层覆盖内置层（团队优先），去重后按 id 排序保证跨平台稳定。
 * 不跟随符号链接：kb/team 可由团队仓库写入，指向包外的链接不得进入索引。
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
      let names
      try {
        names = readdirSync(dir).sort()
      } catch {
        return
      }
      for (const name of names) {
        const full = path.join(dir, name)
        let st
        try {
          st = lstatSync(full)
        } catch {
          continue
        }
        if (st.isSymbolicLink()) continue
        if (st.isDirectory()) { walk(full); continue }
        if (!name.endsWith('.md') || st.size > MAX_ENTRY_BYTES) continue
        let parsed
        try {
          parsed = parseFrontmatter(readFileSync(full, 'utf8'))
        } catch {
          continue
        }
        const { data, body } = parsed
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

/** 已解析索引缓存：同一进程内多次检索/读条目不必重复 JSON.parse。 */
let indexCache = null

/** 清空索引缓存（测试、或索引文件被原地覆盖但 mtime 未变时手动调用）。 */
export function clearIndexCache() {
  indexCache = null
}

/** 加载索引；损坏时内存重建并标记 degraded（FR-EDGE-05）。读取异常按降级处理，不抛给调用方。 */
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
  let teamEntries = []
  try {
    teamEntries = collectEntries(kbRoot, ['team'])
  } catch {
    teamEntries = []
  }
  let entries
  if (indexed) {
    entries = mergeTeamLayer(indexed, teamEntries)
  } else {
    try {
      entries = collectEntries(kbRoot)
    } catch {
      entries = []
    }
  }
  const value = { entries, degraded: !indexed }
  // 索引正常时缓存解析结果；降级重建不缓存（kb 目录可能正在被编辑，重建本来就便宜且属异常路径）。
  indexCache = indexed ? { path: indexPath, signature, value } : null
  return value
}

/**
 * 读取单条知识条目全文（按 id 或 relPath 定位），带行号窗口。
 * 检索只给 500 字片段，规则全文需要靠本函数闭环；路径必须落在 kb 根内（防穿越）。
 * `raw: true` 时返回不带行号前缀的 Markdown 原文（供客户端面板渲染；默认 false 保持工具输出兼容）。
 * @param {{ id?: string, relPath?: string, kbRoot?: string, startLine?: number, maxLines?: number, raw?: boolean }} opts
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
  const body = opts.raw === true
    ? lines.slice(startLine - 1, endLine).join('\n')
    : lines
      .slice(startLine - 1, endLine)
      .map((line, i) => `${String(startLine + i).padStart(4, ' ')}| ${line}`)
      .join('\n')
  return { entry, relPath: entry.relPath, totalLines, startLine, endLine, body, truncated: endLine < totalLines }
}
