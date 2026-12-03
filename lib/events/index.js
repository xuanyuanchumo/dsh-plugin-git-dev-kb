/**
 * 会话事件：门禁决策、校验结论、用户反馈落为可重建事件（FR-HOST-12 / FR-GV-04）。
 * 官方接缝：`agent.session.append(type, data)`（session 子系统）——自定义 type 经
 * SessionEventMap 合并扩展合法；log-only 事件无需 surface opts；data 必须 JSON 可序列化。
 * 内容只存 SHA-256 前 16 位哈希，不存原文。agent/会话不可用时降级 logger，不抛异常。
 * @module lib/events
 */

import { createHash } from 'node:crypto'
import { getService } from '../ctx-get.js'

/** 本插件声明的会话事件 type（持久、可重建；见 docs/03-详细设计 会话事件节） */
export const EVENT_TYPES = {
  gateDecision: 'git-dev-kb/gate-decision',
  checkResult: 'git-dev-kb/check-result',
  feedback: 'git-dev-kb/feedback',
}

/** 内容哈希：SHA-256 前 16 位，避免原文进会话日志。 @param {string} content */
export function contentHash(content) {
  return createHash('sha256').update(String(content ?? ''), 'utf8').digest('hex').slice(0, 16)
}

/**
 * @param {any} agent ToolRunContext.agent（可能缺失/已 dispose）
 * @param {string} type
 * @param {Record<string, unknown>} data JSON 可序列化
 * @param {any} [logger]
 * @returns {boolean} 是否成功写入会话日志
 */
function append(agent, type, data, logger) {
  try {
    if (typeof agent?.session?.append === 'function') {
      agent.session.append(type, data)
      return true
    }
  } catch {
    // agent 已 dispose / 会话关闭：降级日志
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
export function recordGateDecision(ctx, decision, agent) {
  const logger = getService(ctx, 'logger')
  const payload = { v: 1, ...decision, at: new Date().toISOString() }
  if (!append(agent, EVENT_TYPES.gateDecision, payload, logger)) {
    logger?.info?.(`git-dev-kb gate: ${decision.decision} [${(decision.ruleIds ?? []).join(',')}]`)
  }
}

/**
 * 记录校验结论（FR-HOST-12）：目标、ok、命中规则、最高严重度、内容哈希。
 * @param {any} agent
 * @param {{ target: string, ok: boolean, ruleIds?: string[], severityMax?: string|null, content?: string }} result
 * @param {any} [logger]
 */
export function recordCheckResult(agent, result, logger) {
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
export function recordFeedback(agent, feedback, logger) {
  return append(agent, EVENT_TYPES.feedback, {
    v: 1,
    kind: feedback.kind,
    entryId: feedback.entryId ?? null,
    note: String(feedback.note ?? '').slice(0, 500),
    at: new Date().toISOString(),
  }, logger)
}
