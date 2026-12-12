/**
 * 可机改项（FR-CK-07）：把违规附带的 `autofix` 描述变成「改动前 / 改动后」的 diff 级建议。
 *
 * 设计约束：
 *   - **只建议、不改文件**：本模块只做纯文本变换，不触碰磁盘；是否采纳由用户决定。
 *   - 结构是数据而非函数：校验结果是可序列化的（会进工具输出 / 会话记录），不能塞闭包。
 *   - 形状最小：`replace` 整体替换、`replace-line` 换某一行、`insert` 插一行、`delete` 删一行。
 *     四种就足以表达现有全部可机改项；需要更多语义时再加，而不是让每个检查器自己写字符串。
 * @module lib/autofix
 */

/**
 * @typedef {{ type: 'replace', value: string }
 *   | { type: 'replace-line', at: number, value: string }
 *   | { type: 'insert', at?: number, value?: string }
 *   | { type: 'delete', at: number, count?: number }} Autofix
 */

/**
 * 应用一条 autofix。非法输入原样返回（建议失败不应让校验崩溃）。
 * @param {string} text
 * @param {Autofix} fix
 * @returns {string}
 */
export function applyAutofix(text, fix) {
  const src = String(text ?? '')
  if (!fix || typeof fix.type !== 'string') return src
  const lines = src.split(/\r?\n/)
  switch (fix.type) {
    case 'replace':
      return String(fix.value ?? '')
    case 'replace-line': {
      const at = clampIndex(fix.at, lines.length)
      if (at === null || typeof fix.value !== 'string') return src
      lines[at] = fix.value
      return lines.join('\n')
    }
    case 'insert': {
      const at = clampIndex(fix.at ?? lines.length, lines.length, true)
      if (at === null) return src
      lines.splice(at, 0, String(fix.value ?? ''))
      return lines.join('\n')
    }
    case 'delete': {
      const at = clampIndex(fix.at, lines.length)
      if (at === null) return src
      const count = Number.isInteger(fix.count) && fix.count > 0 ? fix.count : 1
      lines.splice(at, count)
      return lines.join('\n')
    }
    default:
      return src
  }
}

function clampIndex(at, len, allowEnd = false) {
  if (!Number.isInteger(at)) return null
  const max = allowEnd ? len : len - 1
  if (at < 0 || at > max) return null
  return at
}

/**
 * 生成 diff 级建议：只列出变化行（前缀 `-` / `+`），并带上下文行（前缀空格）。
 * 变化过多时按 `maxLines` 截断并标注省略，避免把整份文件倒进对话。
 * @param {string} text 原文
 * @param {Autofix} fix
 * @param {{ context?: number, maxLines?: number }} [opts]
 * @returns {string[]} diff 行；无法应用时返回空数组
 */
export function renderAutofix(text, fix, opts = {}) {
  const src = String(text ?? '')
  const after = applyAutofix(src, fix)
  if (after === src) return []
  const context = Number.isInteger(opts.context) && opts.context >= 0 ? opts.context : 0
  const maxLines = Number.isInteger(opts.maxLines) && opts.maxLines > 0 ? opts.maxLines : 8
  const before = src.split(/\r?\n/)
  const next = after.split(/\r?\n/)

  // 去掉公共前后缀，只保留真正变化的中段。
  let start = 0
  while (start < before.length && start < next.length && before[start] === next[start]) start++
  let endB = before.length - 1
  let endN = next.length - 1
  while (endB >= start && endN >= start && before[endB] === next[endN]) {
    endB--
    endN--
  }

  const from = Math.max(0, start - context)
  const toB = Math.min(before.length - 1, endB + context)
  const toN = Math.min(next.length - 1, endN + context)
  const out = []
  for (let i = from; i < start && i <= toB; i++) out.push(` ${before[i]}`)
  for (let i = start; i <= endB; i++) out.push(`-${before[i] ?? ''}`)
  for (let i = start; i <= endN; i++) out.push(`+${next[i] ?? ''}`)
  const tailStart = Math.max(start, endB + 1)
  for (let i = tailStart; i <= toB && i - tailStart < context; i++) out.push(` ${before[i]}`)
  if (out.length > maxLines) {
    return [...out.slice(0, maxLines - 1), `…（其余 ${out.length - maxLines + 1} 行省略）`]
  }
  return out
}

/**
 * 把 diff 行渲染成面向用户的紧凑片段（缩进两格，最多 `maxLines` 行）。
 * @param {string[]} diffLines
 * @param {{ indent?: string, maxLines?: number }} [opts]
 */
export function formatAutofixHint(diffLines, opts = {}) {
  const indent = opts.indent ?? '    '
  const maxLines = Number.isInteger(opts.maxLines) && opts.maxLines > 0 ? opts.maxLines : 4
  const lines = diffLines ?? []
  if (lines.length === 0) return ''
  const shown = lines.slice(0, maxLines)
  const rest = lines.length - shown.length
  return ['    ↳ 可机改建议：', ...shown.map((l) => indent + l), ...(rest > 0 ? [`${indent}…（另 ${rest} 行）`] : [])].join('\n')
}
