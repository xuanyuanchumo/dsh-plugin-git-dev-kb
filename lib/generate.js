/**
 * 分支名生成（需求 FR-GEN-01）。纯函数，不访问文件系统。
 *
 * 目标：生成即合规——先按 flow 允许的类型拼装，再交给 checkBranch 复验；
 * 调用方负责冲突检测（需要仓库分支列表）。
 *
 * @module lib/generate
 */

import { checkBranch } from './check/branch.js'

/** 生成器支持的类型（与内置正则一致）。 */
export const BRANCH_TYPES = ['feature', 'bugfix', 'hotfix', 'release']
const FLOW_TYPES = {
  gitflow: BRANCH_TYPES,
  'github-flow': ['feature', 'release', 'bugfix'],
  trunk: ['feature'],
}
const ISSUE_RE = /^[A-Z][A-Z0-9]*-\d+$/
const VERSION_RE = /^\d+\.\d+(\.\d+)?$/
const MAX_LEN = 80

/**
 * 把任意标题转成合规 slug：小写、非字母数字折叠为连字符、去首尾与重复连字符。
 * @param {string} input
 */
export function slugify(input) {
  return String(input ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 40)
    .replace(/-+$/g, '')
}

/**
 * 生成分支名并自校验。
 * @param {{ type?: string, issue?: string, slug?: string, version?: string, flow?: string, patterns?: Record<string,string> }} input
 * @returns {{ ok: boolean, name: string, error: string|null, violations?: object[] }}
 */
export function generateBranchName(input = {}) {
  const flow = input.flow ?? 'gitflow'
  const allowed = FLOW_TYPES[flow] ?? BRANCH_TYPES
  const type = String(input.type ?? '').trim().toLowerCase()
  if (!allowed.includes(type)) {
    return { ok: false, name: '', error: `flow=${flow} 不支持类型 "${type || '?'}"，可选：${allowed.join(' / ')}` }
  }
  let name = ''
  if (type === 'release') {
    const version = String(input.version ?? input.issue ?? '').trim().replace(/^v/i, '')
    if (!VERSION_RE.test(version)) return { ok: false, name: '', error: 'release 需要版本号，如 1.4.0' }
    name = `release/${version}`
  } else {
    const issue = String(input.issue ?? '').trim().toUpperCase()
    if (!ISSUE_RE.test(issue)) return { ok: false, name: '', error: 'issue 需要形如 ABC-123 的编号' }
    const slug = slugify(input.slug)
    if (slug.length < 3) return { ok: false, name: '', error: 'slug 至少 3 个字符（字母/数字/连字符）' }
    name = `${type}/${issue}-${slug}`
  }
  if (name.length > MAX_LEN) return { ok: false, name: '', error: `分支名超过 ${MAX_LEN} 字符，请缩短 slug` }
  const res = checkBranch(name, { flow, ...(input.patterns ? { patterns: input.patterns } : {}) })
  if (!res.ok) {
    return { ok: false, name, error: '生成结果未通过命名规则（可能配置了自定义 patterns）', violations: res.violations }
  }
  return { ok: true, name, error: null }
}

/**
 * 冲突消解：已存在时追加 -2、-3…（最多到 -9），找不到空位返回原名的冲突提示。
 * @param {string} name 已通过校验的名称
 * @param {Iterable<string>} existing 现有分支名（可含 origin/ 前缀）
 * @returns {{ name: string, conflict: boolean, tries: number }}
 */
export function resolveBranchConflict(name, existing = []) {
  const taken = new Set([...existing].map((x) => String(x).replace(/^origin\//, '')))
  if (!taken.has(name)) return { name, conflict: false, tries: 0 }
  for (let i = 2; i <= 9; i++) {
    const candidate = `${name}-${i}`
    if (!taken.has(candidate)) return { name: candidate, conflict: true, tries: i - 1 }
  }
  return { name, conflict: true, tries: 9 }
}

/** 供命令层复用的类型清单。 */
export function branchTypesForFlow(flow) {
  return FLOW_TYPES[flow] ?? BRANCH_TYPES
}
