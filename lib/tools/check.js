/**
 * gitkb_check 工具：单条文本前置校验 + 配置降级提示 + 会话/本地观测。只读。
 * @module lib/tools/check
 */

import { check, TARGETS } from '../check/index.js'
import { loadEffectiveConfig } from '../repo-config.js'
import { resolveCwd } from '../cwd.js'
import { CODES, isError, makeError } from '../errors.js'
import { recordCheckResult } from '../events/index.js'
import { formatCheck } from '../format.js'
import { outputSchema, record, recordInvalid, textResult } from './shared.js'
import { MAX_CHECK_CONTENT_BYTES, byteLength } from '../input-limits.js'

export const checkTool = {
  name: 'gitkb_check',
  description: '前置校验 commit/分支/PR/workflow/敏感信息等（只读）；产物改动后再校验，generate 未改可免。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['target', 'content'],
    properties: {
      target: { type: 'string', enum: TARGETS },
      content: { type: 'string', description: '待校验文本：commit 消息/分支名/PR 标题+正文/workflow YAML/secret 文本等' },
      meta: {
        type: 'object',
        properties: { files: { type: 'integer' }, lines: { type: 'integer' }, filesWarn: { type: 'integer', description: 'PR 文件数阈值' } },
      },
      cwd: { type: 'string', description: '仓库根目录（默认会话目录）' },
    },
  },
  output: outputSchema({
    ok: { type: 'boolean' },
    violations: { type: 'array' },
    code: { type: 'string' },
  }),
  async execute(args, exec = {}, host = {}) {
    if (!args || typeof args.target !== 'string' || typeof args.content !== 'string') {
      recordInvalid(host, 'gitkb_check', '缺少 target 或 content')
      return textResult(makeError(CODES.EMPTY_INPUT, '需要 target 与 content', { fallback: `target 可选：${TARGETS.join(' / ')}；content 为待校验文本`, degraded: false }))
    }
    if (!TARGETS.includes(args.target)) {
      recordInvalid(host, 'gitkb_check', `不支持的校验目标 "${args.target}"`)
      return textResult(makeError(CODES.EMPTY_INPUT, `不支持的校验目标 "${args.target}"`, { fallback: `支持：${TARGETS.join(', ')}`, degraded: false }))
    }
    const bytes = byteLength(args.content)
    if (bytes > MAX_CHECK_CONTENT_BYTES) {
      recordInvalid(host, 'gitkb_check', `content 过大（${bytes} 字节 > ${MAX_CHECK_CONTENT_BYTES} 字节）`, CODES.INPUT_TOO_LARGE)
      return textResult(makeError(CODES.INPUT_TOO_LARGE, `待校验内容过大（${bytes} 字节 > ${MAX_CHECK_CONTENT_BYTES} 字节上限）`, { fallback: '精简要校验文本后重试；workflow 可只校验关键片段', degraded: false }))
    }
    const { config, error } = loadEffectiveConfig(resolveCwd(exec, args), { logger: host.logger })
    const res = check(args.target, args.content, { meta: args.meta, config })
    if (isError(res)) {
      recordInvalid(host, 'gitkb_check', res.message)
      return textResult(res)
    }
    // 校验结论持久化为会话插件记录（FR-HOST-12，ignorable）；无会话时静默降级，只存哈希不存原文
    const ruleIds = (res.violations ?? []).map((v) => v.rule_id)
    await recordCheckResult(exec.agent, {
      target: res.target ?? args.target,
      ok: res.ok,
      ruleIds,
      severityMax: res.severityMax ?? null,
      content: args.content,
    }, host.logger)
    // 本地可观测性（NFR-OBS-01/02）：只记目标/结论/规则 ID，不记 content 原文。
    record(host, 'recordCheck', {
      target: res.target ?? args.target,
      ok: res.ok,
      ruleIds,
      severityMax: res.severityMax ?? null,
      degraded: Boolean(error),
    })
    if (error) record(host, 'recordException', { scope: 'config', code: 'GITKB_2001', message: error.message })
    // 配置坏了不能只写日志：结论可能基于内置默认规则，必须让调用方看见（FR-EDGE-03）。
    const warn = error ? `\n⚠️ 配置无效（用户 Profile 或仓库配置），已降级可用层：${error.message}` : ''
    return textResult({ ...res, configError: error?.message ?? null, text: formatCheck(res, args.content) + warn })
  },
}
