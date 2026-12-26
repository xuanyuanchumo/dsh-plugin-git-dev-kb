/**
 * gitkb_generate 工具：按模板生成 commit/PR/workflow 候选（内部已校验）；
 * 入口校验 kind/variant 枚举并透传配置降级提示与观测。
 * @module lib/tools/generate
 */

import { loadEffectiveConfig } from '../repo-config.js'
import { resolveCwd } from '../cwd.js'
import { CODES, makeError } from '../errors.js'
import { generateArtifact, WORKFLOW_VARIANTS } from '../generate-artifacts.js'
import { outputSchema, record, recordInvalid, textResult } from './shared.js'

const KINDS = ['commit', 'pr', 'workflow']

export const generateTool = {
  name: 'gitkb_generate',
  description: '按模板生成 commit/PR/workflow 候选，已内置 gitkb_check；未手工改动勿重复校验，勿编造动机/测试/风险。只读。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['kind'],
    properties: {
      kind: { type: 'string', enum: KINDS, description: '产物类型' },
      variant: { type: 'string', enum: Object.keys(WORKFLOW_VARIANTS), description: 'workflow 骨架类型，默认 ci' },
      cwd: { type: 'string', description: '仓库根目录（默认会话目录）' },
      base: { type: 'string', description: '对比基线，默认自动探测' },
      issue: { type: 'number', description: 'PR 填入 Closes #issue' },
    },
  },
  output: outputSchema({
    ok: { type: 'boolean' },
    kind: { type: 'string' },
    variant: { type: 'string' },
    blocked: { type: 'boolean' },
    tooMixed: { type: 'boolean' },
    code: { type: 'string' },
  }),
  async execute(args, exec = {}, host = {}) {
    if (!args || typeof args.kind !== 'string') {
      recordInvalid(host, 'gitkb_generate', '缺少 kind')
      return textResult(makeError(CODES.EMPTY_INPUT, '需要 kind（commit / pr / workflow）', { fallback: '可选：commit / pr / workflow', degraded: false }))
    }
    if (!KINDS.includes(args.kind)) {
      recordInvalid(host, 'gitkb_generate', `未知产物类型 "${args.kind}"`)
      return textResult(makeError(CODES.EMPTY_INPUT, `未知产物类型 "${args.kind}"`, { fallback: '可选：commit / pr / workflow', degraded: false }))
    }
    if (args.kind === 'workflow' && args.variant !== undefined && args.variant !== null && !Object.hasOwn(WORKFLOW_VARIANTS, args.variant)) {
      recordInvalid(host, 'gitkb_generate', `未知 workflow 变体 "${args.variant}"`)
      return textResult(makeError(CODES.EMPTY_INPUT, `未知 workflow 变体 "${args.variant}"`, { fallback: `可选：${Object.keys(WORKFLOW_VARIANTS).join(' / ')}`, degraded: false }))
    }
    const cwd = resolveCwd(exec, args) ?? process.cwd()
    const effective = loadEffectiveConfig(cwd, { logger: host.logger })
    const config = effective.config ?? {}
    if (effective.error) record(host, 'recordException', { scope: 'config', code: 'GITKB_2001', message: effective.error.message })
    const gen = await generateArtifact({
      kind: args.kind,
      variant: args.variant,
      cwd,
      host,
      config,
      base: args.base,
      issue: Number.isInteger(args.issue) && args.issue > 0 ? args.issue : undefined,
    })
    const warn = effective.error ? `\n⚠️ 配置无效，已降级可用层：${effective.error.message}` : ''
    const payload = { ok: gen.ok, kind: gen.kind, text: gen.text + warn }
    for (const key of ['variant', 'blocked', 'tooMixed', 'code']) {
      if (gen[key] !== undefined) payload[key] = gen[key]
    }
    return textResult(payload)
  },
}
