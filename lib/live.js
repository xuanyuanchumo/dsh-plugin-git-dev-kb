/**
 * 读取 volatile 配置字段的当前值。
 * 宿主把 `.volatile()` 字段投影成 `{ get() }` 引用（见官方 settings 子系统）；
 * 离线/测试态则是普通值。本助手对两者统一取值，零依赖。
 * @module lib/live
 */

/** @param {any} v @returns {any} */
export const live = (v) => (v && typeof v.get === 'function' ? v.get() : v)
