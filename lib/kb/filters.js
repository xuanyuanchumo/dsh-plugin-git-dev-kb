/**
 * 检索过滤条件：白名单、归一化校验与条目匹配（纯函数、无 IO）。
 * 工具 schema 与运行时校验共用 FILTER_VALUES，避免两处漂移。
 * @module lib/kb/filters
 */

/** 过滤字段合法值（与 kb/meta 的 frontmatter 口径一致）。 */
export const FILTER_VALUES = Object.freeze({
  flow: Object.freeze(['gitflow', 'github-flow', 'trunk', 'any']),
  stage: Object.freeze(['branch', 'ci', 'commit', 'merge', 'pr', 'release', 'review', 'any']),
  ci_platform: Object.freeze(['github', 'github-actions', 'any']),
  tool: Object.freeze(['git', 'gh', 'github', 'npm', 'any']),
  authority: Object.freeze(['official', 'practice', 'mixed', 'any']),
})
export const FILTER_KEYS = Object.freeze(Object.keys(FILTER_VALUES))

/**
 * 校验并归一化过滤条件：大小写不敏感、下划线归一为连字符；未知键或非法值返回可修正提示。
 * 避免非法过滤静默退化为无过滤结果或任意条目。
 * @param {unknown} filters
 * @returns {{ ok: true, filters: object } | { ok: false, message: string, fallback: string }}
 */
export function validateFilters(filters) {
  if (filters === undefined || filters === null) return { ok: true, filters: {} }
  if (typeof filters !== 'object' || Array.isArray(filters)) {
    return { ok: false, message: 'filters 必须是对象', fallback: `可用键：${FILTER_KEYS.join(' / ')}` }
  }
  const normalized = {}
  for (const [key, raw] of Object.entries(filters)) {
    if (!Object.hasOwn(FILTER_VALUES, key)) {
      return { ok: false, message: `未知过滤条件 "${key}"`, fallback: `可用键：${FILTER_KEYS.join(' / ')}` }
    }
    if (raw === undefined || raw === null || raw === '') continue
    if (typeof raw !== 'string') {
      return { ok: false, message: `过滤条件 ${key} 必须是字符串`, fallback: `可选：${FILTER_VALUES[key].join(' / ')}` }
    }
    const value = raw.trim().toLowerCase().replaceAll('_', '-')
    if (value === '' || value === 'any') continue
    if (!FILTER_VALUES[key].includes(value)) {
      return { ok: false, message: `无效过滤条件 ${key}="${raw}"`, fallback: `可选：${FILTER_VALUES[key].join(' / ')}` }
    }
    normalized[key] = value
  }
  return { ok: true, filters: normalized }
}

/** 条目是否满足归一化后的过滤条件（空值/any 表示不过滤）。 */
export function matchFilters(entry, filters) {
  const authority = filters?.authority
  if (authority && authority !== 'any' && (entry.authority ?? 'practice') !== authority) return false
  for (const key of ['flow', 'stage', 'tool', 'ci_platform']) {
    const want = filters?.[key]
    if (!want || want === 'any') continue
    const have = entry[key] ?? []
    if (have.includes('any')) continue
    if (!have.includes(want)) return false
  }
  return true
}
