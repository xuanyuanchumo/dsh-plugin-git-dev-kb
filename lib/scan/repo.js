/**
 * 只读仓库上下文采集与 flow 识别。
 * 优先经宿主 ctx.subprocess / ctx.fs；服务缺失时降级到 node 只读 API 并写 WARN。
 * 本模块的纯识别逻辑（inferFlow）不依赖宿主，便于单测。
 * @module lib/scan/repo
 */

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'

const MAX_BRANCHES = 1000
const SAMPLE_BRANCHES = 200
const MAX_COMMITS = 50
const GIT_TIMEOUT_MS = 1500

/**
 * 依据分支命名分布、默认分支、workflow 触发分支推断 flow。
 * @param {{ branches?: string[], defaultBranch?: string, workflows?: string[] }} ctx
 * @returns {{ flow: string, targetBranch: string|null, confidence: number, fallback: boolean, mixed: boolean, signals: object }}
 */
export function inferFlow(ctx) {
  const branches = ctx.branches ?? []
  const has = (re) => branches.some((b) => re.test(b))
  const gitflowScore = (has(/^develop$/) ? 0.4 : 0) + (has(/^release\//) ? 0.3 : 0) + (has(/^hotfix\//) ? 0.3 : 0)
  const githubScore = has(/^feature\//) && !has(/^develop$/) ? (has(/^main$/) || has(/^master$/) ? 0.8 : 0.5) : 0
  // trunk 只在没有任何 gitflow/github-flow 证据时成立，避免与 github-flow 抢分。
  const trunkScore = (has(/^main$/) || has(/^master$/)) && !has(/^develop$/) && !has(/^release\//) && !has(/^feature\//) ? 0.6 : 0
  const best = Math.max(gitflowScore, githubScore, trunkScore)
  const signals = { gitflow: gitflowScore, github: githubScore, trunk: trunkScore }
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
 * 只读采样近期 commit subject（FR-EDGE-02 数据源）。
 * 优先宿主 `ctx.subprocess`（官方 subprocess 子系统：显式 argv/stdio/graceMs，argv 绝不经 shell）；
 * 服务缺失时降级 `node:child_process` 只读执行并记 WARN（FR-HOST-08）。任何失败返回 []，不抛异常。
 * @param {string} cwd
 * @param {{ subprocess?: any, logger?: any }} host
 * @returns {Promise<string[]>}
 */
async function readRecentCommits(cwd, host = {}) {
  const toSubjects = (text) => String(text ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)

  if (typeof host.subprocess?.spawn === 'function') {
    try {
      const handle = host.subprocess.spawn({
        argv: ['git', 'log', '-n', String(MAX_COMMITS), '--pretty=%s'],
        cwd,
        stdio: { stdin: 'ignore', stdout: { maxBytes: 65536 }, stderr: { maxBytes: 8192 } },
        graceMs: 1000,
        signal: AbortSignal.timeout(GIT_TIMEOUT_MS),
      })
      await handle.done
      return toSubjects(handle.collected?.stdout?.readFrom(0)?.text)
    } catch {
      return []
    }
  }

  host.logger?.warn?.('git-dev-kb: ctx.subprocess 不可用，提交采样降级 node:child_process（只读）')
  try {
    const out = execFileSync('git', ['log', '-n', String(MAX_COMMITS), '--pretty=%s'], {
      cwd,
      timeout: GIT_TIMEOUT_MS,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    })
    return toSubjects(out)
  } catch {
    return []
  }
}

/**
 * 采集仓库上下文（只读）。宿主服务缺失时降级。
 * @param {{ subprocess?: any, fs?: any, cwd?: string, logger?: any }} host
 */
export async function scanRepo(host = {}) {
  const cwd = host.cwd ?? process.cwd()
  const gitDir = path.join(cwd, '.git')
  if (!existsSync(gitDir)) {
    return { ok: false, code: 'GITKB_1001', flow: 'unknown', fallback: true, mixed: false }
  }
  let branches = []
  let defaultBranch = null
  let sampled = false
  try {
    const head = readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim()
    const current = head.replace('ref: refs/heads/', '')
    const headsDir = path.join(gitDir, 'refs', 'heads')
    if (existsSync(headsDir)) branches = readdirSync(headsDir).filter((name) => statSync(path.join(headsDir, name)).isFile())
    if (current && !branches.includes(current)) branches.push(current)
    defaultBranch = branches.includes('main') ? 'main' : branches.includes('master') ? 'master' : null
    if (branches.length > MAX_BRANCHES) {
      branches = branches.slice(0, SAMPLE_BRANCHES)
      sampled = true
    }
  } catch (err) {
    if (err?.code === 'EACCES' || err?.code === 'EPERM') {
      return { ok: false, code: 'GITKB_1002', flow: 'unknown', fallback: true, mixed: false }
    }
    host.logger?.warn?.('git-dev-kb: 读取 .git 元数据失败，降级为 unknown')
  }
  const wfDir = path.join(cwd, '.github', 'workflows')
  const workflows = existsSync(wfDir) ? readdirSync(wfDir).filter((f) => /\.ya?ml$/.test(f)) : []
  const inferred = inferFlow({ branches, defaultBranch, workflows })
  const recentCommits = await readRecentCommits(cwd, host)
  let note = inferred.mixed ? '检测到混合流特征，请确认目标分支策略' : sampled ? '仓库规模较大，已启用分支采样模式' : null
  if (!note && recentCommits.length === 0 && branches.length <= 1) note = '仓库无历史数据，采用团队默认规范'
  return {
    ok: true,
    currentBranch: branches[0] ?? null,
    branches,
    defaultBranch,
    workflows,
    remote: readRemote(gitDir),
    recentCommits,
    sampled,
    note,
    ...inferred,
  }
}
