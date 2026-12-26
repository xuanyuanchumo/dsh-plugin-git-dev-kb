/**
 * 面板总览数据聚合（只读、无网络）：知识库计数 + 本地反馈摘要 + 本地可观测性摘要 + UI/GitHub 配置。
 * GitHub 实时数据由独立接口提供，避免外网超时拖慢总览首屏。
 * @module lib/web/overview
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadIndex } from '../kb-search.js'
import { isStale } from '../kb/scoring.js'
import { live } from '../live.js'
import { githubWebUrl } from './github.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_ROOT = path.resolve(HERE, '..', '..')

function countRules(repoRoot) {
  try {
    const text = readFileSync(path.join(repoRoot, 'rules', 'registry.yaml'), 'utf8')
    return [...text.matchAll(/^\s*-\s*id:\s*([A-Z]+-\d+)\s*$/gm)].length
  } catch {
    return 0
  }
}

function kbStats(kbRoot, ruleCount) {
  const { entries, degraded } = loadIndex(kbRoot)
  const types = {}
  const layers = {}
  const authorities = {}
  let stale = 0
  let deprecated = 0
  for (const entry of entries) {
    if (!entry || typeof entry.id !== 'string') continue
    const type = String(entry.type ?? 'rule')
    const layer = String(entry.layer ?? 'builtin')
    const authority = String(entry.authority ?? 'practice')
    types[type] = (types[type] ?? 0) + 1
    layers[layer] = (layers[layer] ?? 0) + 1
    authorities[authority] = (authorities[authority] ?? 0) + 1
    if (isStale(entry)) stale++
    if (entry.deprecated_by) deprecated++
  }
  return {
    entries: entries.length,
    rules: ruleCount,
    stale,
    deprecated,
    degraded: Boolean(degraded),
    types,
    layers,
    authorities,
  }
}

function obsStats(obs) {
  try {
    const stats = typeof obs?.readStats === 'function' ? obs.readStats({ topViolations: 5 }) : {}
    return {
      enabled: typeof obs?.enabled === 'function' ? obs.enabled() !== false : false,
      retentionDays: typeof obs?.retentionDays === 'function' ? obs.retentionDays() : 30,
      windowDays: stats.windowDays ?? 30,
      activeDays: stats.activeDays ?? 0,
      searches: stats.searches ?? 0,
      emptySearches: stats.emptySearches ?? 0,
      hits: stats.hits ?? 0,
      checks: stats.checks ?? 0,
      checksPassed: stats.checksPassed ?? 0,
      passRate: stats.passRate ?? 0,
      gates: stats.gates ?? { pass: 0, ask: 0, failOpen: 0, failClosed: 0 },
      topViolations: Array.isArray(stats.topViolations) ? stats.topViolations : [],
      degraded: stats.degraded ?? 0,
      exceptions: stats.exceptions ?? 0,
      invalidArgs: stats.invalidArgs ?? 0,
      updatedAt: stats.updatedAt ?? null,
      error: null,
    }
  } catch {
    return {
      enabled: typeof obs?.enabled === 'function' ? obs.enabled() !== false : false,
      retentionDays: 30,
      windowDays: 30,
      activeDays: 0,
      searches: 0,
      emptySearches: 0,
      hits: 0,
      checks: 0,
      checksPassed: 0,
      passRate: 0,
      gates: { pass: 0, ask: 0, failOpen: 0, failClosed: 0 },
      topViolations: [],
      degraded: 0,
      exceptions: 0,
      invalidArgs: 0,
      updatedAt: null,
      error: 'observability_unavailable',
    }
  }
}

/**
 * @param {{ version: string, repo: string, kbRoot?: string, repoRoot?: string,
 *   obs?: any, config?: any, feedbackReader?: any, now?: () => number }} deps
 */
export function createOverviewProvider(deps) {
  const now = typeof deps.now === 'function' ? deps.now : () => Date.now()
  const repo = deps.repo
  const uiConfig = deps.config && typeof deps.config === 'object' ? deps.config : {}
  let ruleCountCache = null
  const getRuleCount = () => {
    if (ruleCountCache === null) ruleCountCache = countRules(deps.repoRoot ?? DEFAULT_ROOT)
    return ruleCountCache
  }

  function get(opts = {}) {
    const feedback = typeof deps.feedbackReader?.read === 'function'
      ? deps.feedbackReader.read({ refresh: opts.refresh === true })
      : { events: 0, groups: 0, top: [], scannedFiles: 0, degraded: false, message: null }
    return {
      version: deps.version ?? '0.0.0',
      generatedAt: new Date(now()).toISOString(),
      ui: {
        enabled: live(uiConfig.enabled) !== false,
        githubEnabled: live(uiConfig.github) !== false,
      },
      kb: kbStats(deps.kbRoot, getRuleCount()),
      feedback,
      observability: obsStats(deps.obs),
      github: {
        repo,
        url: githubWebUrl(repo),
        enabled: live(uiConfig.github) !== false,
      },
    }
  }

  return { get, resetRuleCountCache() { ruleCountCache = null } }
}
