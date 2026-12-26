'use strict'

/**
 * 轻量 i18n：默认中文，跟随宿主 locale 服务切换 zh/en；订阅式通知 React 重渲染。
 * 纯函数/无 React 依赖，可在 Node 单测中直接 require。
 */
function normalizeLocale(raw) {
  const value = String(raw ?? '').toLowerCase()
  return value.startsWith('en') ? 'en' : 'zh'
}

function interpolate(template, params) {
  if (!params || typeof params !== 'object') return template
  return String(template).replace(/\{(\w+)\}/g, (match, key) => (
    Object.prototype.hasOwnProperty.call(params, key) ? String(params[key]) : match
  ))
}

function createI18n(messages, initialLocale) {
  let locale = normalizeLocale(initialLocale)
  const listeners = new Set()

  function t(key, params) {
    const table = messages?.[locale] ?? messages?.zh ?? {}
    const fallback = messages?.zh ?? {}
    const template = table[key] ?? fallback[key] ?? key
    return interpolate(template, params)
  }

  function setLocale(next) {
    const normalized = normalizeLocale(next)
    if (normalized === locale) return
    locale = normalized
    for (const listener of [...listeners]) {
      try { listener(locale) } catch { /* 单个订阅者异常不影响其他订阅者 */ }
    }
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') return () => {}
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }

  return {
    t,
    setLocale,
    getLocale: () => locale,
    subscribe,
  }
}

module.exports = { createI18n, normalizeLocale, interpolate }
