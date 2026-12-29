'use strict'

/**
 * 面板 UI 原语与安全 Markdown 渲染（只生成 React 节点，不使用 dangerouslySetInnerHTML）。
 * 样式全部走 gitkb- 前缀类名与 DSH 设计变量，深浅色主题自动适配。
 */
const { safeExternalUrl, parseMarkdown } = require('./format.cjs')

const ICON_PATHS = {
  book: [
    ['path', { d: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5v-15Z' }],
    ['path', { d: 'M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5A2.5 2.5 0 0 1 4 20.5Z' }],
    ['path', { d: 'M9 7.5v3a2 2 0 0 0 2 2h2' }],
  ],
  chat: [
    ['path', { d: 'M4 5.5h16v10.5H9.5L5 19.5v-3.5H4V5.5Z' }],
    ['path', { d: 'M8 9.5h8M8 12.5h5' }],
  ],
  code: [
    ['path', { d: 'm9 7-5 5 5 5M15 7l5 5-5 5M13.5 4.5l-3 15' }],
  ],
  refresh: [
    ['path', { d: 'M20 11a8 8 0 1 0-2.4 6.4' }],
    ['path', { d: 'M20 4.5V11h-6.5' }],
  ],
  external: [
    ['path', { d: 'M14 4h6v6M20 4l-8.5 8.5' }],
    ['path', { d: 'M18 14.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4.5' }],
  ],
  search: [
    ['circle', { cx: '10.5', cy: '10.5', r: '6.5' }],
    ['path', { d: 'm15.5 15.5 4.5 4.5' }],
  ],
  back: [
    ['path', { d: 'M19 12H5M11 6l-6 6 6 6' }],
  ],
  chevronRight: [
    ['path', { d: 'm9 6 6 6-6 6' }],
  ],
  alert: [
    ['path', { d: 'M12 4 3.5 19h17L12 4Z' }],
    ['path', { d: 'M12 9.5v4M12 16.5v.2' }],
  ],
  star: [
    ['path', { d: 'm12 4 2.4 5 5.6.8-4 3.9.9 5.3-4.9-2.6-4.9 2.6.9-5.3-4-3.9L9.6 9 12 4Z' }],
  ],
  fork: [
    ['circle', { cx: '7', cy: '6', r: '2' }],
    ['circle', { cx: '17', cy: '6', r: '2' }],
    ['circle', { cx: '12', cy: '18', r: '2' }],
    ['path', { d: 'M7 8v2a3 3 0 0 0 3 3h4a3 3 0 0 0 3-3V8M12 13v3' }],
  ],
  issue: [
    ['circle', { cx: '12', cy: '12', r: '8.5' }],
    ['path', { d: 'M12 7.5v5M12 16v.2' }],
  ],
  tag: [
    ['path', { d: 'M4 5h8l8 8-7 7-9-9V5Z' }],
    ['circle', { cx: '8.5', cy: '9.5', r: '1.2' }],
  ],
  commit: [
    ['circle', { cx: '12', cy: '12', r: '3' }],
    ['path', { d: 'M3.5 12H9M15 12h5.5' }],
  ],
  clock: [
    ['circle', { cx: '12', cy: '12', r: '8.5' }],
    ['path', { d: 'M12 7.5V12l3 2' }],
  ],
  activity: [
    ['path', { d: 'M3.5 12h4l2.5-6 4 12 2.5-6h4' }],
  ],
  shield: [
    ['path', { d: 'M12 3.5 19 6v5.5c0 4.2-2.8 7.4-7 9-4.2-1.6-7-4.8-7-9V6l7-2.5Z' }],
    ['path', { d: 'm9 12 2 2 4-4' }],
  ],
}

function createPrimitives(React, deps = {}) {
  const h = React.createElement
  const Ctx = React.createContext(null)
  const tDefault = (key) => key

  function Icon({ name, size = 18 }) {
    const shapes = ICON_PATHS[name] || ICON_PATHS.book
    return h('svg', {
      viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
      strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
      'aria-hidden': 'true', focusable: 'false', className: 'gitkb-icon',
    }, shapes.map(([tag, attrs], i) => h(tag, { key: i, ...attrs })))
  }

  function Badge({ tone = 'neutral', children }) {
    return h('span', { className: `gitkb-badge gitkb-badge--${tone}` }, children)
  }

  function Card({ className = '', children, ...rest }) {
    return h('section', { className: `gitkb-card ${className}`.trim(), ...rest }, children)
  }

  function Button({ variant = 'secondary', icon, children, className = '', ...rest }) {
    return h('button', {
      type: 'button', className: `gitkb-btn gitkb-btn--${variant} ${className}`.trim(), ...rest,
    }, icon ? h(Icon, { name: icon, size: 15 }) : null, children ? h('span', null, children) : null)
  }

  function IconButton({ icon, label, className = '', ...rest }) {
    return h('button', {
      type: 'button', className: `gitkb-icon-btn ${className}`.trim(), 'aria-label': label, title: label, ...rest,
    }, h(Icon, { name: icon, size: 16 }))
  }

  function Skeleton({ rows = 3 }) {
    const { t } = React.useContext(Ctx) || {}
    const label = (t || tDefault)('a11y.loading')
    return h('div', { className: 'gitkb-skeleton', role: 'status', 'aria-label': label },
      Array.from({ length: Math.max(1, rows) }, (_, i) => h('div', {
        key: i, className: `gitkb-skeleton-line${i === 0 ? ' gitkb-skeleton-line--title' : ''}`,
      })))
  }

  function ErrorNotice({ title, message, onRetry, retryLabel, code }) {
    const { t } = React.useContext(Ctx) || {}
    const tr = t || tDefault
    const heading = title || tr('error.title')
    return h('div', { className: 'gitkb-notice gitkb-notice--error', role: 'alert' },
      h('div', { className: 'gitkb-notice-icon' }, h(Icon, { name: 'alert', size: 18 })),
      h('div', { className: 'gitkb-notice-body' },
        h('div', { className: 'gitkb-notice-title' }, heading, code ? h('code', { className: 'gitkb-code-inline' }, code) : null),
        message ? h('div', { className: 'gitkb-notice-desc' }, message) : null),
      onRetry ? h(Button, { size: 'sm', onClick: onRetry, icon: 'refresh' }, retryLabel || tr('action.retry')) : null)
  }

  function EmptyState({ icon = 'book', title, desc, action }) {
    return h('div', { className: 'gitkb-empty' },
      h('div', { className: 'gitkb-empty-icon' }, h(Icon, { name: icon, size: 22 })),
      h('div', { className: 'gitkb-empty-title' }, title),
      desc ? h('div', { className: 'gitkb-empty-desc' }, desc) : null,
      action || null)
  }

  function Stat({ label, value, hint, icon }) {
    return h('div', { className: 'gitkb-stat' },
      h('div', { className: 'gitkb-stat-head' }, icon ? h(Icon, { name: icon, size: 14 }) : null, h('span', null, label)),
      h('div', { className: 'gitkb-stat-value' }, value),
      hint ? h('div', { className: 'gitkb-stat-hint' }, hint) : null)
  }

  function renderInline(text, prefix, t) {
    const source = String(text ?? '')
    const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g
    const out = []
    let last = 0
    let match
    let idx = 0
    while ((match = pattern.exec(source)) !== null) {
      if (match.index > last) out.push(source.slice(last, match.index))
      const token = match[0]
      const key = `${prefix}-${idx++}`
      if (token.startsWith('**')) {
        out.push(h('strong', { key }, token.slice(2, -2)))
      } else if (token.startsWith('`')) {
        out.push(h('code', { key, className: 'gitkb-inline-code' }, token.slice(1, -1)))
      } else {
        const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token)
        const href = link ? safeExternalUrl(link[2]) : null
        if (link && href) {
          out.push(h('a', {
            key, href, target: '_blank', rel: 'noopener noreferrer', className: 'gitkb-link',
          }, link[1], h(Icon, { name: 'external', size: 12 })))
        } else {
          out.push(link ? link[1] : token)
        }
      }
      last = match.index + token.length
    }
    if (last < source.length) out.push(source.slice(last))
    return out
  }

  function Markdown({ text }) {
    const { t } = React.useContext(Ctx) || {}
    const tr = t || tDefault
    const blocks = parseMarkdown(text)
    return h('div', { className: 'gitkb-md' }, blocks.map((block, i) => {
      const key = `b-${i}`
      if (block.type === 'heading') {
        const tag = ['h3', 'h3', 'h4', 'h5', 'h6', 'h6'][Math.min(5, Math.max(0, block.level - 1))]
        return h(tag, { key, className: 'gitkb-md-heading' }, renderInline(block.text, key, tr))
      }
      if (block.type === 'code') {
        return h('pre', { key, className: 'gitkb-md-pre', 'data-lang': block.lang || undefined },
          h('code', null, block.text))
      }
      if (block.type === 'list') {
        return h(block.ordered ? 'ol' : 'ul', { key, className: 'gitkb-md-list' },
          block.items.map((item, j) => h('li', { key: j }, renderInline(item, `${key}-${j}`, tr))))
      }
      if (block.type === 'quote') {
        return h('blockquote', { key, className: 'gitkb-md-quote' }, block.text)
      }
      if (block.type === 'hr') return h('hr', { key, className: 'gitkb-md-hr' })
      if (block.type === 'table') {
        return h('div', { key, className: 'gitkb-md-table-wrap' },
          h('table', { className: 'gitkb-md-table' },
            h('thead', null, h('tr', null, block.header.map((cell, j) => h('th', { key: j }, renderInline(cell, `${key}-h${j}`, tr))))),
            h('tbody', null, block.rows.map((row, r) => h('tr', { key: r }, block.header.map((_, c) => (
              h('td', { key: c }, renderInline(row[c] ?? '', `${key}-${r}-${c}`, tr))
            )))))))
      }
      return h('p', { key, className: 'gitkb-md-p' },
        String(block.text).split('\n').map((line, j) => h(React.Fragment, { key: j },
          j > 0 ? h('br') : null, renderInline(line, `${key}-${j}`, tr))))
    }))
  }

  return {
    h, Ctx, Icon, Badge, Card, Button, IconButton, Skeleton, ErrorNotice, EmptyState, Stat, Markdown,
  }
}

module.exports = { createPrimitives, ICON_PATHS }
