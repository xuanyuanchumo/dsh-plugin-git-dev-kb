/**
 * gitkb_template 工具：读取原始规范模板并替换占位符。只读。
 * @module lib/tools/template
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { CODES, makeError } from '../errors.js'
import { fillPlaceholders } from '../draft.js'
import { DEFAULT_VARS, TEMPLATE_FILES, TEMPLATES, outputSchema, recordInvalid, textResult } from './shared.js'

export const templateTool = {
  name: 'gitkb_template',
  description: '读取原始规范模板（类型见 kind）；仅用户要模板骨架时调用，成品用 gitkb_generate。只读。',
  parameters: { type: 'object', additionalProperties: false, required: ['kind'], properties: { kind: { type: 'string', enum: Object.keys(TEMPLATE_FILES) } } },
  output: outputSchema({
    kind: { type: 'string' },
    content: { type: 'string' },
    missing: { type: 'array' },
    code: { type: 'string' },
  }),
  async execute(args, exec = {}, host = {}) {
    const kind = args?.kind
    const file = TEMPLATE_FILES[kind]
    if (!file) {
      recordInvalid(host, 'gitkb_template', `未知模板类型 "${kind}"`)
      return textResult(makeError(CODES.EMPTY_INPUT, `未知模板类型 "${kind}"`, { fallback: `可选：${Object.keys(TEMPLATE_FILES).join(' / ')}`, degraded: false }))
    }
    try {
      const raw = readFileSync(path.join(TEMPLATES, file), 'utf8')
      // 含 {{VAR}} 的骨架在读取时即替换：调用方拿到的一定是可直接落盘的文本。
      const { text: content, missing } = fillPlaceholders(raw, DEFAULT_VARS)
      return textResult({ kind, content, missing, text: content })
    } catch {
      return textResult(makeError(CODES.ENTRY_MISSING, `模板 ${file} 缺失`, {}))
    }
  },
}
