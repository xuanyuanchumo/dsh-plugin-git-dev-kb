/**
 * 零依赖 YAML 子集解析器。
 *
 * 仅支持本插件用到的形态：标量、内联列表 `[a, b]`、块列表 `- item`、
 * 一到两层嵌套映射、单/双引号字符串、数字、布尔、null。
 * 不支持锚点、多行字符串、流式映射等完整 YAML 特性——规则与 frontmatter
 * 刻意保持在该子集内，避免引入运行时依赖。
 *
 * @module lib/yaml-mini
 */

/** 去掉行内注释（忽略引号内的 #）。 */
function stripComment(raw) {
  let inSingle = false
  let inDouble = false
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (ch === "'" && !inDouble) inSingle = !inSingle
    else if (ch === '"' && !inSingle) inDouble = !inDouble
    else if (ch === '#' && !inSingle && !inDouble) return raw.slice(0, i)
  }
  return raw
}

/** 双引号标量转义还原（YAML 双引号支持反斜杠转义；单引号不处理）。 */
function unescapeDouble(s) {
  const map = { '\\': '\\', '"': '"', 'n': '\n', 't': '\t', 'r': '\r', '0': '\0', '/': '/', 'b': '\b', 'f': '\f' }
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === '\\' && i + 1 < s.length) {
      const n = s[i + 1]
      out += (n in map) ? map[n] : n
      i++
      continue
    }
    out += ch
  }
  return out
}

/** 解析标量：内联列表 / 引号 / 数字 / 布尔 / null / 裸字符串。 */
function parseScalar(text) {
  const s = text.trim()
  if (s === '') return null
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim()
    if (inner === '') return []
    return splitTopLevel(inner).map((part) => parseScalar(part))
  }
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    return unescapeDouble(s.slice(1, -1))
  }
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1).replaceAll("''", "'")
  }
  if (s === 'true') return true
  if (s === 'false') return false
  if (s === 'null' || s === '~') return null
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s)
  return s
}

/** 按顶层逗号切分（忽略引号与嵌套括号内的逗号）。 */
function splitTopLevel(inner) {
  const parts = []
  let depth = 0
  let inSingle = false
  let inDouble = false
  let cur = ''
  for (const ch of inner) {
    if (ch === "'" && !inDouble) inSingle = !inSingle
    else if (ch === '"' && !inSingle) inDouble = !inDouble
    if (!inSingle && !inDouble) {
      if (ch === '[' || ch === '{') depth++
      else if (ch === ']' || ch === '}') depth--
      else if (ch === ',' && depth === 0) {
        parts.push(cur)
        cur = ''
        continue
      }
    }
    cur += ch
  }
  if (cur.trim() !== '') parts.push(cur)
  return parts
}

/**
 * 解析 YAML 子集文本为对象。
 *
 * `withLines: true` 时额外返回 `lineOf(path)`：把 `commit.subjectMax` 这类路径映射回
 * 源文件行号（1 起），供配置校验报错定位（需求 FR-EDGE-03）。行号是**近似**的：
 * 指向声明该键的那一行；块列表元素内的键归到父路径下，取首次出现。
 * @param {string} src
 * @param {{ withLines?: boolean }} [options]
 * @returns {Record<string, unknown> | { data: Record<string, unknown>, lineOf: (path: string) => number|null }}
 */
export function parseYaml(src, options = {}) {
  const lines = []
  let lineNo = 0
  for (const raw of String(src).split(/\r?\n/)) {
    lineNo++
    const line = stripComment(raw)
    if (line.trim() === '') continue
    const indent = line.length - line.trimStart().length
    lines.push({ indent, text: line.trim(), no: lineNo })
  }
  let pos = 0
  /** 路径 → 行号（首次出现生效）。 */
  const lineIndex = new Map()

  /** 记录某个键声明所在行；后出现的同名路径不覆盖，保证报错指向首个定义。 */
  function mark(prefix, key, no) {
    const full = prefix ? `${prefix}.${key}` : key
    if (!lineIndex.has(full)) lineIndex.set(full, no)
    return full
  }

  /** 由深到浅回退查找行号：`commit.types.x` 找不到时退到 `commit.types`、`commit`。 */
  function lineOf(pathValue) {
    let key = String(pathValue ?? '')
    while (key) {
      const hit = lineIndex.get(key)
      if (hit) return hit
      const cut = key.lastIndexOf('.')
      if (cut === -1) break
      key = key.slice(0, cut)
    }
    return null
  }

  function parseBlock(indent, prefix = '') {
    if (pos >= lines.length) return null
    if (lines[pos].text.startsWith('- ') || lines[pos].text === '-') {
      const arr = []
      while (pos < lines.length && lines[pos].indent === indent && (lines[pos].text.startsWith('- ') || lines[pos].text === '-')) {
        const item = lines[pos].text === '-' ? '' : lines[pos].text.slice(2).trim()
        pos++
        if (item === '') {
          arr.push(pos < lines.length && lines[pos].indent > indent ? parseBlock(lines[pos].indent, prefix) : null)
          continue
        }
        // `- key: value` 形态：首对键值 + 后续更深缩进的同级键并入同一对象。
        const colon = item.indexOf(':')
        const isInline = item.startsWith('"') || item.startsWith("'") || item.startsWith('[') || item.startsWith('{')
        if (colon > 0 && !isInline) {
          const obj = {}
          const key = item.slice(0, colon).trim()
          const rest = item.slice(colon + 1).trim()
          const full = mark(prefix, key, lines[pos - 1].no)
          obj[key] = rest !== ''
            ? parseScalar(rest)
            : (pos < lines.length && lines[pos].indent > indent ? parseBlock(lines[pos].indent, full) : null)
          if (pos < lines.length && lines[pos].indent > indent) {
            const more = parseBlock(lines[pos].indent, full)
            if (more && typeof more === 'object' && !Array.isArray(more)) Object.assign(obj, more)
          }
          arr.push(obj)
          continue
        }
        arr.push(parseScalar(item))
      }
      return arr
    }
    const obj = {}
    while (pos < lines.length && lines[pos].indent === indent) {
      const { text, no } = lines[pos]
      const idx = text.indexOf(':')
      if (idx === -1) { pos++; continue }
      const key = text.slice(0, idx).trim()
      const rest = text.slice(idx + 1).trim()
      const full = mark(prefix, key, no)
      pos++
      if (rest === '') {
        obj[key] = pos < lines.length && lines[pos].indent > indent ? parseBlock(lines[pos].indent, full) : null
      } else {
        obj[key] = parseScalar(rest)
      }
    }
    return obj
  }

  if (lines.length === 0) return options.withLines ? { data: {}, lineOf } : {}
  const data = parseBlock(lines[0].indent) ?? {}
  return options.withLines ? { data, lineOf } : data
}

/**
 * 从 Markdown 文本提取 frontmatter（首个 `---` 围栏之间）与正文。
 * @param {string} md
 * @returns {{ data: Record<string, unknown>, body: string }}
 */
export function parseFrontmatter(md) {
  const text = String(md)
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  if (!match) return { data: {}, body: text }
  return { data: parseYaml(match[1]), body: text.slice(match[0].length) }
}
