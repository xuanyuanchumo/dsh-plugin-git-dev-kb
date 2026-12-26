/**
 * gitkb_read 工具：按 id 或 relPath 读取条目全文（行窗口），路径边界由 kb store 保证。只读。
 * @module lib/tools/read
 */

import { readEntry } from '../kb-search.js'
import { CODES, makeError } from '../errors.js'
import { AUTHORITY_LABEL } from '../format.js'
import { outputSchema, recordInvalid, textResult } from './shared.js'

export const readTool = {
  name: 'gitkb_read',
  description: '读取条目全文（id 或 relPath 二选一，先 search 拿 id；片段够就别调）。只读。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      id: { type: 'string', description: '条目 id（来自 search），如 flows/gitflow' },
      relPath: { type: 'string', description: 'kb/ 相对路径，如 flows/gitflow.md' },
      start_line: { type: 'integer', minimum: 1, description: '起始行，默认 1' },
      max_lines: { type: 'integer', minimum: 1, maximum: 1000, description: '最多行数，默认 200' },
    },
  },
  output: outputSchema({
    id: { type: 'string' },
    relPath: { type: 'string' },
    totalLines: { type: 'integer' },
    startLine: { type: 'integer' },
    endLine: { type: 'integer' },
    truncated: { type: 'boolean' },
    code: { type: 'string' },
  }),
  async execute(args, exec = {}, host = {}) {
    if (!args || (typeof args.id !== 'string' && typeof args.relPath !== 'string')) {
      recordInvalid(host, 'gitkb_read', '缺少 id 或 relPath')
      return textResult(makeError(CODES.EMPTY_INPUT, '需要 id 或 relPath（二选一）', { fallback: '先用 gitkb_search 取得条目 id，勿猜 id', degraded: false }))
    }
    let res
    try {
      res = readEntry({ id: args.id, relPath: args.relPath, startLine: args.start_line, maxLines: args.max_lines })
    } catch {
      res = null
    }
    if (!res) {
      return textResult(makeError(CODES.ENTRY_MISSING, `未找到条目 ${args.relPath ?? args.id}`, { fallback: '用 gitkb_search 重新定位，勿继续猜 id', degraded: false }))
    }
    const { entry, relPath, totalLines, startLine, endLine, body, truncated } = res
    const header = [
      `[kb:${entry.id}@${entry.version ?? '0.0.0'}] ${entry.title ?? ''}`,
      `路径=${relPath} 行=${startLine}-${endLine}/${totalLines} 依据=${AUTHORITY_LABEL[entry.authority] ?? AUTHORITY_LABEL.practice}${truncated ? '（未完，加 start_line 继续）' : ''}`,
    ].join('\n')
    return textResult({ id: entry.id, relPath, totalLines, startLine, endLine, truncated, text: `${header}\n\n${body}` })
  },
}
