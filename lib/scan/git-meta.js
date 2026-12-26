/**
 * 只读 `.git` 元数据访问：worktree 解析、HEAD、loose/packed refs、默认分支、origin 与仓库指纹。
 * 不调用 git 进程、不写仓库；单文件/元数据异常一律按未知/空处理，不抛给扫描编排层。
 * @module lib/scan/git-meta
 */

import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

const MAX_BRANCHES = 1000
const SAMPLE_BRANCHES = 200
/** 采样时永不丢弃的控制分支：flow 判定的主要证据。 */
const CONTROL_BRANCHES = [/^main$/, /^master$/, /^trunk$/, /^develop$/, /^dev$/]

/** 文件签名：mtime + 大小；不存在时给固定占位，避免把「新建」与「未变」判成同一态。 */
function statSignature(file) {
  try {
    const st = statSync(file)
    return `${st.mtimeMs}:${st.size}`
  } catch {
    return '-'
  }
}

/** 仓库指纹：只 stat 少量元数据，不做目录遍历（遍历才是扫描的主要成本）。 */
export function repoFingerprint(gitDir, commonDir) {
  let head = ''
  try {
    head = readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim()
  } catch {
    head = '-'
  }
  return [
    head,
    statSignature(path.join(gitDir, 'HEAD')),
    statSignature(path.join(commonDir, 'packed-refs')),
    statSignature(path.join(commonDir, 'refs', 'heads')),
  ].join('|')
}

/** 从 .git/config 读取 origin 远程地址（只读）。 */
export function readRemote(commonDir) {
  try {
    const text = readFileSync(path.join(commonDir, 'config'), 'utf8')
    const m = /\[remote "origin"\]([\s\S]*?)(?=\n\[|$)/.exec(text)
    const url = m && /url\s*=\s*(.+)/.exec(m[1])
    return url ? url[1].trim() : null
  } catch {
    return null
  }
}

/**
 * 解析实际 git 目录：`.git` 目录直接用；`.git` 为文件时读 `gitdir:`（worktree / submodule）。
 * @param {string} cwd
 * @returns {string|null}
 */
export function resolveGitDir(cwd) {
  const dotGit = path.join(cwd, '.git')
  let stat
  try {
    // 不跟随 `.git` 符号链接：工作树只接受真实目录或 gitdir 指针文件，避免读取仓外元数据。
    stat = lstatSync(dotGit)
  } catch {
    return null
  }
  if (stat.isSymbolicLink()) return null
  if (stat.isDirectory()) return dotGit
  if (!stat.isFile()) return null
  try {
    const m = /^gitdir:\s*(.+)$/m.exec(readFileSync(dotGit, 'utf8'))
    if (!m) return null
    const target = m[1].trim()
    return path.isAbsolute(target) ? target : path.resolve(cwd, target)
  } catch {
    return null
  }
}

/** worktree 的 refs 在共享目录（commondir 指向主仓 .git）。 */
export function resolveCommonDir(gitDir) {
  try {
    const rel = readFileSync(path.join(gitDir, 'commondir'), 'utf8').trim()
    if (!rel) return gitDir
    return path.isAbsolute(rel) ? rel : path.resolve(gitDir, rel)
  } catch {
    return gitDir
  }
}

/** 解析 HEAD，返回当前分支名或 detached 短 SHA。 */
export function readHead(gitDir) {
  try {
    const head = readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim()
    const sym = /^ref:\s*refs\/heads\/(.+)$/.exec(head)
    if (sym) return { branch: sym[1].trim(), detached: false }
    if (/^[0-9a-f]{7,64}$/i.test(head)) return { branch: null, detached: true, sha: head.slice(0, 7) }
  } catch {
    // HEAD 缺失 / 不可读：视为未知
  }
  return { branch: null, detached: false }
}

/** 递归收集 refs/heads 下的全部分支（命名空间分支是目录）。 */
function listLooseBranches(commonDir) {
  const out = new Set()
  const headsDir = path.join(commonDir, 'refs', 'heads')
  const walk = (dir, prefix) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full, rel)
      else if (entry.isFile()) out.add(rel)
    }
  }
  walk(headsDir, '')
  return out
}

/** 解析 packed-refs（克隆 / gc 后大部分分支只在此处）。 */
function listPackedBranches(commonDir) {
  const out = new Set()
  try {
    const text = readFileSync(path.join(commonDir, 'packed-refs'), 'utf8')
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim()
      if (!line || line.startsWith('#') || line.startsWith('^')) continue
      const m = /^[0-9a-f]{7,64}\s+refs\/heads\/(.+)$/i.exec(line)
      if (m) out.add(m[1].trim())
    }
  } catch {
    // 无 packed-refs 属正常
  }
  return out
}

/**
 * 收集全部分支名（去重、稳定排序），超大仓库按采样上限裁剪但保留控制分支。
 * @param {string} commonDir
 * @returns {{ branches: string[], sampled: boolean, total: number }}
 */
export function collectBranches(commonDir) {
  const all = new Set([...listLooseBranches(commonDir), ...listPackedBranches(commonDir)])
  const sorted = [...all].sort()
  if (sorted.length <= MAX_BRANCHES) return { branches: sorted, sampled: false, total: sorted.length }
  const keep = sorted.filter((b) => CONTROL_BRANCHES.some((re) => re.test(b)))
  const rest = sorted.filter((b) => !keep.includes(b)).slice(0, Math.max(0, SAMPLE_BRANCHES - keep.length))
  return { branches: [...keep, ...rest].sort(), sampled: true, total: sorted.length }
}

/** 默认分支：main/master/trunk，其次 origin/HEAD（宽松文件或 packed-refs），再次当前分支。 */
export function inferDefaultBranch(branches, head, commonDir, fallbackCurrent = true) {
  for (const name of ['main', 'master', 'trunk']) if (branches.includes(name)) return name
  try {
    // 克隆后 origin/HEAD 通常是符号引用文件，不在 packed-refs 里。
    const loose = readFileSync(path.join(commonDir, 'refs', 'remotes', 'origin', 'HEAD'), 'utf8')
    const m = /ref:\s*refs\/remotes\/origin\/(.+)/.exec(loose)
    if (m && m[1]) return m[1].trim()
  } catch {
    // 无 loose origin/HEAD
  }
  try {
    const packed = readFileSync(path.join(commonDir, 'packed-refs'), 'utf8')
    const m = /refs\/remotes\/origin\/HEAD\s*->\s*refs\/remotes\/origin\/(.+)/.exec(packed)
    if (m && m[1]) return m[1].trim()
  } catch {
    // 无 packed-refs
  }
  return fallbackCurrent ? (head.branch ?? null) : null
}

/**
 * 只读探测仓库默认分支（供生成器避开硬编码 main）。
 * 不是 Git 仓库或读取失败时返回 null。
 * @param {string} cwd
 * @param {{ fallbackCurrent?: boolean }} [opts] 默认 true；生成器应传 false，避免把当前 feature 分支当默认分支
 * @returns {string|null}
 */
export function defaultBranchOf(cwd, opts = {}) {
  const fallbackCurrent = opts.fallbackCurrent !== false
  const gitDir = resolveGitDir(cwd)
  if (!gitDir) return null
  const commonDir = resolveCommonDir(gitDir)
  const head = readHead(gitDir)
  try {
    return inferDefaultBranch(collectBranches(commonDir).branches, head, commonDir, fallbackCurrent)
  } catch {
    return fallbackCurrent ? (head.branch ?? null) : null
  }
}
