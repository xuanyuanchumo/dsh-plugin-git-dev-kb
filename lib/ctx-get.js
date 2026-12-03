/**
 * Cordis 服务安全访问助手（零依赖）。
 *
 * 官方教训（dsh-plugin-dev-kb postmortem 0001）：未在插件 `inject` 中声明的服务，
 * 绝不能用 `ctx.<name>` 属性读取——上下文代理走「仅向祖先」的 fiber 遍历，经外部
 * traceable shadow 到达时会在根 fiber 抛 `cannot get property "<name>" without inject`。
 * 正确做法是 `ctx.get(name)`：拓扑无关的全局 isolate-store 查找，非活跃后端返回 undefined。
 *
 * 本助手优先 `ctx.get`；为兼容无 get 的离线假 harness，回退到直接属性读取，
 * 并以 try/catch 兜底代理守卫，任何缺失/非活跃服务都安全返回 undefined（绝不抛）。
 * @module lib/ctx-get
 */

/**
 * @param {any} ctx Cordis 上下文（或假 harness）
 * @param {string} name 服务名
 * @returns {any} 服务实例；缺失/非活跃/不可达时 undefined
 */
export function getService(ctx, name) {
  if (!ctx || typeof name !== 'string') return undefined
  let getter
  try {
    getter = ctx.get
  } catch {
    getter = undefined
  }
  if (typeof getter === 'function') {
    try {
      return getter.call(ctx, name)
    } catch {
      return undefined
    }
  }
  try {
    return ctx[name]
  } catch {
    return undefined
  }
}
