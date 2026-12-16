/**
 * 只读仓库上下文采集与 flow 识别。
 * 优先经宿主 ctx.subprocess / ctx.fs；服务缺失时降级到 node 只读 API 并写 WARN。
 * 本模块的纯识别逻辑（inferFlow）不依赖宿主，便于单测。
 *
 * 分支采集要点（真实仓库形态）：
 *   - refs/heads 下命名空间分支是**目录**（feature/x、release/1.0），必须递归；
 *   - 克隆 / gc 后大量分支只在 `.git/packed-refs`，refs/heads 可能只剩当前分支；
 *   - `.git` 可能是文件（worktree / submodule），指向 `gitdir:`；
 *   - 当前分支以 HEAD 为准，不能取目录遍历首项。
 * 任一缺失都会让 flow 误判（如 main + feature/* 被当成 trunk）。
 * @module lib/scan/repo
 */

import { readFileSync, existsSync, readdirSync, statSync, lstatSync } from 'node:fs'
import path from 'node:path'
import { runGit } from '../git-run.js'
import { parseYaml } from '../yaml-mini.js'

const MAX_BRANCHES = 1000
const SAMPLE_BRANCHES = 200
const MAX_COMMITS = 50
/** FR-EDGE-02：超过该提交数视为超大仓库，采样规模上调到近 200 条（仍是采样，不扫全史）。 */
export const BIG_REPO_COMMIT_THRESHOLD = 50_000
export const BIG_REPO_COMMIT_SAMPLE = 200
const GIT_TIMEOUT_MS = 1500
/** 采样时永不丢弃的控制分支：flow 判定的主要证据。 */
const CONTROL_BRANCHES = [/^main$/, /^master$/, /^trunk$/, /^develop$/, /^dev$/]

/**
 * 扫描结果缓存（FR-CTX-04）。
 *
 * 失效条件二选一，任一即可：
 *   1) 指纹变化：HEAD 内容 + HEAD / packed-refs / refs/heads 的 mtime 与大小；
 *   2) TTL 到期（默认 10s）：嵌套命名空间分支（feature/x）只改子目录 mtime，
 *      不冒泡到 refs/heads，靠指纹抓不到，TTL 兜住这类「同目录内新增分支」。
 * 代价：最多晚 10s 看到新建分支；换来每轮对话只付出一次目录遍历 + 一次 git log 子进程。
 */
const SCAN_TTL_MS = 10_000
const SCAN_CACHE_MAX = 16
/** @type {Map<string, { at: number, fingerprint: string, value: object }>} */
const scanCache = new Map()

/** 清空扫描缓存（测试与「用户要求强制刷新」场景）。 */
export function clearScanCache() {
  scanCache.clear()
}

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
function repoFingerprint(gitDir, commonDir) {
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

/**
 * 依据分支命名分布、默认分支、workflow 触发分支推断 flow。
 * @param {{ branches?: string[], defaultBranch?: string, workflows?: string[], workflowBranches?: string[] }} ctx
 * @returns {{ flow: string, targetBranch: string|null, confidence: number, fallback: boolean, mixed: boolean, signals: object }}
 */
export function inferFlow(ctx) {
  const branches = ctx.branches ?? []
  const workflowBranches = ctx.workflowBranches ?? []
  const has = (re) => branches.some((b) => re.test(b))
  // workflow 触发分支是弱信号：CI 明确在 develop/release/hotfix 上跑，通常说明团队采用 GitFlow。
  const workflowGitflow = workflowBranches.some((b) => /^(develop|release\/|hotfix\/)/.test(String(b))) ? 0.2 : 0
  const gitflowScore = Math.min(1, (has(/^develop$/) ? 0.4 : 0) + (has(/^release\//) ? 0.3 : 0) + (has(/^hotfix\//) ? 0.3 : 0) + workflowGitflow)
  const githubScore = has(/^feature\//) && !has(/^develop$/) ? (has(/^main$/) || has(/^master$/) ? 0.8 : 0.5) : 0
  // trunk 只在没有任何 gitflow/github-flow 证据时成立，避免与 github-flow 抢分。
  const trunkScore = (has(/^main$/) || has(/^master$/)) && !has(/^develop$/) && !has(/^release\//) && !has(/^feature\//) ? 0.6 : 0
  const best = Math.max(gitflowScore, githubScore, trunkScore)
  const signals = { gitflow: gitflowScore, github: githubScore, trunk: trunkScore, workflow: workflowGitflow }
  if (best < 0.4) {
    return { flow: 'unknown', targetBranch: ctx.defaultBranch ?? null, confidence: 0, fallback: true, mixed: false, signals }
  }
  const positive = Object.values(signals).filter((x) => x > 0).length
  const mixed = positive > 1
  if (gitflowScore === best) return { flow: 'gitflow', targetBranch: 'develop', confidence: Number(best.toFixed(2)), fallback: false, mixed, signals }
  if (githubScore === best) return { flow: 'github-flow', targetBranch: ctx.defaultBranch ?? 'main', confidence: Number(best.toFixed(2)), fallback: false, mixed, signals }
  return { flow: 'trunk', targetBranch: ctx.defaultBranch ?? 'main', confidence: Number(best.toFixed(2)), fallback: false, mixed, signals }
}

/** 从 .git/config 读取 origin 远程地址（只读）。 */
function readRemote(gitDir) {
  try {
    const text = readFileSync(path.join(gitDir, 'config'), 'utf8')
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
    stat = statSync(dotGit)
  } catch {
    return null
  }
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
function resolveCommonDir(gitDir) {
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

/** 从 workflow 的 on.push / on.pull_request 提取触发分支（只读，最多 20 个文件）。 */
function readWorkflowBranches(cwd, files) {
  const out = new Set()
  for (const file of files.slice(0, 20)) {
    try {
      const full = path.join(cwd, '.github', 'workflows', file)
      const st = lstatSync(full)
      if (!st.isFile() || st.size > 512 * 1024) continue
      const doc = parseYaml(readFileSync(full, 'utf8'))
      const on = doc?.on
      if (!on || typeof on !== 'object') continue
      for (const event of ['push', 'pull_request', 'pull_request_target']) {
        const branches = on[event]?.branches
        if (Array.isArray(branches)) for (const b of branches) out.add(String(b))
      }
    } catch {
      // 单个 workflow 解析失败不影响整体扫描
    }
  }
  return [...out]
}

/** 默认分支：main/master/trunk，其次 origin/HEAD（宽松文件或 packed-refs），再次当前分支。 */
function inferDefaultBranch(branches, head, commonDir, fallbackCurrent = true) {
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

/**
 * 采样计划（纯函数，FR-EDGE-02）：
 *   - 提交数 > 50000：视为超大仓库，只取近 200 条（默认 50 条），并明示采样；
 *   - 分支数超上限：由 collectBranches 采样，这里只负责把结论并进 note；
 *   - 提交数未知（git 不可用 / 超时）：按默认 50 条，不声称「已采样」。
 * @param {{ commitCount?: number|null, branchSampled?: boolean, branchTotal?: number }} ctx
 */
export function planSampling({ commitCount = null, branchSampled = false, branchTotal = 0 } = {}) {
  const known = Number.isFinite(commitCount) && commitCount >= 0
  const bigCommits = known && commitCount > BIG_REPO_COMMIT_THRESHOLD
  return {
    commitLimit: bigCommits ? BIG_REPO_COMMIT_SAMPLE : MAX_COMMITS,
    commitCount: known ? commitCount : null,
    bigCommits,
    branchSampled: Boolean(branchSampled),
    branchTotal: branchTotal || 0,
    sampled: bigCommits || Boolean(branchSampled),
  }
}

/** 采样说明文案：只在真的降级时出现，避免小仓库被无故标注。 */
export function describeSampling(plan) {
  if (!plan?.sampled) return null
  const parts = []
  if (plan.bigCommits) parts.push(`${plan.commitCount} 条提交`)
  if (plan.branchSampled) parts.push(`${plan.branchTotal} 个分支`)
  const scope = [plan.commitLimit ? `近 ${plan.commitLimit} 条提交` : null, plan.branchSampled ? '活跃分支' : null].filter(Boolean)
  return `仓库规模较大（${parts.join(' / ')}），已启用采样模式：${scope.join(' + ')}`
}

/**
 * 只读统计 HEAD 可达提交数（FR-EDGE-02 阈值输入）。
 * 失败或超时返回 null：宁可不知道规模，也不要阻塞扫描。
 * @param {string} cwd
 * @param {{ subprocess?: any }} host
 * @returns {Promise<number|null>}
 */
async function countCommits(cwd, host = {}) {
  const res = await runGit(['git', 'rev-list', '--count', 'HEAD'], { cwd, host, maxBytes: 4096 })
  if (!res.ok) return null
  const n = Number.parseInt(String(res.text ?? '').trim(), 10)
  return Number.isFinite(n) && n >= 0 ? n : null
}

/**
 * 只读采样近期 commit subject（FR-EDGE-02 数据源）。
 * 优先宿主 `ctx.subprocess`（官方 subprocess 子系统：显式 argv/stdio/graceMs，argv 绝不经 shell）；
 * 服务缺失时降级 `node:child_process` 只读执行并记 WARN（FR-HOST-08）。任何失败返回 []，不抛异常。
 * @param {string} cwd
 * @param {{ subprocess?: any, logger?: any }} host
 * @param {number} [limit] 采样条数（默认 50；超大仓库 200）
 * @returns {Promise<string[]>}
 */
async function readRecentCommits(cwd, host = {}, limit = MAX_COMMITS) {
  const n = Number.isFinite(limit) && limit > 0 ? String(Math.trunc(limit)) : String(MAX_COMMITS)
  const res = await runGit(['git', 'log', '-n', n, '--pretty=%s'], { cwd, host, maxBytes: 65536 })
  if (!res.ok) return []
  return String(res.text ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
}

/**
 * 用仓库配置固定 flow（配置键 `flow`）：推断只是启发式，团队明确声明时以声明为准。
 * 纯函数：不修改入参；targetBranch 按模型取 develop / 默认分支。
 * @param {object} result scanRepo 返回值
 * @param {string} [flow]
 */
export function applyFlowOverride(result, flow) {
  const FLOWS = new Set(['gitflow', 'github-flow', 'trunk'])
  if (!result?.ok || !FLOWS.has(flow) || result.flow === flow) return result
  const note = `flow 由仓库配置固定为 ${flow}（原推断 ${result.flow}）`
  return {
    ...result,
    flow,
    targetBranch: flow === 'gitflow' ? 'develop' : result.defaultBranch ?? 'main',
    confidence: 1,
    fallback: false,
    mixed: false,
    configuredFlow: true,
    note: result.note ? `${note}；${result.note}` : note,
  }
}

/**
 * 采集仓库上下文（只读）。宿主服务缺失时降级。
 * @param {{ subprocess?: any, fs?: any, cwd?: string, logger?: any }} host
 */
export async function scanRepo(host = {}) {
  const cwd = host.cwd ?? process.cwd()
  const gitDir = resolveGitDir(cwd)
  if (!gitDir) {
    return { ok: false, code: 'GITKB_1001', flow: 'unknown', fallback: true, mixed: false }
  }
  const commonDir = resolveCommonDir(gitDir)
  const cacheKey = path.resolve(cwd)
  const fingerprint = repoFingerprint(gitDir, commonDir)
  const cached = scanCache.get(cacheKey)
  if (cached && cached.fingerprint === fingerprint && Date.now() - cached.at < SCAN_TTL_MS) {
    return { ...cached.value, cached: true }
  }
  const head = readHead(gitDir)
  let collected = { branches: [], sampled: false, total: 0 }
  try {
    collected = collectBranches(commonDir)
  } catch (err) {
    if (err?.code === 'EACCES' || err?.code === 'EPERM') {
      return { ok: false, code: 'GITKB_1002', flow: 'unknown', fallback: true, mixed: false }
    }
    host.logger?.warn?.('git-dev-kb: 读取 .git 元数据失败，降级为 unknown')
  }
  // HEAD 指向的分支可能尚未出现在 refs（新建未提交）或只在 packed-refs 之外，补齐。
  if (head.branch && !collected.branches.includes(head.branch)) {
    collected.branches = [...collected.branches, head.branch].sort()
  }
  const branches = collected.branches
  const defaultBranch = inferDefaultBranch(branches, head, commonDir)
  const wfDir = path.join(cwd, '.github', 'workflows')
  const workflows = existsSync(wfDir) ? readdirSync(wfDir).filter((f) => /\.ya?ml$/.test(f)) : []
  const workflowBranches = readWorkflowBranches(cwd, workflows)
  const inferred = inferFlow({ branches, defaultBranch, workflows, workflowBranches })
  const commitCount = await countCommits(cwd, host)
  const plan = planSampling({ commitCount, branchSampled: collected.sampled, branchTotal: collected.total })
  const recentCommits = await readRecentCommits(cwd, host, plan.commitLimit)
  let note = inferred.mixed ? '检测到混合流特征，请确认目标分支策略' : describeSampling(plan)
  if (!note && recentCommits.length === 0 && branches.length <= 1) note = '仓库无历史数据，采用团队默认规范'
  if (!note && head.detached) note = `当前处于 detached HEAD（${head.sha ?? '?'}），分支判定以默认分支为准`
  const result = {
    ok: true,
    currentBranch: head.branch ?? null,
    detached: head.detached,
    headSha: head.sha ?? null,
    branches,
    defaultBranch,
    workflows,
    workflowBranches,
    remote: readRemote(commonDir),
    recentCommits,
    commitCount: plan.commitCount,
    commitLimit: plan.commitLimit,
    commitSampled: plan.bigCommits,
    sampled: plan.sampled,
    note,
    ...inferred,
  }
  // LRU 简易实现：超出上限先淘汰最早写入的一项（cwd 数量通常个位数）。
  if (scanCache.size >= SCAN_CACHE_MAX) scanCache.delete(scanCache.keys().next().value)
  scanCache.set(cacheKey, { at: Date.now(), fingerprint, value: result })
  return result
}
