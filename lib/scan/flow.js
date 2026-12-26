/**
 * Flow 推断与采样策略（纯函数、无 IO）：
 *   - inferFlow：依据分支命名分布、默认分支、workflow 触发分支推断 gitflow / github-flow / trunk；
 *   - planSampling / describeSampling：超大仓库采样计划与说明；
 *   - applyFlowOverride：仓库配置固定 flow 时覆盖启发式推断。
 * @module lib/scan/flow
 */

/** FR-EDGE-02：超过该提交数视为超大仓库，采样规模上调到近 200 条（仍是采样，不扫全史）。 */
export const BIG_REPO_COMMIT_THRESHOLD = 50_000
export const BIG_REPO_COMMIT_SAMPLE = 200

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
    commitLimit: bigCommits ? BIG_REPO_COMMIT_SAMPLE : 50,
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
