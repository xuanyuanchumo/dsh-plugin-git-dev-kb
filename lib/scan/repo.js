/**
 * 只读仓库上下文采集与 flow 识别。
 * 优先经宿主 ctx.subprocess / ctx.fs；服务缺失时降级到 node 只读 API 并写 WARN。
 * 本模块的纯识别逻辑（inferFlow）不依赖宿主，便于单测。
 * @module lib/scan/repo
 */

/**
 * 依据分支命名分布、默认分支、workflow 触发分支推断 flow。
 * @param {{ branches?: string[], defaultBranch?: string, workflows?: string[] }} ctx
 * @returns {{ flow: string, targetBranch: string|null, confidence: number, fallback: boolean }}
 */
export function inferFlow(ctx) {
  const branches = ctx.branches ?? []
  const has = (re) => branches.some((b) => re.test(b))
  const gitflowScore = (has(/^develop$/) ? 0.4 : 0) + (has(/^release\//) ? 0.3 : 0) + (has(/^hotfix\//) ? 0.3 : 0)
  const githubScore = has(/^feature\//) && !has(/^develop$/) ? (has(/^main$/) || has(/^master$/) ? 0.8 : 0.5) : 0
  // trunk 只在没有任何 gitflow/github-flow 证据时成立，避免与 github-flow 抢分。
  const trunkScore = (has(/^main$/) || has(/^master$/)) && !has(/^develop$/) && !has(/^release\//) && !has(/^feature\//) ? 0.6 : 0
  const best = Math.max(gitflowScore, githubScore, trunkScore)
  if (best < 0.4) {
    return { flow: 'unknown', targetBranch: ctx.defaultBranch ?? null, confidence: 0, fallback: true }
  }
  if (gitflowScore === best) return { flow: 'gitflow', targetBranch: 'develop', confidence: Number(best.toFixed(2)), fallback: false }
  if (githubScore === best) return { flow: 'github-flow', targetBranch: ctx.defaultBranch ?? 'main', confidence: Number(best.toFixed(2)), fallback: false }
  return { flow: 'trunk', targetBranch: ctx.defaultBranch ?? 'main', confidence: Number(best.toFixed(2)), fallback: false }
}

/**
 * 采集仓库上下文（只读）。宿主服务缺失时降级。
 * @param {{ subprocess?: any, fs?: any, cwd?: string, logger?: any }} host
 */
export async function scanRepo(host = {}) {
  const { existsSync, readFileSync, readdirSync } = await import('node:fs')
  const path = await import('node:path')
  const cwd = host.cwd ?? process.cwd()
  const gitDir = path.join(cwd, '.git')
  if (!existsSync(gitDir)) {
    return { ok: false, code: 'GITKB_1001', flow: 'unknown', fallback: true }
  }
  let branches = []
  let defaultBranch = null
  try {
    const head = readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim()
    const current = head.replace('ref: refs/heads/', '')
    const headsDir = path.join(gitDir, 'refs', 'heads')
    if (existsSync(headsDir)) branches = readdirSync(headsDir)
    if (current && !branches.includes(current)) branches.push(current)
    defaultBranch = branches.includes('main') ? 'main' : branches.includes('master') ? 'master' : null
  } catch {
    host.logger?.warn?.('git-dev-kb: 读取 .git 元数据失败，降级为 unknown')
  }
  const wfDir = path.join(cwd, '.github', 'workflows')
  const workflows = existsSync(wfDir) ? readdirSync(wfDir).filter((f) => /\.ya?ml$/.test(f)) : []
  const inferred = inferFlow({ branches, defaultBranch, workflows })
  return { ok: true, currentBranch: branches[0] ?? null, branches, defaultBranch, workflows, ...inferred }
}
