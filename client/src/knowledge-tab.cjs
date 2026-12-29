'use strict'

/** 知识库标签页：统计、检索/权威过滤、条目列表与 Markdown 详情。 */
function createKnowledgeTab(React, deps) {
  const { Ctx, Icon, Badge, Card, Button, Skeleton, ErrorNotice, EmptyState, Markdown, format } = deps
  const h = React.createElement
  const { useState, useEffect, useRef } = React
  const AUTHORITY_FILTERS = [
    ['', 'kb.filter.all'],
    ['official', 'kb.filter.official'],
    ['practice', 'kb.filter.practice'],
    ['mixed', 'kb.filter.mixed'],
  ]

  function authorityTone(authority) {
    if (authority === 'official') return 'info'
    if (authority === 'mixed') return 'purple'
    return 'success'
  }

  function errorMessage(t, err) {
    if (!err) return t('error.unknown')
    if (err.code === 'ui_disabled') return `${t('error.uiDisabled')} ${t('error.disabledHint')}`
    if (err.code === 'network_error' || err.code === 'timeout') return t('error.network')
    return err.message || t('error.network')
  }

  function EntryBadges({ entry, t }) {
    return h('div', { className: 'gitkb-badges' },
      h(Badge, { tone: 'neutral' }, entry.type),
      h(Badge, { tone: authorityTone(entry.authority) }, t(`kb.badge.${entry.authority}`)),
      entry.stale ? h(Badge, { tone: 'warn' }, t('kb.badge.stale')) : null,
      entry.deprecated_by ? h(Badge, { tone: 'danger' }, t('kb.badge.deprecated')) : null,
      entry.layer === 'team' ? h(Badge, { tone: 'purple' }, 'team') : null)
  }

  function getScroller() {
    try {
      if (typeof document === 'undefined') return null
      const panel = document.getElementById('gitkb-panel-knowledge')
      return panel && typeof panel.closest === 'function' ? panel.closest('.gitkb-content') : null
    } catch {
      return null
    }
  }

  function EntryDetail({ entry, body, truncated, endLine, totalLines, loading, error, onBack, onRetry, t, locale }) {
    const bar = h('div', { className: 'gitkb-detail-bar' },
      h(Button, { variant: 'ghost', icon: 'back', onClick: onBack, autoFocus: true }, t('action.back')))
    if (loading) return h('div', { className: 'gitkb-detail' }, bar, h(Skeleton, { rows: 5 }))
    if (error) {
      return h('div', { className: 'gitkb-detail' },
        bar,
        h(ErrorNotice, { message: errorMessage(t, error), onRetry, retryLabel: t('action.retry') }))
    }
    if (!entry) return null
    const sources = Array.isArray(entry.sources) ? entry.sources : []
    const rules = Array.isArray(entry.rule_refs) ? entry.rule_refs : []
    const tags = Array.isArray(entry.tags) ? entry.tags : []
    return h('div', { className: 'gitkb-detail' },
      bar,
      h(Card, { className: 'gitkb-detail-card' },
        h('header', { className: 'gitkb-detail-head' },
          h('div', { className: 'gitkb-detail-kicker' }, h(Icon, { name: 'book', size: 14 }), entry.id),
          h('h2', { className: 'gitkb-detail-title' }, entry.title),
          h(EntryBadges, { entry, t }),
          h('div', { className: 'gitkb-detail-meta' },
            entry.last_reviewed ? h('span', null, t('kb.detail.updated', { date: format.formatDate(entry.last_reviewed, locale) })) : null,
            h('span', null, t('kb.detail.lines', { count: totalLines })))),
        h(Markdown, { text: body }),
        truncated ? h('div', { className: 'gitkb-detail-truncated' },
          h(Icon, { name: 'alert', size: 14 }), t('kb.detail.truncated', { shown: endLine ?? totalLines })) : null,
        (sources.length || rules.length || tags.length)
          ? h('footer', { className: 'gitkb-detail-foot' },
            rules.length ? h('div', { className: 'gitkb-meta-row' },
              h('span', { className: 'gitkb-meta-label' }, t('kb.detail.rules')),
              h('div', { className: 'gitkb-badges' }, rules.map((id) => h('code', { key: id, className: 'gitkb-code-inline' }, id)))) : null,
            tags.length ? h('div', { className: 'gitkb-meta-row' },
              h('span', { className: 'gitkb-meta-label' }, t('kb.detail.tags')),
              h('div', { className: 'gitkb-badges' }, tags.map((tag) => h(Badge, { key: tag, tone: 'neutral' }, tag)))) : null,
            sources.length ? h('div', { className: 'gitkb-meta-row' },
              h('span', { className: 'gitkb-meta-label' }, t('kb.detail.sources')),
              h('div', { className: 'gitkb-source-list' }, sources.map((src, i) => renderSourceLink(src, i, h)))) : null)
          : null))
  }

  function renderSourceLink(src, i, h) {
    const href = format.safeExternalUrl(src)
    if (!href) return null
    return h('a', { key: `${i}-${href}`, href, target: '_blank', rel: 'noopener noreferrer', className: 'gitkb-link gitkb-source-link' },
      h(Icon, { name: 'external', size: 12 }), h('span', null, href.replace(/^https:\/\//, '').slice(0, 72)))
  }

  return function KnowledgeTab({ overview, refreshSignal, openEntryRequest, onOpenEntryHandled }) {
    const { t, locale, api } = React.useContext(Ctx)
    const [query, setQuery] = useState('')
    const [authority, setAuthority] = useState('')
    const [data, setData] = useState(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState(null)
    const [reloadNonce, setReloadNonce] = useState(0)
    const [selectedId, setSelectedId] = useState(null)
    const [detail, setDetail] = useState(null)
    const [detailLoading, setDetailLoading] = useState(false)
    const [detailError, setDetailError] = useState(null)
    const [detailNonce, setDetailNonce] = useState(0)
    const listScrollRef = useRef(0)
    const prevSelectedRef = useRef(null)
    const trimmed = query.trim()

    useEffect(() => {
      const controller = new AbortController()
      const timer = setTimeout(() => {
        setLoading(true)
        setError(null)
        api.searchKb({ q: trimmed, authority, topK: 40, signal: controller.signal })
          .then((res) => { if (!controller.signal.aborted) setData(res) })
          .catch((err) => { if (!controller.signal.aborted && err?.code !== 'aborted') setError(err) })
          .finally(() => { if (!controller.signal.aborted) setLoading(false) })
      }, trimmed ? 220 : 0)
      return () => { clearTimeout(timer); controller.abort() }
    }, [trimmed, authority, reloadNonce, refreshSignal, api])

    useEffect(() => {
      if (!selectedId) { setDetail(null); setDetailError(null); return undefined }
      const controller = new AbortController()
      setDetailLoading(true)
      setDetailError(null)
      api.getEntry({ id: selectedId, signal: controller.signal })
        .then((res) => { if (!controller.signal.aborted) setDetail(res) })
        .catch((err) => { if (!controller.signal.aborted && err?.code !== 'aborted') setDetailError(err) })
        .finally(() => { if (!controller.signal.aborted) setDetailLoading(false) })
      return () => controller.abort()
    }, [selectedId, detailNonce, refreshSignal, api])

    // 反馈/其他标签请求打开指定条目：切到详情并消费请求；同时滚动到顶部。
    useEffect(() => {
      if (!openEntryRequest || !openEntryRequest.id) return
      // 保留上次知识库列表的滚动记忆；跨标签直达详情先滚到顶部，返回时再恢复。
      setDetail(null)
      setDetailError(null)
      setSelectedId(openEntryRequest.id)
      const scroller = getScroller()
      if (scroller) scroller.scrollTop = 0
      if (typeof onOpenEntryHandled === 'function') onOpenEntryHandled()
    }, [openEntryRequest, onOpenEntryHandled])

    // 返回列表时恢复进入详情前的滚动位置。
    useEffect(() => {
      if (selectedId) { prevSelectedRef.current = selectedId; return }
      if (prevSelectedRef.current) {
        const scroller = getScroller()
        if (scroller) scroller.scrollTop = listScrollRef.current
      }
      prevSelectedRef.current = null
    }, [selectedId])

    const openDetail = (id) => {
      const scroller = getScroller()
      if (scroller) listScrollRef.current = scroller.scrollTop
      setDetail(null)
      setDetailError(null)
      setSelectedId(id)
      if (scroller) scroller.scrollTop = 0
    }

    const closeDetail = () => {
      setSelectedId(null)
      setDetail(null)
      setDetailError(null)
    }

    if (selectedId) {
      const detailErr = detailError
      return h(EntryDetail, {
        entry: detail?.entry ?? null,
        body: detail?.body ?? '',
        truncated: Boolean(detail?.truncated),
        endLine: detail?.endLine ?? 0,
        totalLines: detail?.totalLines ?? 0,
        loading: detailLoading,
        error: detailErr,
        onBack: closeDetail,
        onRetry: () => setDetailNonce((n) => n + 1),
        t, locale,
      })
    }

    const kb = overview?.kb
    const hits = Array.isArray(data?.hits) ? data.hits : []
    const mode = data?.mode === 'search' ? 'search' : 'list'

    return h('div', { className: 'gitkb-tab-body' },
      h(Card, { className: 'gitkb-hero' },
        h('div', { className: 'gitkb-hero-main' },
          h('div', { className: 'gitkb-hero-icon' }, h(Icon, { name: 'book', size: 20 })),
          h('div', null,
            h('h2', { className: 'gitkb-section-title' }, t('kb.hero.title')),
            h('p', { className: 'gitkb-section-desc' }, t('kb.hero.desc')))),
        kb && kb.degraded ? h('div', { className: 'gitkb-inline-warn' }, h(Badge, { tone: 'warn' }, t('kb.stat.degraded'))) : null),
      h('div', { className: 'gitkb-stat-grid' },
        h(Card, { className: 'gitkb-stat-card' },
          h('div', { className: 'gitkb-stat-label' }, h(Icon, { name: 'book', size: 14 }), t('kb.stat.entries')),
          h('div', { className: 'gitkb-stat-num' }, kb ? format.formatNumber(kb.entries) : '—'),
          h('div', { className: 'gitkb-stat-sub' }, kb ? `builtin ${kb.layers?.builtin ?? 0} · team ${kb.layers?.team ?? 0}` : ' ')),
        h(Card, { className: 'gitkb-stat-card' },
          h('div', { className: 'gitkb-stat-label' }, h(Icon, { name: 'shield', size: 14 }), t('kb.stat.rules')),
          h('div', { className: 'gitkb-stat-num' }, kb ? format.formatNumber(kb.rules) : '—'),
          h('div', { className: 'gitkb-stat-sub' }, kb ? Object.keys(kb.types ?? {}).map((k) => `${k} ${kb.types[k]}`).join(' · ') : ' ')),
        h(Card, { className: 'gitkb-stat-card' },
          h('div', { className: 'gitkb-stat-label' }, h(Icon, { name: 'clock', size: 14 }), t('kb.stat.stale')),
          h('div', { className: 'gitkb-stat-num' }, kb ? format.formatNumber(kb.stale) : '—'),
          h('div', { className: 'gitkb-stat-sub' }, kb ? `deprecated ${kb.deprecated ?? 0}` : ' '))),
      h(Card, { className: 'gitkb-search-card' },
        h('div', { className: 'gitkb-search-box' },
          h('span', { className: 'gitkb-search-icon' }, h(Icon, { name: 'search', size: 16 })),
          h('input', {
            className: 'gitkb-input', type: 'search', value: query, spellCheck: false,
            placeholder: t('kb.search.placeholder'), 'aria-label': t('kb.search.label'),
            onChange: (e) => setQuery(e.target.value),
          })),
        h('div', { className: 'gitkb-filter-row', role: 'group', 'aria-label': t('kb.filter.label') },
          AUTHORITY_FILTERS.map(([value, labelKey]) => h('button', {
            key: value || 'all', type: 'button',
            className: `gitkb-chip${authority === value ? ' gitkb-chip--active' : ''}`,
            'aria-pressed': authority === value ? 'true' : 'false',
            onClick: () => setAuthority(value),
          }, t(labelKey))))),
      !loading && !error ? h('div', { className: 'gitkb-result-bar', role: 'status', 'aria-live': 'polite' },
        h('span', null, t(mode === 'search' ? 'kb.result.hitCount' : 'kb.result.listCount', { count: hits.length })),
        data?.degraded ? h(Badge, { tone: 'warn' }, t('kb.stat.degraded')) : null) : null,
      error ? h(ErrorNotice, {
        message: errorMessage(t, error),
        onRetry: () => setReloadNonce((n) => n + 1),
        retryLabel: t('action.retry'),
        code: error.code,
      }) : null,
      loading && !data ? h('div', { className: 'gitkb-entry-list' }, [0, 1, 2].map((i) => h(Card, { key: i, className: 'gitkb-entry-card' }, h(Skeleton, { rows: 2 })))) : null,
      loading && data ? h('div', { className: 'gitkb-loading-line', role: 'status' }, t('loading')) : null,
      !loading && !error && hits.length === 0 ? h(EmptyState, { icon: 'search', title: t('empty.kb.title'), desc: data?.note || t('empty.kb.desc') }) : null,
      !error && hits.length > 0 ? h('div', { className: 'gitkb-entry-list' },
        hits.map((entry) => h('article', {
          key: entry.id, className: 'gitkb-entry-card', role: 'button', tabIndex: 0,
          'aria-label': entry.title,
          onClick: () => openDetail(entry.id),
          onKeyDown: (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(entry.id) }
          },
        },
        h('div', { className: 'gitkb-entry-top' },
          h('h3', { className: 'gitkb-entry-title' }, entry.title),
          mode === 'search' && Number.isFinite(Number(entry.score))
            ? h('span', { className: 'gitkb-entry-score' }, t('kb.detail.score', { score: Math.round(Number(entry.score)) }))
            : null),
        h('div', { className: 'gitkb-entry-id' }, entry.id),
        h(EntryBadges, { entry, t }),
        h('p', { className: 'gitkb-entry-snippet' }, entry.snippet),
        (entry.tags?.length || entry.relPath)
          ? h('div', { className: 'gitkb-entry-foot' },
            h('div', { className: 'gitkb-tag-row' }, (entry.tags ?? []).slice(0, 4).map((tag) => h(Badge, { key: tag, tone: 'neutral' }, tag))),
            entry.relPath ? h('span', { className: 'gitkb-entry-path' }, entry.relPath) : null)
          : null))) : null)
  }
}

module.exports = { createKnowledgeTab }
