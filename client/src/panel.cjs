'use strict'

/** 主面板：标题栏、三标签（知识/反馈/GitHub）、刷新与底部信息。 */
function createPanel(React, deps) {
  const { Ctx, Icon, Badge, Button, IconButton, ErrorNotice, createKnowledgeTab, createFeedbackTab, createGithubTab, format } = deps
  const h = React.createElement
  const { useState, useEffect, useRef, useCallback } = React
  const KnowledgeTab = createKnowledgeTab(React, deps)
  const FeedbackTab = createFeedbackTab(React, deps)
  const GitHubTab = createGithubTab(React, deps)
  const TABS = [
    { id: 'knowledge', icon: 'book', labelKey: 'nav.knowledge' },
    { id: 'feedback', icon: 'chat', labelKey: 'nav.feedback' },
    { id: 'github', icon: 'code', labelKey: 'nav.github' },
  ]

  return function GitDevKbPanel({ version: mountVersion, repoUrl }) {
    const { t, locale, api } = React.useContext(Ctx)
    const [tab, setTab] = useState('knowledge')
    const [visited, setVisited] = useState(() => new Set(['knowledge']))
    const [overview, setOverview] = useState(null)
    const [loading, setLoading] = useState(true)
    const [refreshing, setRefreshing] = useState(false)
    const [error, setError] = useState(null)
    const [refreshSignal, setRefreshSignal] = useState(0)
    const [entryRequest, setEntryRequest] = useState(null)
    const ctrlRef = useRef(null)

    const load = useCallback((force) => {
      if (ctrlRef.current) ctrlRef.current.abort()
      const controller = new AbortController()
      ctrlRef.current = controller
      if (force) setRefreshing(true)
      setError(null)
      api.overview({ refresh: force, signal: controller.signal })
        .then((res) => {
          if (controller.signal.aborted) return
          setOverview(res)
          if (force) setRefreshSignal((n) => n + 1)
        })
        .catch((err) => {
          if (controller.signal.aborted || err?.code === 'aborted') return
          setError(err)
        })
        .finally(() => {
          if (controller.signal.aborted) return
          setLoading(false)
          if (force) setRefreshing(false)
        })
    }, [api])

    useEffect(() => {
      load(false)
      return () => { if (ctrlRef.current) ctrlRef.current.abort() }
    }, [load])

    const selectTab = (id) => {
      setTab(id)
      setVisited((prev) => (prev.has(id) ? prev : new Set(prev).add(id)))
    }

    const focusTab = (id) => {
      try {
        if (typeof document === 'undefined') return
        const el = document.getElementById(`gitkb-tab-${id}`)
        if (el && typeof el.focus === 'function') el.focus()
      } catch { /* 无 DOM 或宿主限制时仅切换选中态 */ }
    }

    const onTabKeyDown = (event) => {
      const idx = TABS.findIndex((x) => x.id === tab)
      let nextId = null
      if (event.key === 'ArrowRight') nextId = TABS[(idx + 1) % TABS.length].id
      else if (event.key === 'ArrowLeft') nextId = TABS[(idx - 1 + TABS.length) % TABS.length].id
      else if (event.key === 'Home') nextId = TABS[0].id
      else if (event.key === 'End') nextId = TABS[TABS.length - 1].id
      if (!nextId) return
      event.preventDefault()
      selectTab(nextId)
      focusTab(nextId)
    }

    const openEntryFromFeedback = (id) => {
      if (!id || id === '-') return
      selectTab('knowledge')
      setEntryRequest((prev) => ({ id, seq: (prev?.seq ?? 0) + 1 }))
    }

    const version = overview?.version || mountVersion || ''
    const uiDisabled = error?.code === 'ui_disabled'
    const errorText = error
      ? (uiDisabled
        ? `${t('error.uiDisabled')} ${t('error.disabledHint')}`
        : (error.code === 'network_error' || error.code === 'timeout' ? t('error.network') : (error.message || t('error.network'))))
      : ''
    const safeRepo = format.safeExternalUrl(repoUrl || overview?.github?.url, { githubOnly: true })

    return h('div', { className: 'gitkb-panel' },
      h('header', { className: 'gitkb-header' },
        h('div', { className: 'gitkb-header-brand' },
          h('div', { className: 'gitkb-brand-icon' }, h(Icon, { name: 'book', size: 18 })),
          h('div', { className: 'gitkb-brand-text' },
            h('h1', { className: 'gitkb-title' }, t('app.title')),
            h('p', { className: 'gitkb-subtitle' }, t('app.subtitle')))),
        h('div', { className: 'gitkb-header-actions' },
          version ? h(Badge, { tone: 'neutral' }, `v${version}`) : null,
          h(IconButton, {
            icon: 'refresh', label: t('action.refresh'),
            className: refreshing ? 'gitkb-spin' : '',
            disabled: refreshing,
            'aria-busy': refreshing ? 'true' : 'false',
            onClick: () => load(true),
          }))),
      h('div', { className: 'gitkb-tabbar', role: 'tablist', 'aria-label': t('a11y.tabs'), onKeyDown: onTabKeyDown },
        TABS.map((item) => {
          const selected = tab === item.id
          return h('button', {
            key: item.id, type: 'button', role: 'tab', id: `gitkb-tab-${item.id}`,
            'aria-selected': selected ? 'true' : 'false',
            'aria-controls': `gitkb-panel-${item.id}`,
            tabIndex: selected ? 0 : -1,
            className: `gitkb-tab${selected ? ' gitkb-tab--active' : ''}`,
            onClick: () => selectTab(item.id),
          }, h(Icon, { name: item.icon, size: 16 }), h('span', null, t(item.labelKey)))
        })),
      error && overview ? h('div', { className: 'gitkb-banner gitkb-banner--warn', role: 'alert' },
        h(Icon, { name: 'alert', size: 15 }),
        h('span', null, errorText),
        h(Button, { variant: 'ghost', onClick: () => load(true), icon: 'refresh' }, t('action.retry'))) : null,
      error && !overview && !loading ? h('div', { className: 'gitkb-tab-body' },
        h(ErrorNotice, { title: t('error.title'), message: errorText, onRetry: () => load(false), retryLabel: t('action.retry'), code: error?.code })) : null,
      h('main', { className: 'gitkb-content' },
        visited.has('knowledge') ? h('div', {
          role: 'tabpanel', id: 'gitkb-panel-knowledge', 'aria-labelledby': 'gitkb-tab-knowledge',
          hidden: tab !== 'knowledge', className: 'gitkb-tabpanel',
        }, h(KnowledgeTab, {
          overview, loading, refreshSignal,
          openEntryRequest: entryRequest,
          onOpenEntryHandled: () => setEntryRequest(null),
        })) : null,
        visited.has('feedback') ? h('div', {
          role: 'tabpanel', id: 'gitkb-panel-feedback', 'aria-labelledby': 'gitkb-tab-feedback',
          hidden: tab !== 'feedback', className: 'gitkb-tabpanel',
        }, h(FeedbackTab, {
          overview, loading, error: overview ? null : error, onRetry: () => load(false),
          onOpenEntry: openEntryFromFeedback,
        })) : null,
        visited.has('github') ? h('div', {
          role: 'tabpanel', id: 'gitkb-panel-github', 'aria-labelledby': 'gitkb-tab-github',
          hidden: tab !== 'github', className: 'gitkb-tabpanel',
        }, h(GitHubTab, { overview, refreshSignal })) : null),
      h('footer', { className: 'gitkb-footer' },
        h('span', { className: 'gitkb-footer-note' },
          t('footer.readonly'),
          overview?.generatedAt ? ` · ${t('footer.generated', { time: format.formatDateTime(overview.generatedAt, locale) })}` : ''),
        safeRepo
          ? h('a', { className: 'gitkb-link gitkb-footer-link', href: safeRepo, target: '_blank', rel: 'noopener noreferrer' },
            h(Icon, { name: 'external', size: 12 }), h('span', null, t('nav.github')))
          : null))
  }
}

module.exports = { createPanel }
