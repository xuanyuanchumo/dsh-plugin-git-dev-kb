'use strict'

/** 反馈标签页：本地反馈聚合摘要 + 本地可观测性统计（均来自 Host 只读接口）。 */
function createFeedbackTab(React, deps) {
  const { Ctx, Icon, Badge, Card, Skeleton, ErrorNotice, EmptyState, format } = deps
  const h = React.createElement

  function ObsCard({ obs, t, locale, h }) {
    const gates = obs?.gates ?? {}
    const gateTotal = Number(gates.pass ?? 0) + Number(gates.ask ?? 0) + Number(gates.failOpen ?? 0) + Number(gates.failClosed ?? 0)
    const active = Number(obs?.searches ?? 0) + Number(obs?.checks ?? 0) + gateTotal + Number(obs?.exceptions ?? 0) + Number(obs?.invalidArgs ?? 0) > 0
    return h(Card, { className: 'gitkb-obs-card' },
      h('div', { className: 'gitkb-section-head' },
        h('div', null,
          h('h2', { className: 'gitkb-section-title' }, h(Icon, { name: 'activity', size: 16 }), t('feedback.obs.title')),
          h('p', { className: 'gitkb-section-desc' }, t('feedback.obs.desc', { days: obs?.windowDays ?? 30 }))),
        h(Badge, { tone: obs?.enabled ? 'success' : 'neutral' }, t(obs?.enabled ? 'status.on' : 'status.off'))),
      !obs?.enabled ? h('div', { className: 'gitkb-inline-note' }, t('feedback.obs.off')) : null,
      obs?.enabled && !active ? h('div', { className: 'gitkb-inline-note' }, t('feedback.obs.empty')) : null,
      obs?.enabled && active ? h('div', { className: 'gitkb-obs-grid' },
        h('div', { className: 'gitkb-obs-cell' },
          h('span', { className: 'gitkb-obs-label' }, t('feedback.obs.searches')),
          h('strong', { className: 'gitkb-obs-num' }, format.formatNumber(obs.searches)),
          h('span', { className: 'gitkb-obs-sub' }, t('feedback.obs.emptyStat', { empty: format.formatNumber(obs.emptySearches), hits: format.formatNumber(obs.hits) }))),
        h('div', { className: 'gitkb-obs-cell' },
          h('span', { className: 'gitkb-obs-label' }, t('feedback.obs.checks')),
          h('strong', { className: 'gitkb-obs-num' }, format.formatNumber(obs.checks)),
          h('span', { className: 'gitkb-obs-sub' }, t('feedback.obs.passRate', { rate: format.formatPercent(obs.passRate) }))),
        h('div', { className: 'gitkb-obs-cell' },
          h('span', { className: 'gitkb-obs-label' }, t('feedback.obs.gates')),
          h('strong', { className: 'gitkb-obs-num' }, format.formatNumber(gateTotal)),
          h('span', { className: 'gitkb-obs-sub' }, t('feedback.obs.gateStat', { pass: gates.pass ?? 0, ask: gates.ask ?? 0, failOpen: gates.failOpen ?? 0, failClosed: gates.failClosed ?? 0 }))),
        h('div', { className: 'gitkb-obs-cell' },
          h('span', { className: 'gitkb-obs-label' }, t('feedback.obs.exceptions')),
          h('strong', { className: 'gitkb-obs-num' }, format.formatNumber(obs.exceptions)),
          h('span', { className: 'gitkb-obs-sub' }, t('feedback.obs.degradedStat', { degraded: format.formatNumber(obs.degraded) }))),
        h('div', { className: 'gitkb-obs-cell' },
          h('span', { className: 'gitkb-obs-label' }, t('feedback.obs.invalidArgs')),
          h('strong', { className: 'gitkb-obs-num' }, format.formatNumber(obs.invalidArgs)),
          h('span', { className: 'gitkb-obs-sub' }, t('feedback.obs.updatedStat', { time: format.formatDateTime(obs.updatedAt, locale) })))) : null,
      obs?.enabled && Array.isArray(obs?.topViolations) && obs.topViolations.length
        ? h('div', { className: 'gitkb-obs-top' },
          h('div', { className: 'gitkb-meta-label' }, t('feedback.obs.top')),
          h('div', { className: 'gitkb-badges' }, obs.topViolations.map((item) => h(Badge, { key: item.ruleId, tone: 'warn' },
            `${item.ruleId} × ${item.count}`)))) : null)
  }

  return function FeedbackTab({ overview, loading, error, onRetry, onOpenEntry }) {
    const { t, locale } = React.useContext(Ctx)
    if (!overview && loading) return h(Card, { className: 'gitkb-card-pad' }, h(Skeleton, { rows: 4 }))
    if (!overview && error) {
      return h(ErrorNotice, {
        message: error.code === 'ui_disabled' ? `${t('error.uiDisabled')} ${t('error.disabledHint')}` : (error.message || t('error.network')),
        onRetry, retryLabel: t('action.retry'), code: error.code,
      })
    }
    if (!overview) return null
    const fb = overview.feedback ?? { events: 0, groups: 0, top: [], scannedFiles: 0, unreadable: 0 }
    const groups = Array.isArray(fb.top) ? fb.top : []
    return h('div', { className: 'gitkb-tab-body' },
      h(Card, { className: 'gitkb-hero' },
        h('div', { className: 'gitkb-hero-main' },
          h('div', { className: 'gitkb-hero-icon' }, h(Icon, { name: 'chat', size: 20 })),
          h('div', null,
            h('h2', { className: 'gitkb-section-title' }, t('feedback.hero.title')),
            h('p', { className: 'gitkb-section-desc' }, t('feedback.hero.desc'))))),
      h('div', { className: 'gitkb-stat-grid gitkb-stat-grid--four' },
        h(Card, { className: 'gitkb-stat-card' },
          h('div', { className: 'gitkb-stat-label' }, t('feedback.stat.events')),
          h('div', { className: 'gitkb-stat-num' }, format.formatNumber(fb.events))),
        h(Card, { className: 'gitkb-stat-card' },
          h('div', { className: 'gitkb-stat-label' }, t('feedback.stat.groups')),
          h('div', { className: 'gitkb-stat-num' }, format.formatNumber(fb.groups))),
        h(Card, { className: 'gitkb-stat-card' },
          h('div', { className: 'gitkb-stat-label' }, t('feedback.stat.files')),
          h('div', { className: 'gitkb-stat-num' }, format.formatNumber(fb.scannedFiles))),
        h(Card, { className: 'gitkb-stat-card' },
          h('div', { className: 'gitkb-stat-label' }, t('feedback.stat.unreadable')),
          h('div', { className: 'gitkb-stat-num' }, format.formatNumber(fb.unreadable)))),
      h('div', { className: 'gitkb-result-bar' },
        h('span', null, t('feedback.scanNote', { time: format.formatDateTime(fb.generatedAt, locale) })),
        fb.cached ? h(Badge, { tone: 'neutral' }, t('badge.cached')) : null,
        fb.degraded ? h(Badge, { tone: 'warn' }, t('badge.degraded')) : null,
        fb.truncated ? h(Badge, { tone: 'warn' }, t('feedback.truncated')) : null),
      groups.length === 0
        ? h(EmptyState, { icon: 'chat', title: t('empty.feedback.title'), desc: t('empty.feedback.desc') })
        : h('div', { className: 'gitkb-feedback-list' }, groups.map((g) => h(Card, {
          key: `${g.kind}|${g.entryId}`, className: 'gitkb-feedback-card',
        },
        h('div', { className: 'gitkb-feedback-top' },
          h(Badge, { tone: g.kind === 'wrong-rule' ? 'danger' : g.kind === 'outdated' ? 'warn' : 'info' },
            format.kindLabel(t, g.kind)),
          h('code', { className: 'gitkb-code-inline' }, g.kind),
          h('span', { className: 'gitkb-feedback-count' }, t('feedback.group.count', { count: g.count }))),
        h('div', { className: 'gitkb-feedback-meta' },
          g.entryId && g.entryId !== '-'
            ? (typeof onOpenEntry === 'function'
              ? h('button', {
                type: 'button', className: 'gitkb-entry-link',
                title: t('feedback.group.openEntry'),
                onClick: () => onOpenEntry(g.entryId),
              }, h(Icon, { name: 'book', size: 12 }), h('span', null, t('feedback.group.entry')),
                h('code', { className: 'gitkb-code-inline' }, g.entryId), h(Icon, { name: 'chevronRight', size: 12 }))
              : h('span', null, `${t('feedback.group.entry')}: `, h('code', { className: 'gitkb-code-inline' }, g.entryId)))
            : null,
          g.lastAt ? h('span', null, t('feedback.group.last', { time: format.formatDate(g.lastAt, locale) })) : null,
          g.fileCount ? h('span', null, t('feedback.group.files', { count: g.fileCount })) : null),
        Array.isArray(g.notes) && g.notes.length
          ? h('ul', { className: 'gitkb-note-list' }, g.notes.map((note, i) => h('li', { key: i }, note)))
          : null))),
      h(ObsCard, { obs: overview.observability, t, locale, h }))
  }
}

module.exports = { createFeedbackTab }
