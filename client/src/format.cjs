'use strict'

/**
 * 纯展示工具：数字/日期/字节格式化、安全外链白名单、轻量 Markdown 分块解析。
 * 不生成 HTML 字符串（组件用 React 节点渲染），从根上避免 XSS。
 */

function formatNumber(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '0'
  try {
    return n.toLocaleString('en-US')
  } catch {
    return String(Math.trunc(n))
  }
}

function formatDate(iso, locale) {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  try {
    return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'zh-CN', {
      year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(date)
  } catch {
    return date.toISOString().slice(0, 10)
  }
}

function formatDateTime(iso, locale) {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  try {
    return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'zh-CN', {
      month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(date)
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ')
  }
}

function formatPercent(rate) {
  const n = Number(rate)
  if (!Number.isFinite(n)) return '0%'
  return `${(Math.max(0, Math.min(1, n)) * 100).toFixed(1)}%`
}

function formatBytes(bytes) {
  const n = Number(bytes)
  if (!Number.isFinite(n) || n <= 0) return '0 B'
  if (n < 1024) return `${Math.round(n)} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`
  return `${(n / (1024 * 1024)).toFixed(1)} MiB`
}

/** 安全外链：只允许 https（GitHub 专用链接额外限定 github.com）；其余返回 null。 */
function safeExternalUrl(raw, opts = {}) {
  const text = String(raw ?? '').trim()
  if (!text || text.length > 600) return null
  try {
    const url = new URL(text)
    if (url.protocol !== 'https:') return null
    if (opts.githubOnly === true) {
      if (url.hostname !== 'github.com' && url.hostname !== 'www.github.com') return null
    }
    return url.href
  } catch {
    return null
  }
}

function kindLabel(t, kind) {
  const key = `feedback.kind.${String(kind || 'other')}`
  const translated = t(key)
  return translated === key ? t('feedback.kind.other') : translated
}

const SPECIAL_LINE = /^\s*(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|```|>\s?|\|)/

function parseTableRow(line) {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim())
}

function isTableSeparator(line) {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line)
}

/**
 * 把 Markdown 解析为受控块：heading / paragraph / list / code / quote / table / hr。
 * 只做块级切分；行内格式与链接安全校验由 React 渲染层处理。
 * @param {string} text
 */
function parseMarkdown(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n')
  const blocks = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i++; continue }
    const fence = /^\s*```\s*([a-zA-Z0-9_+-]*)\s*$/.exec(line)
    if (fence) {
      const code = []
      i++
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) { code.push(lines[i]); i++ }
      if (i < lines.length) i++
      blocks.push({ type: 'code', lang: fence[1] || '', text: code.join('\n') })
      continue
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      blocks.push({ type: 'heading', level: heading[1].length, text: heading[2].trim() })
      i++
      continue
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      blocks.push({ type: 'hr' })
      i++
      continue
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      const items = []
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, '').trim())
        i++
      }
      blocks.push({ type: 'list', ordered: false, items })
      continue
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items = []
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, '').trim())
        i++
      }
      blocks.push({ type: 'list', ordered: true, items })
      continue
    }
    if (/^\s*>\s?/.test(line)) {
      const quote = []
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quote.push(lines[i].replace(/^\s*>\s?/, ''))
        i++
      }
      blocks.push({ type: 'quote', text: quote.join('\n') })
      continue
    }
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const header = parseTableRow(line)
      const rows = []
      i += 2
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(parseTableRow(lines[i]))
        i++
      }
      blocks.push({ type: 'table', header, rows })
      continue
    }
    const para = []
    while (i < lines.length && lines[i].trim() && !SPECIAL_LINE.test(lines[i])) {
      para.push(lines[i].trim())
      i++
    }
    if (para.length) blocks.push({ type: 'paragraph', text: para.join('\n') })
    else { blocks.push({ type: 'paragraph', text: line.trim() }); i++ }
  }
  return blocks
}

module.exports = {
  formatNumber,
  formatDate,
  formatDateTime,
  formatPercent,
  formatBytes,
  safeExternalUrl,
  kindLabel,
  parseMarkdown,
}
