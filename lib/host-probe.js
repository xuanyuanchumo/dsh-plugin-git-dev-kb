/**
 * 宿主能力探测（FR-DSH-11）。
 *
 * 前向兼容策略：**不预言版本，只探测能力**。
 * 去掉 `engines.dsh` 的版本上界之后，宿主升级是否安全不再由版本号断言，而由这里回答：
 * 某个服务被挪走、改名或改签名时，探测把它变成一条**具名降级 + 可见的 `/gitkb-status` 行**，
 * 而不是 apply 期 TypeError 或静默半挂载。
 *
 * 探测只读 `ctx.get`（不触碰未被 inject 的属性，避免 Cordis 守卫），全部 try/catch，
 * 任何服务读取抛错都按「缺失」处理。
 * @module lib/host-probe
 */

import { getService } from './ctx-get.js'

/** 能力名 → 人读说明（顺序即报告顺序，保证输出稳定可 diff）。 */
export const CAPABILITIES = {
  effect: 'ctx.effect（生命周期注册与卸载）',
  on: 'ctx.on（tools/pre-execute 门禁 waterfall）',
  tools: 'ctx.tools.register',
  skills: 'ctx.skills.register',
  commands: 'ctx.commands.register',
  systemPrompt: 'ctx.systemPrompt.section',
  settings: 'ctx.settings.configure',
  subprocess: 'ctx.subprocess（git 优先通道）',
  jobs: 'ctx.jobs（后台审计）',
  logger: 'ctx.logger',
  webServer: 'ctx.webServer.register（客户端面板只读数据接口）',
}

/**
 * 探测宿主能力。
 * @param {any} ctx Cordis 上下文
 * @returns {{ present: Record<string, boolean>, missing: string[], total: number, available: number, text: string }}
 */
export function probeHost(ctx) {
  const read = (name) => {
    try {
      return getService(ctx, name)
    } catch {
      return undefined
    }
  }
  const present = {
    effect: typeof ctx?.effect === 'function',
    on: typeof ctx?.on === 'function',
    tools: typeof read('tools')?.register === 'function',
    skills: typeof read('skills')?.register === 'function',
    commands: typeof read('commands')?.register === 'function',
    systemPrompt: typeof read('systemPrompt')?.section === 'function',
    settings: typeof read('settings')?.configure === 'function',
    subprocess: !!read('subprocess'),
    jobs: !!read('jobs'),
    logger: !!read('logger'),
    webServer: typeof read('webServer')?.register === 'function',
  }
  const keys = Object.keys(CAPABILITIES)
  const missing = keys.filter((key) => !present[key])
  return {
    present,
    missing,
    total: keys.length,
    available: keys.length - missing.length,
    text: `caps=${keys.length - missing.length}/${keys.length}${missing.length ? ` missing=${missing.join(',')}` : ''}`,
  }
}

/** 最近一次挂载时的探测结果（供 /gitkb-status 展示）。 */
let LAST = null

/** @param {object|null} info */
export function setHostProbe(info) {
  LAST = info ?? null
}

/** @returns {object|null} */
export function readHostProbe() {
  return LAST
}

/**
 * `ctx.effect` 缺失时的兜底：立即执行一次注册，卸载无 disposer。
 * 语义与 Cordis effect 一致（注册在 `fn` 内完成），但生命周期不受管理，调用方应写 WARN。
 * @param {any} ctx
 */
export function safeEffect(ctx) {
  if (typeof ctx?.effect === 'function') return (fn, label) => ctx.effect(fn, label)
  return (fn) => {
    try {
      return fn()
    } catch {
      return undefined
    }
  }
}

/**
 * 单个注册点失败（宿主 API 变更）不应拖垮整个插件：记 WARN、继续注册下一个面。
 * @param {() => any} fn
 * @param {string} label
 * @param {{ warn?: (m: string) => void }} [logger]
 */
export function safeRegister(fn, label, logger) {
  try {
    return fn()
  } catch (err) {
    logger?.warn?.(`git-dev-kb: ${label} 注册失败（宿主 API 可能已变更）：${err instanceof Error ? err.message : String(err)}`)
    return undefined
  }
}
