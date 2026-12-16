/**
 * 仓库级配置 `.dsh/git-dev-kb.yml`（需求 FR-CF-01 / FR-EDGE-03）。
 *
 * 设计取舍：
 *   - 只读本地文件，零网络；解析失败时**降级为空配置**并返回错误信息，
 *     不阻断检索与校验（caller 决定是否 WARN/展示）。
 *   - 只接受白名单键；未知键收集为 warnings，不阻塞（前向兼容）。
 *   - 值域非法视为配置错误（大声失败），但同样降级，避免插件把宿主拖死。
 *
 * @module lib/repo-config
 */

import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { parseYaml } from './yaml-mini.js'
import { compileCustomRules } from './custom-rules.js'

export const CONFIG_CANDIDATES = ['.dsh/git-dev-kb.yml', '.dsh/git-dev-kb.yaml']
/** 配置文件上限：配置是声明式小文件，超过 256 KiB 视为异常，避免解析器被超大输入拖垮。 */
export const MAX_CONFIG_BYTES = 256 * 1024
const FLOWS = new Set(['gitflow', 'github-flow', 'trunk'])
const SEVERITIES = new Set(['error', 'warn', 'info'])
const TOP_KEYS = new Set(['flow', 'commit', 'branch', 'pr', 'secret', 'check', 'search', 'gate', 'custom'])

/**
 * 构造带配置键的校验错误：`key` 用于回查源文件行号（FR-EDGE-03），
 * message 里同时保留可读的键路径，离线日志也能定位。
 */
function bad(key, message) {
  const err = new Error(`${key} ${message}`)
  err.key = key
  throw err
}

function ensureObject(value, key) {
  if (value === null || value === undefined) return {}
  if (typeof value !== 'object' || Array.isArray(value)) bad(key, '必须是映射')
  return value
}

function normalizeConfig(input) {
  const data = ensureObject(input, 'root')
  const config = {}
  const warnings = []
  for (const key of Object.keys(data)) {
    if (!TOP_KEYS.has(key)) warnings.push(`未知配置键 "${key}"，已忽略`)
  }

  if (data.flow !== undefined) {
    if (!FLOWS.has(data.flow)) bad('flow', `必须是 ${[...FLOWS].join(' / ')}`)
    config.flow = data.flow
  }

  if (data.commit !== undefined) {
    const c = ensureObject(data.commit, 'commit')
    config.commit = {}
    if (c.types !== undefined) {
      if (!Array.isArray(c.types) || c.types.length === 0 || c.types.some((t) => typeof t !== 'string' || !t)) bad('commit.types', '必须是非空字符串数组')
      config.commit.types = c.types
    }
    if (c.subjectMax !== undefined) {
      if (!Number.isInteger(c.subjectMax) || c.subjectMax < 10 || c.subjectMax > 200) bad('commit.subjectMax', '必须是 10–200 的整数')
      config.commit.subjectMax = c.subjectMax
    }
    if (c.scopeRequired !== undefined) {
      if (typeof c.scopeRequired !== 'boolean') bad('commit.scopeRequired', '必须是布尔值')
      config.commit.scopeRequired = c.scopeRequired
    }
  }

  if (data.branch !== undefined) {
    const b = ensureObject(data.branch, 'branch')
    config.branch = {}
    if (b.flow !== undefined) {
      if (!FLOWS.has(b.flow)) bad('branch.flow', `必须是 ${[...FLOWS].join(' / ')}`)
      config.branch.flow = b.flow
    }
    if (b.patterns !== undefined) {
      const patterns = ensureObject(b.patterns, 'branch.patterns')
      config.branch.patterns = {}
      for (const [name, re] of Object.entries(patterns)) {
        if (typeof re !== 'string') bad(`branch.patterns.${name}`, '必须是正则字符串')
        try {
          new RegExp(re)
        } catch {
          bad(`branch.patterns.${name}`, '不是合法正则')
        }
        config.branch.patterns[name] = re
      }
    }
  }

  if (data.pr !== undefined) {
    const p = ensureObject(data.pr, 'pr')
    config.pr = {}
    if (p.requiredSections !== undefined) {
      if (!Array.isArray(p.requiredSections) || p.requiredSections.some((s) => typeof s !== 'string' || !s)) bad('pr.requiredSections', '必须是字符串数组')
      config.pr.requiredSections = p.requiredSections
    }
    if (p.filesWarn !== undefined) {
      if (!Number.isInteger(p.filesWarn) || p.filesWarn < 1) bad('pr.filesWarn', '必须是正整数')
      config.pr.filesWarn = p.filesWarn
    }
  }

  if (data.secret !== undefined) {
    const s = ensureObject(data.secret, 'secret')
    config.secret = {}
    if (s.enabled !== undefined) {
      if (typeof s.enabled !== 'boolean') bad('secret.enabled', '必须是布尔值')
      config.secret.enabled = s.enabled
    }
  }

  if (data.check !== undefined) {
    const c = ensureObject(data.check, 'check')
    config.check = {}
    if (c.disabled !== undefined) {
      if (!Array.isArray(c.disabled) || c.disabled.some((id) => typeof id !== 'string' || !/^[A-Z]+-\d{3}$/.test(id))) bad('check.disabled', '必须是规则编号数组，如 [CC-004]')
      config.check.disabled = c.disabled
    }
    if (c.severity !== undefined) {
      const sev = ensureObject(c.severity, 'check.severity')
      config.check.severity = {}
      for (const [id, value] of Object.entries(sev)) {
        if (!/^[A-Z]+-\d{3}$/.test(id)) bad('check.severity', `键 "${id}" 不是规则编号`)
        if (!SEVERITIES.has(value)) bad(`check.severity.${id}`, '必须是 error / warn / info')
        config.check.severity[id] = value
      }
    }
  }

  if (data.search !== undefined) {
    const s = ensureObject(data.search, 'search')
    config.search = {}
    if (s.topK !== undefined) {
      if (!Number.isInteger(s.topK) || s.topK < 1 || s.topK > 20) bad('search.topK', '必须是 1–20 的整数')
      config.search.topK = s.topK
    }
  }

  if (data.gate !== undefined) {
    const g = ensureObject(data.gate, 'gate')
    config.gate = {}
    if (g.enabled !== undefined) {
      if (typeof g.enabled !== 'boolean') bad('gate.enabled', '必须是布尔值')
      config.gate.enabled = g.enabled
    }
    if (g.failMode !== undefined) {
      if (!['open', 'closed'].includes(g.failMode)) bad('gate.failMode', '必须是 open / closed')
      config.gate.failMode = g.failMode
    }
    if (g.minSeverity !== undefined) {
      if (!['error', 'warn'].includes(g.minSeverity)) bad('gate.minSeverity', '必须是 error / warn')
      config.gate.minSeverity = g.minSeverity
    }
    if (g.timeoutMs !== undefined) {
      if (!Number.isInteger(g.timeoutMs) || g.timeoutMs < 1 || g.timeoutMs > 5000) bad('gate.timeoutMs', '必须是 1–5000 的整数')
      config.gate.timeoutMs = g.timeoutMs
    }
    if (g.targets !== undefined) {
      if (!Array.isArray(g.targets) || g.targets.some((t) => !['commit', 'branch', 'pr'].includes(t))) bad('gate.targets', '必须是 commit / branch / pr 的数组')
      else config.gate.targets = [...new Set(g.targets)]
    }
  }

  // 自定义规则包（FR-CF-03）：**永不整体失败**——坏规则由 compileCustomRules 逐条跳过并告警，
  // 内置规则与其余配置键照常生效（FR-EDGE-06）。
  if (data.custom !== undefined) {
    const custom = data.custom
    if (custom === null || typeof custom !== 'object' || Array.isArray(custom)) {
      warnings.push('custom 必须是映射，已忽略')
    } else {
      for (const key of Object.keys(custom)) {
        if (key !== 'rules') warnings.push(`未知配置键 "custom.${key}"，已忽略`)
      }
      const { rules, warnings: customWarnings } = compileCustomRules(custom.rules)
      warnings.push(...customWarnings)
      config.custom = { rules }
    }
  }

  return { config, warnings }
}

/**
 * 读取仓库级配置。
 * 解析失败时返回 `error.message` 含「第 N 行」定位（能定位到键时），并降级为空配置，
 * 保证检索与校验继续可用（P0：配置坏了也不能把插件拖死）。
 * @param {string} [cwd]
 * @param {{ logger?: any }} [deps]
 * @returns {{ config: object, source: string|null, error: { path: string, message: string, line: number|null }|null, warnings: string[] }}
 */
export function loadRepoConfig(cwd = process.cwd(), deps = {}) {
  for (const rel of CONFIG_CANDIDATES) {
    const file = path.join(cwd, rel)
    if (!existsSync(file)) continue
    let parsed = null
    try {
      assertConfigFile(file)
      parsed = parseYaml(readFileSync(file, 'utf8'), { withLines: true })
      const { config, warnings } = normalizeConfig(parsed.data)
      for (const w of warnings) deps.logger?.warn?.(`git-dev-kb: ${rel} ${w}`)
      return { config, source: file, error: null, warnings }
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err)
      const line = parsed && err?.key ? parsed.lineOf(err.key) : null
      const message = line ? `第 ${line} 行：${raw}` : raw
      deps.logger?.warn?.(`git-dev-kb: ${rel} 配置无效，降级为内置默认：${message}`)
      return { config: {}, source: file, error: { path: file, message, line }, warnings: [] }
    }
  }
  return { config: {}, source: null, error: null, warnings: [] }
}


/* ------------------------------------------------------------------ *
 * 用户级 Profile（FR-CF-02）
 *
 * 文件：~/.dsh/git-dev-kb.yml。形状（default / profiles 是保留键，其余顶层键等价 default）：
 *
 *   default:
 *     commit: { subjectMax: 72 }
 *   profiles:
 *     - name: team-a
 *       match: { remote: github.com/team-a }   # 子串，忽略大小写
 *       config: { flow: github-flow, gate: { enabled: true } }
 *     - name: work
 *       match: { path: D:/work }               # 路径前缀
 *       config: { pr: { filesWarn: 60 } }
 *
 * 合并顺序（后者覆盖前者，对象深合并、数组整体替换）：
 *   builtin → user default → 首个命中 profile → 仓库 .dsh/git-dev-kb.yml
 * Profile 只影响配置值，不执行任何脚本、不联网；单个 profile 写坏只跳过它。
 * ------------------------------------------------------------------ */

/** 用户级配置候选路径（相对 home）。 */
export const USER_CONFIG_CANDIDATES = CONFIG_CANDIDATES

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** 读取前先做资源边界检查：只接受常规文件，且不超过 MAX_CONFIG_BYTES。 */
function assertConfigFile(file) {
  const st = statSync(file)
  if (!st.isFile()) throw new Error('配置路径不是常规文件')
  if (st.size > MAX_CONFIG_BYTES) throw new Error(`配置文件超过 256 KiB（${MAX_CONFIG_BYTES} 字节）上限`)
}

/**
 * 深合并配置：普通对象递归合并，数组与标量整体替换。
 * @param {object} base
 * @param {object} override
 */
export function deepMerge(base, override) {
  if (!isPlainObject(base) || !isPlainObject(override)) return override
  const out = { ...base }
  for (const [key, value] of Object.entries(override)) {
    out[key] = isPlainObject(value) ? deepMerge(isPlainObject(out[key]) ? out[key] : {}, value) : value
  }
  return out
}

function normalizeProfile(raw, index) {
  const key = `profiles[${index}]`
  if (!isPlainObject(raw)) bad(key, '必须是映射')
  if (typeof raw.name !== 'string' || !/^[\w.-]{1,32}$/.test(raw.name)) bad(`${key}.name`, '必须是 1–32 位字母/数字/._-')
  const match = ensureObject(raw.match, `${key}.match`)
  const hit = {}
  if (match.remote !== undefined) {
    if (typeof match.remote !== 'string' || !match.remote.trim()) bad(`${key}.match.remote`, '必须是非空字符串')
    hit.remote = match.remote.trim()
  }
  if (match.path !== undefined) {
    if (typeof match.path !== 'string' || !match.path.trim()) bad(`${key}.match.path`, '必须是非空字符串')
    if (!path.isAbsolute(match.path.trim())) bad(`${key}.match.path`, '必须是绝对路径（避免相对路径随宿主 cwd 漂移）')
    hit.path = path.resolve(match.path.trim())
  }
  if (!hit.remote && !hit.path) bad(`${key}.match`, '至少提供 remote 或 path')
  const { config, warnings } = normalizeConfig(raw.config ?? {})
  return { profile: { name: raw.name, match: hit, config }, warnings }
}

/**
 * 读取用户级 Profile 文件；缺失返回空集合，语法错误整体降级，单个 profile 错误只跳过该项。
 * @param {{ home?: string, logger?: any }} [deps]
 */
export function loadUserProfiles(deps = {}) {
  const home = deps.home ?? process.env.GITKB_HOME ?? homedir()
  for (const rel of USER_CONFIG_CANDIDATES) {
    const file = path.join(home, rel)
    if (!existsSync(file)) continue
    let parsed = null
    try {
      assertConfigFile(file)
      parsed = parseYaml(readFileSync(file, 'utf8'), { withLines: true })
      const data = ensureObject(parsed.data, 'root')
      const warnings = []
      const inline = {}
      for (const key of Object.keys(data)) if (TOP_KEYS.has(key)) inline[key] = data[key]
      if (data.default !== undefined && Object.keys(inline).length) warnings.push('default 与顶层配置键同时存在，已忽略顶层键')
      const { config: defaults, warnings: defaultWarnings } = normalizeConfig(data.default !== undefined ? data.default : inline)
      warnings.push(...defaultWarnings)
      const profiles = []
      if (data.profiles !== undefined) {
        if (!Array.isArray(data.profiles)) bad('profiles', '必须是数组')
        for (const [index, raw] of data.profiles.entries()) {
          try {
            const { profile, warnings: profileWarnings } = normalizeProfile(raw, index)
            profiles.push(profile)
            warnings.push(...profileWarnings.map((w) => `${profile.name}: ${w}`))
          } catch (err) {
            const line = err?.key ? parsed.lineOf(err.key) : null
            warnings.push(`profiles[${index}] 已跳过：${line ? `第 ${line} 行：` : ''}${err.message}`)
          }
        }
      }
      for (const w of warnings) deps.logger?.warn?.(`git-dev-kb: ${rel} ${w}`)
      return { defaults, profiles, source: file, error: null, warnings }
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err)
      const line = parsed && err?.key ? parsed.lineOf(err.key) : null
      const message = line ? `第 ${line} 行：${raw}` : raw
      deps.logger?.warn?.(`git-dev-kb: ${rel} 用户配置无效，已忽略：${message}`)
      return { defaults: {}, profiles: [], source: file, error: { path: file, message, line }, warnings: [] }
    }
  }
  return { defaults: {}, profiles: [], source: null, error: null, warnings: [] }
}

function pathWithin(candidate, base) {
  const norm = (p) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p))
  const c = norm(candidate)
  const b = norm(base)
  return c === b || c.startsWith(b.endsWith(path.sep) ? b : b + path.sep)
}

/**
 * 匹配 Profile：remote 子串或路径前缀，命中任一条件即可；返回全部命中（按声明顺序）。
 * @param {{ name: string, match: { remote?: string, path?: string } }[]} profiles
 * @param {{ remote?: string, cwd?: string }} ctx
 */
export function matchProfiles(profiles = [], ctx = {}) {
  const remote = String(ctx.remote ?? '').toLowerCase()
  const hits = []
  for (const profile of profiles) {
    const reasons = []
    if (profile.match.remote && remote && remote.includes(profile.match.remote.toLowerCase())) reasons.push('remote')
    if (profile.match.path && ctx.cwd && pathWithin(ctx.cwd, profile.match.path)) reasons.push('path')
    if (reasons.length) hits.push({ profile, reason: reasons.join('+') })
  }
  return hits
}

function resolveGitConfigFile(cwd) {
  const dotGit = path.join(cwd, '.git')
  try {
    const stat = statSync(dotGit)
    if (stat.isDirectory()) return path.join(dotGit, 'config')
    const match = /^gitdir:\s*(.+)$/m.exec(readFileSync(dotGit, 'utf8'))
    if (match) {
      const gitDir = path.resolve(cwd, match[1].trim())
      // worktree：真实 config 在 commondir 指向的公共目录
      const commonFile = path.join(gitDir, 'commondir')
      if (existsSync(commonFile)) return path.join(path.resolve(gitDir, readFileSync(commonFile, 'utf8').trim()), 'config')
      return path.join(gitDir, 'config')
    }
  } catch {
    // 非仓库或不可读：没有 remote 可匹配
  }
  return null
}

/** 读取 origin URL（只读 .git/config，不调用 git 进程）。 */
export function readOriginUrl(cwd) {
  const file = resolveGitConfigFile(cwd)
  if (!file) return ''
  try {
    const text = readFileSync(file, 'utf8')
    const block = /\[remote "origin"\]([\s\S]*?)(?=\n\[|$)/.exec(text)
    const scope = block ? block[1] : text
    const match = /^\s*url\s*=\s*(.+)$/m.exec(scope)
    return match ? match[1].trim() : ''
  } catch {
    return ''
  }
}

/**
 * 计算生效配置：builtin → 用户默认 → 首个命中 profile → 仓库配置。
 * @param {string} [cwd]
 * @param {{ home?: string, remote?: string, logger?: any }} [deps]
 */
export function loadEffectiveConfig(cwd = process.cwd(), deps = {}) {
  const user = loadUserProfiles(deps)
  const repo = loadRepoConfig(cwd, deps)
  const remote = deps.remote !== undefined ? String(deps.remote ?? '') : readOriginUrl(cwd)
  const hits = matchProfiles(user.profiles, { remote, cwd })
  const warnings = [...user.warnings, ...repo.warnings]
  const layers = [{ layer: 'builtin', name: 'builtin', source: null }]
  const severitySources = new Map()
  const noteSeverity = (cfg, source) => {
    const map = cfg?.check?.severity
    if (!isPlainObject(map)) return
    for (const [ruleId, severity] of Object.entries(map)) {
      const prev = severitySources.get(ruleId)
      if (prev && prev.severity !== severity) {
        warnings.push(`规则 ${ruleId} 的 severity 被 ${source} 覆盖：${prev.severity}（${prev.source}）→ ${severity}（${source}）`)
      }
      severitySources.set(ruleId, { severity, source })
    }
  }
  let config = {}
  if (Object.keys(user.defaults).length) {
    noteSeverity(user.defaults, 'user-default')
    config = deepMerge(config, user.defaults)
    layers.push({ layer: 'user-default', name: 'user-default', source: user.source })
  }
  if (hits.length) {
    noteSeverity(hits[0].profile.config, `profile:${hits[0].profile.name}`)
    config = deepMerge(config, hits[0].profile.config)
    layers.push({ layer: 'profile', name: hits[0].profile.name, source: user.source, reason: hits[0].reason })
    if (hits.length > 1) warnings.push(`多个用户 Profile 命中（${hits.map((h) => h.profile.name).join(' / ')}），按声明顺序取 ${hits[0].profile.name}`)
  }
  noteSeverity(repo.config, 'repo')
  config = deepMerge(config, repo.config)
  if (repo.source) layers.push({ layer: 'repo', name: 'repo', source: repo.source })
  return {
    config,
    layers,
    matched: hits[0] ?? null,
    remote,
    source: repo.source ?? user.source,
    error: repo.error ?? user.error,
    warnings,
  }
}

/** 单行描述配置来源链，供 /gitkb-status 展示。 */
export function describeConfigLayers(layers = []) {
  return layers.map((l) => (l.layer === 'profile' ? `profile:${l.name}(${l.reason})` : l.layer)).join(' ← ')
}

/** 把仓库配置覆盖到规则参数（只覆盖出现的键）。 */
export function mergeRules(rules = {}, config = {}) {
  const out = { ...rules }
  for (const key of ['commit', 'branch', 'pr', 'secret']) {
    if (config[key]) out[key] = { ...(rules[key] ?? {}), ...config[key] }
  }
  if (config.branch?.patterns) {
    out.branch = { ...(out.branch ?? {}), patterns: { ...(rules.branch?.patterns ?? {}), ...config.branch.patterns } }
  }
  return out
}

/**
 * 对校验结果应用规则开关与 severity 覆盖，并重算 ok。
 * @param {{ target?: string, ok?: boolean, violations?: object[] }} result
 * @param {object} config
 */
export function applyCheckConfig(result, config = {}) {
  const disabled = new Set(config.check?.disabled ?? [])
  const severity = config.check?.severity ?? {}
  const violations = (result.violations ?? [])
    .filter((v) => !disabled.has(v.rule_id))
    .map((v) => (severity[v.rule_id] ? { ...v, severity: severity[v.rule_id] } : v))
  return { ...result, violations, ok: !violations.some((v) => v.severity === 'error') }
}
