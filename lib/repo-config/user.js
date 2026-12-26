/**
 * 用户级 Profile（FR-CF-02）：~/.dsh/git-dev-kb.yml 读取、匹配与 origin URL 读取。
 * Profile 只影响配置值，不执行任何脚本、不联网；单个 profile 写坏只跳过它。
 * @module lib/repo-config/user
 */

import { existsSync, lstatSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { parseYaml } from '../yaml-mini.js'
import { CONFIG_CANDIDATES, TOP_KEYS, bad, ensureObject, isPlainObject, normalizeConfig } from './schema.js'
import { assertConfigFile } from './load.js'

/** 用户级配置候选路径（相对 home），与仓库配置共用候选列表避免漂移。 */
export const USER_CONFIG_CANDIDATES = CONFIG_CANDIDATES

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
      assertConfigFile(file, home)
      parsed = parseYaml(readFileSync(file, 'utf8'), { withLines: true })
      const data = ensureObject(parsed.data, 'root')
      const warnings = []
      for (const key of Object.keys(data)) {
        if (!TOP_KEYS.has(key) && key !== 'default' && key !== 'profiles') warnings.push(`未知配置键 "${key}"，已忽略`)
      }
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
    // `.git` 符号链接不受支持（工作树用 `.git` 文件），避免读取仓库外文件。
    const stat = lstatSync(dotGit)
    if (stat.isSymbolicLink()) return null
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
    const lst = lstatSync(file)
    if (lst.isSymbolicLink() || !lst.isFile()) return ''
    const text = readFileSync(file, 'utf8')
    const block = /\[remote "origin"\]([\s\S]*?)(?=\n\[|$)/.exec(text)
    const scope = block ? block[1] : text
    const match = /^\s*url\s*=\s*(.+)$/m.exec(scope)
    return match ? match[1].trim() : ''
  } catch {
    return ''
  }
}
