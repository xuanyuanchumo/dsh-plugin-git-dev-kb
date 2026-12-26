/**
 * gitkb_feedback 工具：校验反馈类型/说明长度并写入 ignorable 会话插件记录（无会话时降级日志）。
 * @module lib/tools/feedback
 */

import { CODES, makeError } from '../errors.js'
import { recordFeedback } from '../events/index.js'
import { FEEDBACK_KINDS, outputSchema, recordInvalid, textResult } from './shared.js'
import { MAX_FEEDBACK_NOTE_CHARS } from '../input-limits.js'

export const feedbackTool = {
  name: 'gitkb_feedback',
  description: '登记知识库反馈（召回不准/过期/误判）；仅用户要求或确认误判/过期时调用一次。只读。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['kind'],
    properties: {
      kind: { type: 'string', enum: FEEDBACK_KINDS, description: '反馈类型' },
      entry_id: { type: 'string', description: '相关条目 id' },
      note: { type: 'string', description: '补充说明（≤500 字）' },
    },
  },
  output: outputSchema({
    ok: { type: 'boolean' },
    persisted: { type: 'boolean' },
    code: { type: 'string' },
  }),
  async execute(args, exec = {}, host = {}) {
    if (!args || typeof args.kind !== 'string') {
      recordInvalid(host, 'gitkb_feedback', '缺少 kind')
      return textResult(makeError(CODES.EMPTY_INPUT, '需要 kind（反馈类型）', { fallback: `可选：${FEEDBACK_KINDS.join(' / ')}`, degraded: false }))
    }
    if (!FEEDBACK_KINDS.includes(args.kind)) {
      recordInvalid(host, 'gitkb_feedback', `未知反馈类型 "${args.kind}"`)
      return textResult(makeError(CODES.EMPTY_INPUT, `未知反馈类型 "${args.kind}"`, { fallback: `可选：${FEEDBACK_KINDS.join(' / ')}`, degraded: false }))
    }
    if (args.entry_id !== undefined && args.entry_id !== null && typeof args.entry_id !== 'string') {
      recordInvalid(host, 'gitkb_feedback', 'entry_id 必须是字符串')
      return textResult(makeError(CODES.EMPTY_INPUT, 'entry_id 必须是字符串', { fallback: '省略 entry_id 或提供条目 id', degraded: false }))
    }
    if (args.note !== undefined && args.note !== null && typeof args.note !== 'string') {
      recordInvalid(host, 'gitkb_feedback', 'note 必须是字符串')
      return textResult(makeError(CODES.EMPTY_INPUT, 'note 必须是字符串', { fallback: '省略 note 或提供 ≤500 字说明', degraded: false }))
    }
    if (typeof args.note === 'string' && args.note.length > MAX_FEEDBACK_NOTE_CHARS) {
      recordInvalid(host, 'gitkb_feedback', `note 过长（${args.note.length} 字 > ${MAX_FEEDBACK_NOTE_CHARS}）`, CODES.INPUT_TOO_LARGE)
      return textResult(makeError(CODES.INPUT_TOO_LARGE, `note 过长（${args.note.length} 字 > ${MAX_FEEDBACK_NOTE_CHARS} 字上限）`, { fallback: '精简到 500 字以内后重试', degraded: false }))
    }
    const persisted = await recordFeedback(exec.agent, { kind: args.kind, entryId: args.entry_id, note: args.note }, host.logger)
    return textResult({
      ok: true,
      persisted,
      text: persisted
        ? '反馈已写入会话日志（plugin:git-dev-kb/feedback，ignorable 插件记录），可从会话事件重建并聚合修订。'
        : '反馈已记日志（当前无会话上下文，未持久化）。',
    })
  },
}
