'use strict'

/**
 * 客户端入口（由构建脚本包装为 classic bundle）：
 * - 左侧边栏入口：sidebar.panellist（图标 + label）
 * - 主面板：root 作用域 keyed slot `main` / key `git-dev-kb`
 * - 最小 inject：slots + locale；locale 不可用时回退内置中英文文案
 */
const messages = require('./messages.cjs')
const { createI18n, normalizeLocale } = require('./i18n.cjs')
const format = require('./format.cjs')
const { createApi } = require('./api.cjs')
const { createPrimitives } = require('./primitives.cjs')
const { createKnowledgeTab } = require('./knowledge-tab.cjs')
const { createFeedbackTab } = require('./feedback-tab.cjs')
const { createGithubTab } = require('./github-tab.cjs')
const { createPanel } = require('./panel.cjs')

const PANEL_ID = 'git-dev-kb'
const LOCALE_NAMESPACE = 'dsh.git-dev-kb'
const BUILD_VERSION = '__GITKB_VERSION__'.startsWith('__') ? '' : '__GITKB_VERSION__'
const BUILD_REPO_URL = '__GITKB_REPO_URL__'.startsWith('__')
  ? 'https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb'
  : '__GITKB_REPO_URL__'

function detectLocale() {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.language === 'string') {
      return normalizeLocale(navigator.language)
    }
  } catch { /* host 无 navigator 时回退中文 */ }
  return 'zh'
}

function logWarn(ctx, message, err) {
  try {
    const logger = (ctx && ctx.logger) || null
    if (logger && typeof logger.warn === 'function') {
      logger.warn(`[git-dev-kb] ${message}`, err && err.message ? err.message : err)
    }
  } catch { /* 日志不可用不影响注册 */ }
}

function attachHostLocale(ctx, i18n, disposers) {
  let svc = null
  try {
    svc = (ctx && ctx.locale) || (ctx && typeof ctx.get === 'function' ? ctx.get('locale') : null)
  } catch { svc = null }
  if (!svc || typeof svc !== 'object') return
  try {
    if (typeof svc.register === 'function') {
      const off = svc.register(LOCALE_NAMESPACE, { zh: messages.zh, en: messages.en })
      if (typeof off === 'function') disposers.push(off)
    }
  } catch { /* 命名空间注册冲突时仍可用内置文案 */ }
  try {
    if (typeof svc.bind === 'function') svc.bind(LOCALE_NAMESPACE)
  } catch { /* 忽略绑定失败 */ }
  const sync = () => {
    try {
      const snapshot = typeof svc.getSnapshot === 'function' ? svc.getSnapshot() : null
      const active = snapshot && typeof snapshot.active === 'string' ? snapshot.active : null
      if (active) i18n.setLocale(normalizeLocale(active))
    } catch { /* 忽略读取失败 */ }
  }
  sync()
  try {
    if (typeof svc.subscribe === 'function') {
      const off = svc.subscribe(sync)
      if (typeof off === 'function') disposers.push(off)
    }
  } catch { /* 忽略订阅失败 */ }
}

function createClient(React, env = {}) {
  if (!React || typeof React.createElement !== 'function' || !React.useState || !React.useEffect) {
    throw new TypeError('dsh-plugin-git-dev-kb client requires React with hooks')
  }
  const h = React.createElement
  const i18n = createI18n(messages, detectLocale())
  const api = env.api || createApi({})
  const primitives = createPrimitives(React, { format })
  const { Ctx, Icon } = primitives
  const deps = {
    ...primitives,
    format,
    createKnowledgeTab,
    createFeedbackTab,
    createGithubTab,
  }
  const GitDevKbPanel = createPanel(React, deps)
  const version = env.version || BUILD_VERSION
  const repoUrl = env.repoUrl || BUILD_REPO_URL

  function useLocale() {
    const [locale, setLocaleState] = React.useState(i18n.getLocale())
    React.useEffect(() => i18n.subscribe(() => setLocaleState(i18n.getLocale())), [])
    return locale
  }

  function App() {
    const locale = useLocale()
    const value = React.useMemo(() => ({ t: i18n.t, locale, api }), [locale])
    return h(Ctx.Provider, { value }, h(GitDevKbPanel, { version, repoUrl }))
  }

  function SidebarIcon(props) {
    const size = props && Number.isFinite(Number(props.size)) ? Number(props.size) : 18
    return h('span', { className: 'gitkb-nav-icon', 'aria-hidden': 'true' },
      h(Icon, { name: 'book', size }))
  }

  function apply(ctx) {
    const disposers = []
    attachHostLocale(ctx, i18n, disposers)
    const slots = ctx && ctx.slots
    if (!slots || typeof slots.register !== 'function') return () => { /* 无 slots 服务：静默降级 */ }
    const registerWith = (slotName, build) => {
      try {
        const doRegister = () => {
          try {
            const [options, Component] = build()
            const off = slots.register(options, Component)
            if (typeof off === 'function') disposers.push(off)
          } catch (err) {
            logWarn(ctx, `register slot ${slotName} failed`, err)
          }
        }
        const injected = typeof slots.inject === 'function' ? slots.inject(slotName, doRegister) : doRegister()
        if (typeof injected === 'function') disposers.push(injected)
      } catch (err) {
        logWarn(ctx, `inject slot ${slotName} failed`, err)
      }
    }
    registerWith('sidebar.panellist', () => [
      { name: 'sidebar.panellist', id: PANEL_ID, label: () => i18n.t('app.title'), order: 63 },
      SidebarIcon,
    ])
    registerWith('main', () => [
      { name: 'main', key: PANEL_ID },
      App,
    ])
    return () => {
      for (let i = disposers.length - 1; i >= 0; i -= 1) {
        try { disposers[i]() } catch { /* 单个清理失败不影响其余 */ }
      }
      disposers.length = 0
    }
  }

  return { inject: ['slots', 'locale'], apply }
}

module.exports = {
  createClient,
  PANEL_ID,
  LOCALE_NAMESPACE,
  REPO_URL: BUILD_REPO_URL,
  VERSION: BUILD_VERSION,
}
