'use strict'

/** GitHub 标签页：仓库概览、最新 Release 与最近提交；只展示 Host 规整后的公开数据。 */
function createGithubTab(React, deps) {
  const { Ctx, Icon, Badge, Card, Button, Skeleton, ErrorNotice, format } = deps
  const h = React.createElement
  const { useState, useEffect, useRef } = React

  function GithubLink({ href, children, icon = 'external', className = 'gitkb-btn gitkb-btn--secondary' }) {
    const safe = format.safeExternalUrl(href, { githubOnly: true })
    if (!safe) return null
    return h('a', { className, href: safe, target: '_blank', rel: 'noopener noreferrer' },
      h(Icon, { name: icon, size: 15 }), h('span', null, children))
  }

  function errorText(t, err) {
    if (!err) return t('github.offline')
    if (err.code === 'github_rate_limited' || err.code === 'github_timeout' || err.code === 'github_unreachable' || err.code === 'github_not_found') {
      return err.message || t('github.offline')
    }
    return err.message || t('github.offline')
  }

  function RepoStats({ repo, t, h, Icon, format }) {
    const stats = [
      ['star', 'github.stat.stars', repo.stars],
      ['fork', 'github.stat.forks', repo.forks],
      ['issue', 'github.stat.issues', repo.openIssues],
      ['activity', 'github.stat.watchers', repo.watchers],
    ]
    return h('div', { className: 'gitkb-stat-grid gitkb-stat-grid--four' }, stats.map(([icon, key, value]) => h(Card, {
      key, className: 'gitkb-stat-card',
    },
    h('div', { className: 'gitkb-stat-label' }, h(Icon, { name: icon, size: 14 }), t(key)),
    h('div', { className: 'gitkb-stat-num' }, format.formatNumber(value)))))
  }

  function RepoMeta({ repo, t, h, Icon, Badge, format, locale }) {
    const topics = Array.isArray(repo.topics) ? repo.topics : []
    const rows = [
      [t('github.meta.branch'), repo.defaultBranch || '—'],
      [t('github.meta.language'), repo.language || '—'],
      [t('github.meta.license'), repo.license || '—'],
      [t('github.meta.updated'), repo.pushedAt || repo.updatedAt ? format.formatDate(repo.pushedAt || repo.updatedAt, locale) : '—'],
    ]
    return h(Card, { className: 'gitkb-repo-meta' },
      h('div', { className: 'gitkb-meta-grid' }, rows.map(([label, value]) => h('div', { key: label, className: 'gitkb-meta-cell' },
        h('span', { className: 'gitkb-meta-label' }, label),
        h('span', { className: 'gitkb-meta-value' }, value)))),
      topics.length ? h('div', { className: 'gitkb-meta-row' },
        h('span', { className: 'gitkb-meta-label' }, t('github.meta.topics')),
        h('div', { className: 'gitkb-badges' }, topics.map((topic) => h(Badge, { key: topic, tone: 'neutral' }, topic)))) : null)
  }

  function ReleasesCard({ releases, latestTag, t, h, Icon, Badge, Card, format, locale }) {
    const list = Array.isArray(releases) ? releases : []
    return h(Card, { className: 'gitkb-side-card' },
      h('h3', { className: 'gitkb-card-title' }, h(Icon, { name: 'tag', size: 16 }), t('github.release.title')),
      list.length === 0 ? h('div', { className: 'gitkb-inline-note' }, t('github.release.none')) : null,
      h('div', { className: 'gitkb-release-list' }, list.map((rel) => {
        const isLatest = !rel.prerelease && Boolean(latestTag) && rel.tag === latestTag
        return h('div', { key: rel.tag, className: 'gitkb-release-item' },
          h('div', { className: 'gitkb-release-head' },
            h('strong', { className: 'gitkb-release-tag' }, rel.tag),
            rel.prerelease ? h(Badge, { tone: 'warn' }, t('github.release.prerelease')) : null,
            isLatest ? h(Badge, { tone: 'success' }, 'latest') : null),
          h('div', { className: 'gitkb-release-name' }, rel.name),
          h('div', { className: 'gitkb-release-foot' },
            h('span', null, format.formatDate(rel.publishedAt, locale)),
            h(GithubLinkRow, { href: rel.htmlUrl, t, h, Icon })))
      })))
  }

  function GithubLinkRow({ href, t, h, Icon }) {
    const safe = format.safeExternalUrl(href, { githubOnly: true })
    if (!safe) return null
    return h('a', { href: safe, target: '_blank', rel: 'noopener noreferrer', className: 'gitkb-link gitkb-small-link' },
      h(Icon, { name: 'external', size: 12 }), h('span', null, t('action.open')))
  }

  function CommitsCard({ commits, t, h, Icon, Card, format, locale }) {
    const list = Array.isArray(commits) ? commits : []
    return h(Card, { className: 'gitkb-side-card' },
      h('h3', { className: 'gitkb-card-title' }, h(Icon, { name: 'commit', size: 16 }), t('github.commits.title')),
      list.length === 0 ? h('div', { className: 'gitkb-inline-note' }, t('github.commits.none')) : null,
      h('ul', { className: 'gitkb-commit-list' }, list.map((c) => h('li', { key: c.shaShort + c.date, className: 'gitkb-commit-item' },
        h('div', { className: 'gitkb-commit-top' },
          h('code', { className: 'gitkb-code-inline' }, c.shaShort),
          h('span', { className: 'gitkb-commit-author' }, c.author),
          h('span', { className: 'gitkb-commit-date' }, format.formatDate(c.date, locale))),
        h('div', { className: 'gitkb-commit-msg' }, c.message),
        h(GithubLinkRow, { href: c.htmlUrl, t, h, Icon })))))
  }

  return function GitHubTab({ overview, refreshSignal }) {
    const { t, locale, api } = React.useContext(Ctx)
    const [data, setData] = useState(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState(null)
    const [nonce, setNonce] = useState(0)
    const lastSignal = useRef(refreshSignal)

    useEffect(() => {
      const changed = lastSignal.current !== refreshSignal
      lastSignal.current = refreshSignal
      const force = changed || nonce > 0
      const controller = new AbortController()
      setLoading(true)
      setError(null)
      api.github({ refresh: force, signal: controller.signal })
        .then((res) => { if (!controller.signal.aborted) setData(res) })
        .catch((err) => { if (!controller.signal.aborted && err?.code !== 'aborted') setError(err) })
        .finally(() => { if (!controller.signal.aborted) setLoading(false) })
      return () => controller.abort()
    }, [refreshSignal, nonce, api])

    if (loading && !data) {
      return h('div', { className: 'gitkb-tab-body' }, h(Card, { className: 'gitkb-card-pad' }, h(Skeleton, { rows: 4 })))
    }
    if (error && !data) {
      return h('div', { className: 'gitkb-tab-body' },
        h(ErrorNotice, {
          title: t('error.title'),
          message: error.code === 'ui_disabled' ? `${t('error.uiDisabled')} ${t('error.disabledHint')}` : (error.message || t('error.network')),
          onRetry: () => setNonce((n) => n + 1), retryLabel: t('action.retry'), code: error.code,
        }))
    }
    if (!data) return null
    const repoName = data.repo || overview?.github?.repo || ''
    const repoUrl = data.repoUrl || overview?.github?.url || ''
    if (data.enabled === false) {
      return h('div', { className: 'gitkb-tab-body' },
        h(Card, { className: 'gitkb-hero' },
          h('div', { className: 'gitkb-hero-main' },
            h('div', { className: 'gitkb-hero-icon' }, h(Icon, { name: 'code', size: 20 })),
            h('div', null,
              h('h2', { className: 'gitkb-section-title' }, t('github.hero.title')),
              h('p', { className: 'gitkb-section-desc' }, t('github.disabled'))))),
        h('div', { className: 'gitkb-repo-actions' },
          h(GithubLink, { href: repoUrl }, t('action.openGithub'))))
    }
    if (!data.available) {
      const reason = errorText(t, data.error) || t('github.offline')
      return h('div', { className: 'gitkb-tab-body' },
        h(Card, { className: 'gitkb-hero' },
          h('div', { className: 'gitkb-hero-main' },
            h('div', { className: 'gitkb-hero-icon' }, h(Icon, { name: 'code', size: 20 })),
            h('div', null,
              h('h2', { className: 'gitkb-section-title' }, repoName || t('github.hero.title')),
              h('p', { className: 'gitkb-section-desc' }, t('github.hero.desc'))))),
        h(Card, { className: 'gitkb-offline-card' },
          h(Icon, { name: 'alert', size: 18 }),
          h('div', { className: 'gitkb-offline-body' },
            h('strong', null, t('github.offline')),
            h('p', null, reason, data.error?.code ? h('code', { className: 'gitkb-code-inline' }, data.error.code) : null))),
        h('div', { className: 'gitkb-repo-actions' },
          h(GithubLink, { href: repoUrl }, t('action.openGithub')),
          h(Button, { onClick: () => setNonce((n) => n + 1), icon: 'refresh' }, t('action.retry'))))
    }
    const repo = data.data?.repo ?? {}
    const timeLabel = data.fetchedAt
      ? (data.cached ? t('github.cached', { time: format.formatDateTime(data.fetchedAt, locale) }) : t('github.refreshed', { time: format.formatDateTime(data.fetchedAt, locale) }))
      : ''
    return h('div', { className: 'gitkb-tab-body' },
      h(Card, { className: 'gitkb-hero gitkb-repo-hero' },
        h('div', { className: 'gitkb-hero-main' },
          h('div', { className: 'gitkb-hero-icon' }, h(Icon, { name: 'code', size: 20 })),
          h('div', { className: 'gitkb-repo-heading' },
            h('div', { className: 'gitkb-repo-title-row' },
              h('h2', { className: 'gitkb-section-title' }, repo.fullName || repoName),
              repo.archived ? h(Badge, { tone: 'warn' }, t('github.badge.archived')) : null),
            h('p', { className: 'gitkb-section-desc' }, repo.description || t('github.hero.desc')),
            h('div', { className: 'gitkb-repo-sub' },
              timeLabel ? h('span', null, h(Icon, { name: 'clock', size: 12 }), timeLabel) : null,
              data.stale ? h(Badge, { tone: 'warn' }, t('github.badge.stale')) : null,
              data.refreshThrottled ? h(Badge, { tone: 'neutral' }, t('github.throttled')) : null))),
        h('div', { className: 'gitkb-repo-actions' },
          h(GithubLink, { href: repo.htmlUrl || repoUrl, children: t('action.openGithub') }),
          h(GithubLink, { href: `${repo.htmlUrl || repoUrl}/issues`, children: t('github.issues') }),
          loading ? h(Badge, { tone: 'neutral' }, t('loading')) : null)),
      error ? h('div', { className: 'gitkb-banner gitkb-banner--warn', role: 'status' },
        h(Icon, { name: 'alert', size: 15 }),
        h('span', null, t('github.refreshFailed', { reason: errorText(t, error) })),
        h(Button, { onClick: () => setNonce((n) => n + 1), icon: 'refresh' }, t('action.retry'))) : null,
      data.stale && data.error ? h('div', { className: 'gitkb-banner gitkb-banner--warn', role: 'status' },
        h(Icon, { name: 'alert', size: 15 }),
        h('span', null, t('github.stale', { reason: errorText(t, data.error) }))) : null,
      Array.isArray(data.warnings) && data.warnings.length
        ? h('div', { className: 'gitkb-banner', role: 'status' }, h(Icon, { name: 'alert', size: 15 }),
          h('span', null, t('github.partial', { items: data.warnings.join(', ') }))) : null,
      h(RepoStats, { repo, t, h, Icon, format }),
      h(RepoMeta, { repo, t, h, Icon, Badge, format, locale }),
      h('div', { className: 'gitkb-two-col' },
        h(ReleasesCard, { releases: data.data?.releases, latestTag: data.data?.latestRelease?.tag, t, h, Icon, Badge, Card, format, locale }),
        h(CommitsCard, { commits: data.data?.commits, t, h, Icon, Card, format, locale })),
      h('p', { className: 'gitkb-footnote' }, t('github.hero.desc')))
  }
}

module.exports = { createGithubTab }
