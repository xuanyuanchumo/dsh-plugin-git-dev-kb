/**
 * 提交门禁：`tools/pre-execute` waterfall 监听器工厂。
 *
 * 契约（DSH tools.md「Pre-dispatch decision」）：
 *   - 监听器签名 `(exec, next) => PreToolDecision`；
 *   - 返回 `next()` 取默认决策（allow）；任何分支都必须委托，否则短路全平台策略；
 *   - 违规走 `{ kind: 'ask' }`，由宿主 `ctx.approval` 发起一次性审批：
 *     仅 `allowed-once` 才执行，缺失审批通道/被拒/取消自动转 deny；
 *   - 门禁自身异常按 `failMode`（默认 open）处理，不把插件故障升级为平台故障。
 *
 * 本模块只读：不写文件、不改暂存区、不执行任何命令。
 * @module lib/gate
 */

import { createHash } from 'node:crypto'
import { detectWriteIntent } from './intent.js'
import { check } from '../check/index.js'
import { CODES } from '../errors.js'
import { live } from '../live.js'

const GATE_NAME = 'GitDevKbGateError'

/**
 * @param {{ enabled?: boolean, failMode?: 'open'|'closed', timeoutMs?: number, minSeverity?: 'error'|'warn', targets?: string[] }} config
 *   布尔/数值字段可为宿主 volatile 引用（{get()}），经 live() 每次判定取当前值（保存即生效）。
 * @param {{ logger?: any, onDecision?: (d: object, agent?: any) => void, now?: () => number, check?: Function,
 *   resolveConfig?: (exec: any) => object }} [deps]
 *   resolveConfig 按本次调用的会话 cwd 解析仓库级门禁配置（桌面端进程 cwd 不是用户工作区，不能只在 apply 时读一次）。
 * @returns {(exec: any, next: () => Promise<any>) => Promise<any>}
 */
export function createGate(config = {}, deps = {}) {
  const logger = deps.logger
  const emit = deps.onDecision
  const runCheck = typeof deps.check === 'function' ? deps.check : check

  return async function gate(exec, next) {
    let cfg = config
    if (typeof deps.resolveConfig === 'function') {
      try {
        cfg = deps.resolveConfig(exec) ?? config
      } catch {
        cfg = config // 仓库配置解析失败时退回插件级配置，不阻断调用
      }
    }
    // volatile 字段每次判定取当前值；普通值原样返回。
    const enabled = live(cfg.enabled) === true
    const failMode = live(cfg.failMode) === 'closed' ? 'closed' : 'open'
    const timeoutMs = Number.isFinite(live(cfg.timeoutMs)) ? live(cfg.timeoutMs) : 80
    const minSeverity = live(cfg.minSeverity) === 'warn' ? 'warn' : 'error'
    const targets = live(cfg.targets)

    // 默认关闭：唯一职责是委托，绝不改变宿主默认行为。
    if (!enabled) return next()

    let intent
    try {
      intent = detectWriteIntent(exec)
    } catch {
      return next() // 意图识别失败不影响正常调用
    }
    if (!intent || !intent.content) return next()

    // 按命令类型开关（FR-HOST-04）：不在 targets 白名单内的类型直接放行。
    if (Array.isArray(targets) && !targets.includes(intent.target)) return next()

    let result
    try {
      result = await withTimeout(() => runCheck(intent.target, intent.content, exec), timeoutMs)
    } catch {
      logger?.warn?.(`git-dev-kb: 门禁校验超时/异常，按 fail-${failMode} 处理（${CODES.GATE_INTERNAL}）`)
      emit?.({ target: intent.target, decision: `fail-${failMode}`, ruleIds: [], severityMax: 'none', contentHash: hash(intent.content) }, exec?.agent)
      if (failMode === 'closed') return deny('门禁校验异常，且配置为 fail-closed（GITKB_6001）', CODES.GATE_INTERNAL)
      return next()
    }

    const violations = Array.isArray(result?.violations) ? result.violations : []
    const hit = violations.filter((v) => severityRank(v.severity) >= severityRank(minSeverity))
    if (hit.length === 0) {
      emit?.({ target: intent.target, decision: 'pass', ruleIds: [], severityMax: maxSeverity(violations), contentHash: hash(intent.content) }, exec?.agent)
      return next()
    }

    const summary = hit.map((v) => `[${v.rule_id}] ${v.message} → ${v.fix_hint}`).join('\n')
    emit?.({
      target: intent.target,
      decision: 'ask',
      ruleIds: hit.map((v) => v.rule_id),
      severityMax: maxSeverity(hit),
      contentHash: hash(intent.content),
    }, exec?.agent)

    // 官方接缝：ask 由宿主审批服务解析；无审批能力时框架自动 deny（APPROVAL_UNAVAILABLE）。
    return {
      kind: 'ask',
      reason: `团队 Git 规范校验未通过：\n${summary}`,
      displayReason: {
        en: 'Team Git conventions were violated. Approve once to proceed anyway?',
        zh: '团队 Git 规范校验未通过，是否仅本次放行？',
      },
    }
  }

  /** 违规转拒绝，带结构化错误身份（name 必填，见 ToolErrorInfo）。 */
  function deny(reason, code = 'GITKB_GATE') {
    return { kind: 'deny', reason, info: { name: GATE_NAME, code, reason } }
  }
}

/** severity 排序：error 最高。未知值按 info。 */
function severityRank(s) {
  return s === 'error' ? 3 : s === 'warn' ? 2 : s === 'info' ? 1 : 0
}

function maxSeverity(violations) {
  let best = 'none'
  for (const v of violations ?? []) if (severityRank(v.severity) > severityRank(best)) best = v.severity
  return best
}

/** 只记录内容摘要，不落原文（隐私与日志体积）。 */
function hash(text) {
  return createHash('sha256').update(String(text)).digest('hex').slice(0, 16)
}

function withTimeout(fn, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms)
    Promise.resolve()
      .then(fn)
      .then((v) => { clearTimeout(timer); resolve(v) })
      .catch((e) => { clearTimeout(timer); reject(e) })
  })
}
