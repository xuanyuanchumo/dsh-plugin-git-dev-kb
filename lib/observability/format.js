/**
 * 可观测性文本渲染：斜杠命令与 CLI 报表共用同一套口径，避免两处文案漂移。
 * @module lib/observability/format
 */

/** 比例 → 百分比（一位小数）。 @param {number} ratio */
export function formatRatio(ratio) {
  const n = Number.isFinite(ratio) ? ratio : 0
  return `${(n * 100).toFixed(1)}%`
}

/** 单行统计摘要（/gitkb-observability status 与 /gitkb-status 共用）。 */
export function formatStatsLine(stats) {
  const top = (stats.topViolations ?? []).slice(0, 5).map((v) => `${v.ruleId}×${v.count}`).join(' / ') || '无'
  return [
    `检索 ${stats.searches} 次（空命中 ${stats.emptySearches ?? 0} 次）`,
    `校验通过率 ${formatRatio(stats.passRate)}（${stats.checksPassed}/${stats.checks}）`,
    `stale 命中占比 ${formatRatio(stats.staleHitRatio)}（${stats.staleHits}/${stats.hits}）`,
    `降级 ${stats.degraded} 次 · 非法参数 ${stats.invalidArgs ?? 0} 次`,
    `高频违规 ${top}`,
  ].join(' · ')
}

/** `/gitkb-observability status` 与 `obs:report` 头部。 */
export function formatStatus(status) {
  if (!status.enabled) {
    return [
      'observability: off（未采集；关闭后不保留任何本地日志与统计数据）',
      `dir: ${status.dir}`,
      `retentionDays: ${status.retentionDays}`,
    ].join('\n')
  }
  return [
    'observability: on',
    `dir: ${status.dir}`,
    `retentionDays: ${status.retentionDays}（留存 ${status.retentionDays} 天，UTC 日切分）`,
    `logFiles: ${status.logFiles} 个（${status.logBytes} 字节）`,
    `stats: ${formatStatsLine(status.stats)}`,
  ].join('\n')
}

/** `/gitkb-observability stats` 与 `obs:report` 详细统计。 */
export function formatStatsReport(status) {
  if (!status.enabled) return formatStatus(status)
  const s = status.stats
  const top = s.violations.length
    ? s.violations.slice(0, 10).map((v) => `${v.ruleId}×${v.count}`).join('、')
    : '无'
  const span = s.since ? `${s.since} ~ ${s.until}（${s.activeDays} 个活跃日）` : '暂无数据'
  return [
    `observability: on（留存窗口 ${s.windowDays} 天；${span}）`,
    `dir: ${status.dir}`,
    `日志文件: ${status.logFiles} 个（${status.logBytes} 字节）`,
    `检索: ${s.searches} 次，空命中 ${s.emptySearches ?? 0} 次，命中 ${s.hits} 条（stale ${s.staleHits} 条，占 ${formatRatio(s.staleHitRatio)}；已废弃 ${s.deprecatedHits} 条）`,
    `校验: ${s.checks} 次，通过 ${s.checksPassed} 次（通过率 ${formatRatio(s.passRate)}）`,
    `降级/异常: 降级 ${s.degraded} 次，异常事件 ${s.exceptions} 次，非法参数 ${s.invalidArgs ?? 0} 次`,
    `门禁决策: pass ${s.gates.pass} / ask ${s.gates.ask} / fail-open ${s.gates.failOpen} / fail-closed ${s.gates.failClosed}`,
    `高频违规: ${top}`,
    '口径：stale 命中占比 = stale 命中条数 / 总命中条数；通过率 = ok=true 的校验次数 / 校验总次数；全部统计仅本地存储、默认不上报。',
  ].join('\n')
}
