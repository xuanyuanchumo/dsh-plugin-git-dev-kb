/**
 * 会话注入辅助（官方 core 子系统）：仓库上下文（首次扫描后每会话一次）与后台任务结束摘要。
 * 只经 agent.inject 写入（持久、下一请求可见、不唤醒），agent 已 dispose 时静默降级。
 * @module lib/tools/inject
 */

import { randomUUID } from 'node:crypto'
import { live } from '../live.js'
import { loadEffectiveConfig } from '../repo-config.js'

/** 每会话（每 Agent 对象）只注入一次仓库上下文（FR-HOST-10 幂等）。 */
const injectedAgents = new WeakSet()

/**
 * 首次扫描成功后经 agent.inject 注入仓库上下文。
 * UserMessage.source.kind 自行声明（SessionSourceMap 合并扩展）；agent 已 dispose 时降级跳过。
 */
export function injectRepoContext(exec, host, cwd, res) {
  const agent = exec?.agent
  if (!agent || typeof agent !== 'object' || injectedAgents.has(agent)) return
  if (live(host.config?.context?.enabled) === false) return
  if (typeof agent.inject !== 'function' || !res?.ok) return
  try {
    const effective = loadEffectiveConfig(cwd, { logger: host.logger })
    const disabled = effective.config.check?.disabled ?? []
    const text = [
      '[git-dev-kb 仓库上下文]',
      `flow=${res.flow} target=${res.targetBranch ?? '?'} confidence=${res.confidence ?? 0}`,
      disabled.length ? `生效例外: check.disabled=[${disabled.join(', ')}]` : '生效例外: 无',
      effective.error ? `配置警告: ${effective.error.message}` : null,
      res.note ? `提示: ${res.note}` : null,
      '本上下文由插件注入；仅当分支或 workflow 明显变化且需要最新上下文时再调用 gitkb_repo_scan，无需每轮重扫。',
    ].filter(Boolean).join('\n')
    agent.inject({
      role: 'user',
      id: randomUUID(),
      content: [{ type: 'text', text }],
      source: { kind: 'git-dev-kb', form: 'snapshot' },
    })
    injectedAgents.add(agent)
  } catch {
    host.logger?.warn?.('git-dev-kb: agent.inject 失败（agent 可能已 dispose），跳过上下文注入')
  }
}

/**
 * 后台 job 结束后经 agent.inject 追加结束摘要（FR-HOST-07）：不唤醒，下一请求可见。
 * 失败（agent 已 dispose / 服务缺失）静默降级，不影响 job 结果。
 */
export function injectJobSummary(agent, text) {
  if (!agent || typeof agent.inject !== 'function') return false
  try {
    agent.inject({
      role: 'user',
      id: randomUUID(),
      content: [{ type: 'text', text }],
      source: { kind: 'git-dev-kb-job', form: 'summary' },
    })
    return true
  } catch {
    return false
  }
}
