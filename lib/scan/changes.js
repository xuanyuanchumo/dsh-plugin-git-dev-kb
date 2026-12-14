/**
 * 变更集读取（生成器的输入层）：当前分支、base、区间提交、变更文件。
 *
 * 只用只读 git 查询，全部经 `lib/git-run.js`（宿主 subprocess 优先，child_process 降级）。
 * 三段式取值，任一段失败都不抛错：
 *   1. 分支：`rev-parse --abbrev-ref HEAD`（detached 时返回 HEAD，视为无分支名）。
 *   2. base：显式传入优先；否则按 origin/main → origin/develop → main → develop 探测。
 *   3. 提交与文件：`log base..HEAD` + `diff --name-status base...HEAD`；
 *      区间为空时回落工作区 `diff --name-status HEAD` 与未跟踪文件（`status --porcelain`）。
 *
 * @module lib/scan/changes
 */

import { runGit } from '../git-run.js'

/** 生成器一次最多消化多少条提交（再多对归纳没有增益，只增加 token）。 */
export const MAX_DRAFT_COMMITS = 30
/** base 探测顺序：远端跟踪分支优先，避免本地分支落后导致区间过大。 */
const BASE_CANDIDATES = ['origin/main', 'origin/develop', 'main', 'develop']

/** 解析 `git log --pretty=%s` 的返回：一行一条 subject。 */
function toSubjects(text) {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, MAX_DRAFT_COMMITS)
}

/**
 * 解析 Conventional Commit subject，拆出 type / scope（供归纳与拆分建议）。
 * @param {string} subject
 * @returns {{ subject: string, type: string|null, scope: string|null, breaking: boolean }}
 */
export function parseSubject(subject) {
  const text = String(subject ?? '').trim()
  const m = /^(\w+)(?:\(([^)]*)\))?(!)?:\s(.+)$/.exec(text)
  if (!m) return { subject: text, type: null, scope: null, breaking: false }
  return { subject: text, type: m[1], scope: m[2] || null, breaking: m[3] === '!' }
}

/**
 * 解析 `git diff --name-status` 输出：`M\tpath` / `R100\told\tnew`。
 * 重命名只保留新路径（旧路径对「这次改了什么」没有增量信息）。
 * @param {string} text
 * @returns {{ status: string, path: string }[]}
 */
export function parseNameStatus(text) {
  const out = []
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue
    const parts = line.split('\t')
    if (parts.length < 2) continue
    const status = parts[0].trim().charAt(0) || 'M'
    const target = parts.length >= 3 ? parts[2] : parts[1]
    if (target) out.push({ status, path: target.trim() })
  }
  return out
}

/** 解析 `git status --porcelain` 的未跟踪/已修改文件（只取路径，含重命名的 `->` 后半段）。 */
export function parsePorcelain(text) {
  const out = []
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line.trim()) continue
    const status = line.slice(0, 2).trim() || 'M'
    let target = line.slice(3).trim()
    const arrow = target.lastIndexOf(' -> ')
    if (arrow >= 0) target = target.slice(arrow + 4)
    target = target.replace(/^"|"$/g, '')
    if (target) out.push({ status: status.startsWith('?') ? 'A' : status.charAt(0), path: target })
  }
  return out
}

/** 探测可用的 base 引用；都不可用时返回 null（生成器转为仅看工作区）。 */
async function detectBase(cwd, host) {
  for (const ref of BASE_CANDIDATES) {
    const res = await runGit(['git', 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd, host, maxBytes: 1024 })
    if (res.ok && res.text.trim()) return ref
  }
  return null
}

/**
 * 读取当前变更集。
 * @param {string} cwd 仓库根或任意子目录
 * @param {{ subprocess?: any, logger?: any }} [host]
 * @param {{ base?: string }} [opts] 显式 base（分支名 / SHA / tag）
 * @returns {Promise<{ ok: boolean, branch: string|null, base: string|null, commits: object[], files: {status: string, path: string}[], source: 'range'|'worktree'|'none', error: string|null }>}
 */
export async function readChanges(cwd, host = {}, opts = {}) {
  const base0 = await runGit(['git', 'rev-parse', '--show-toplevel'], { cwd, host, maxBytes: 4096 })
  if (!base0.ok) {
    return { ok: false, branch: null, base: null, commits: [], files: [], source: 'none', error: base0.error ?? '不是 git 仓库' }
  }
  const root = base0.text.trim() || cwd

  const headRes = await runGit(['git', 'rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root, host, maxBytes: 1024 })
  const rawBranch = headRes.ok ? headRes.text.trim() : ''
  const branch = rawBranch && rawBranch !== 'HEAD' ? rawBranch : null

  const base = opts.base?.trim() || (await detectBase(root, host))
  let commits = []
  let files = []
  let source = 'none'

  if (base) {
    const [logRes, diffRes] = await Promise.all([
      runGit(['git', 'log', '--pretty=%s', `${base}..HEAD`], { cwd: root, host, maxBytes: 65536 }),
      runGit(['git', 'diff', '--name-status', `${base}...HEAD`], { cwd: root, host, maxBytes: 262144 }),
    ])
    if (logRes.ok) commits = toSubjects(logRes.text).map(parseSubject)
    if (diffRes.ok) files = parseNameStatus(diffRes.text)
    if (files.length > 0) source = 'range'
  }

  if (files.length === 0) {
    // 区间为空（例如刚切分支）→ 看工作区：已跟踪改动 + 未跟踪文件。
    const [diffRes, stRes] = await Promise.all([
      runGit(['git', 'diff', '--name-status', 'HEAD'], { cwd: root, host, maxBytes: 262144 }),
      runGit(['git', 'status', '--porcelain'], { cwd: root, host, maxBytes: 262144 }),
    ])
    const seen = new Set()
    const push = (item) => {
      if (!item.path || seen.has(item.path)) return
      seen.add(item.path)
      files.push(item)
    }
    if (diffRes.ok) parseNameStatus(diffRes.text).forEach(push)
    if (stRes.ok) parsePorcelain(stRes.text).forEach(push)
    if (files.length > 0) source = 'worktree'
  }

  // 工作区模式下没有 base 区间提交：只带一条「最近提交」作上下文，绝不冒充本次变更。
  let recentSubject = null
  if (commits.length === 0) {
    const head = await runGit(['git', 'log', '-n', '1', '--pretty=%s'], { cwd: root, host, maxBytes: 4096 })
    if (head.ok) recentSubject = toSubjects(head.text)[0] ?? null
  }

  return { ok: true, branch, base, commits, files, source, recentSubject, error: null }
}
