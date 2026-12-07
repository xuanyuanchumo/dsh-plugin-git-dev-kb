/**
 * 会话事件：门禁决策、校验结论、用户反馈落为可重建的「插件记录」（FR-HOST-12 / FR-GV-04）。
 *
 * 官方正确接缝（实测宿主源码核实）：`appendPluginRecord(session, type, data)`（来自
 * `@deepseek-ai/dsh-session`）在 `plugin:` 命名空间追加一条 **`ignorable: true`** 的事件。
 * 绝不能用裸 `session.append(customType, data)`——非 surface 事件的公开 append 不接受
 * ignorable 参数，写出的自定义类型默认 required，会让不认识该类型（未装本插件）的 harness
 * **拒绝加载整个会话历史**（`unknown to this harness and not marked ignorable`）。
 *
 * 记录类型用 `plugin:git-dev-kb/*`（符合 PluginRecordType 文法）；内容只存 SHA-256 前 16 位
 * 哈希，不存原文。宿主包不可用（离线/CLI）或会话已 dispose 时降级 logger，不抛异常。
 * @module lib/events
 */

import { createHash } from 'node:crypto'
import { getService } from '../ctx-get.js'

/** 本插件的插件记录类型（plugin: 命名空间，ignorable；见 docs/03-详细设计 会话事件节） */
export const EVENT_TYPES = {
  gateDecision: 'plugin:git-dev-kb/gate-decision',
  checkResult: 'plugin:git-dev-kb/check-result',
  feedback: 'plugin:git-dev-kb/feedback',
}

/** 内容哈希：SHA-256 前 16 位，避免原文进会话日志。 @param {string} content */
export function contentHash(content) {
  return createHash('sha256').update(String(content ?? ''), 'utf8').digest('hex').slice(0, 16)
}

// 懒加载宿主 appendPluginRecord：undefined=未加载，null=不可用（离线），function=可用。
// 动态 import 使本模块离线可导入（宿主包缺失时降级 logger，绝不写裸 session.append）。
let _appendPluginRecord
async function loadAppendPluginRecord() {
  if (_appendPluginRecord !== undefined) return _appendPluginRecord
  try {
    _appendPluginRecord = (await import('@deepseek-ai/dsh-session')).appendPluginRecord
  } catch {
    _appendPluginRecord = null
  }
  return _appendPluginRecord
}

/**
 * @param {any} agent ToolRunContext.agent（可能缺失/已 dispose）
 * @param {string} type plugin: 记录类型
 * @param {Record<string, unknown>} data JSON 可序列化
 * @param {any} [logger]
 * @returns {Promise<boolean>} 是否成功写入会话日志
 */
async function append(agent, type, data, logger) {
  try {
    const appendPluginRecord = await loadAppendPluginRecord()
    if (typeof appendPluginRecord === 'function' && agent?.session) {
      appendPluginRecord(agent.session, type, data) // 官方：写 ignorable:true 的 plugin: 记录
      return true
    }
  } catch {
    // 宿主包不可用 / agent 已 dispose / 会话关闭：降级日志
  }
  logger?.info?.(`git-dev-kb: 会话不可用，事件仅记日志 ${type}`)
  return false
}

/**
 * 记录一次门禁决策（只记决策与哈希，不记原文）。
 * @param {any} ctx 仅用于 logger 降级
 * @param {{ target: string, decision: string, ruleIds: string[], severityMax: string, contentHash: string }} decision
 * @param {any} [agent] exec.agent（官方会话接缝的持有者）
 */
export async function recordGateDecision(ctx, decision, agent) {
  const logger = getService(ctx, 'logger')
  const payload = { v: 1, ...decision, at: new Date().toISOString() }
  if (!(await append(agent, EVENT_TYPES.gateDecision, payload, logger))) {
    logger?.info?.(`git-dev-kb gate: ${decision.decision} [${(decision.ruleIds ?? []).join(',')}]`)
  }
}

/**
 * 记录校验结论（FR-HOST-12）：目标、ok、命中规则、最高严重度、内容哈希。
 * @param {any} agent
 * @param {{ target: string, ok: boolean, ruleIds?: string[], severityMax?: string|null, content?: string }} result
 * @param {any} [logger]
 */
export async function recordCheckResult(agent, result, logger) {
  return append(agent, EVENT_TYPES.checkResult, {
    v: 1,
    target: result.target,
    ok: result.ok,
    ruleIds: result.ruleIds ?? [],
    severityMax: result.severityMax ?? null,
    contentHash: contentHash(result.content),
    at: new Date().toISOString(),
  }, logger)
}

/**
 * 记录用户/Agent 反馈（FR-GV-04）：召回不准 / 内容过期 / 规则误判，持久可重建。
 * @param {any} agent
 * @param {{ kind: string, entryId?: string, note?: string }} feedback
 * @param {any} [logger]
 */
export async function recordFeedback(agent, feedback, logger) {
  return append(agent, EVENT_TYPES.feedback, {
    v: 1,
    kind: feedback.kind,
    entryId: feedback.entryId ?? null,
    note: String(feedback.note ?? '').slice(0, 500),
    at: new Date().toISOString(),
  }, logger)
}
