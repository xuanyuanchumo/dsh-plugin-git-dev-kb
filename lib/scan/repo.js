/**
 * 只读仓库上下文采集门面：组合 git-meta（`.git` 元数据）、workflows（触发分支）与 flow（纯推断/采样），
 * 带 10s TTL + 指纹缓存（FR-CTX-04），并优先经宿主 subprocess 只读执行 git。
 * 历史公共导出全部经本门面保留；详细领域逻辑见 lib/scan/{flow,git-meta,workflows}.js。
 * @module lib/scan/repo
 */

import path from 'node:path'
import { runGit } from '../git-run.js'
import { BIG_REPO_COMMIT_THRESHOLD, BIG_REPO_COMMIT_SAMPLE, inferFlow, planSampling, describeSampling, applyFlowOverride } from './flow.js'
import {
  resolveGitDir, resolveCommonDir, readHead, collectBranches, inferDefaultBranch,
  defaultBranchOf, readRemote, repoFingerprint,
} from './git-meta.js'
import { listWorkflowFiles, readWorkflowBranches } from './workflows.js'

export {
  BIG_REPO_COMMIT_THRESHOLD, BIG_REPO_COMMIT_SAMPLE, inferFlow, planSampling, describeSampling, applyFlowOverride,
  resolveGitDir, readHead, collectBranches, defaultBranchOf,
}

const MAX_COMMITS = 50
const SCAN_TTL_MS = 10_000
const SCAN_CACHE_MAX = 16
/** @type {Map<string, { at: number, fingerprint: string, value: object }>} */
const scanCache = new Map()

/** 清空扫描缓存（测试与「用户要求强制刷新」场景）。 */
export function clearScanCache() {
  scanCache.clear()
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
  const workflows = listWorkflowFiles(cwd)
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
