/**
 * 会话事件：门禁决策、注入来源、用户反馈落为可重建事件。
 * 工具结果与命令执行由宿主自动记录，本模块只补非工具路径（需求 7.8）。
 * 宿主无事件扩展点时降级为本地日志。
 * @module lib/events
 */

/**
 * 记录一次门禁决策（只记决策，不记原文）。
 * @param {any} ctx
 * @param {{ target: string, decision: string, ruleIds: string[], severityMax: string, contentHash: string }} decision
 */
export function recordGateDecision(ctx, decision) {
  const event = { v: 1, kind: 'git-dev-kb/gate-decision', ...decision }
  if (ctx?.session?.append) {
    try {
      ctx.session.append(event)
      return
    } catch {
      // 降级到日志
    }
  }
  ctx?.logger?.info?.(`git-dev-kb gate: ${decision.decision} [${decision.ruleIds.join(',')}]`)
}
