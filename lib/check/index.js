/**
 * 校验引擎入口：按 target 分发，复用各纯函数核心。
 * 工具、命令、门禁、审计共用此入口，避免多份实现漂移。
 * @module lib/check
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { checkCommit } from './commit.js'
import { checkBranch } from './branch.js'
import { checkPr } from './pr.js'
import { checkWorkflow } from './workflow.js'
import { checkSecret } from './secret.js'
import { checkGitattributes } from './gitattributes.js'
import { checkCodeowners } from './codeowners.js'
import { checkPackage } from './package.js'
import { checkNpmrc } from './npmrc.js'
import { makeError, CODES } from '../errors.js'
import { mergeRules, applyCheckConfig } from '../repo-config.js'
import { runCustomRules } from '../custom-rules.js'
import { TARGETS } from '../targets.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const RULES_PATH = path.resolve(HERE, '..', '..', 'kb', 'meta', 'rules.json')

/** 加载团队规则覆盖（构建期由 rules/*.yaml 编译）；缺失返回 {}。规则文件在进程内只读，缓存解析结果。 */
let rulesCache = null
export function loadRules() {
  if (rulesCache) return rulesCache
  try {
    rulesCache = JSON.parse(readFileSync(RULES_PATH, 'utf8'))
  } catch {
    rulesCache = {}
  }
  return rulesCache
}

/** 测试/热更新场景清空规则缓存；正常运行时不需要。 */
export function clearRulesCache() {
  rulesCache = null
}

/**
 * 空内容本身即结论的目标：空 `.gitattributes` / `CODEOWNERS` 是明确的违规信号（EOL-000 / CO-000）。
 * 若在入口统一以“内容为空”拒绝，这两条规则将永远不可达（历史缺陷），故单独放行。
 */
const EMPTY_IS_VERDICT = new Set(['gitattributes', 'codeowners'])

/**
 * 统一校验入口。
 * @param {string} target 受支持目标见 lib/targets.js
 * @param {string} content
 * @param {{ rules?: object, meta?: object, config?: object }} [opts] config 为仓库级配置
 */
export function check(target, content, opts = {}) {
  if (!TARGETS.includes(target)) {
    return makeError(CODES.EMPTY_INPUT, `不支持的校验目标 "${target}"`, { fallback: `支持：${TARGETS.join(', ')}`, degraded: false })
  }
  if (typeof content !== 'string') {
    return makeError(CODES.EMPTY_INPUT, '待校验内容为空', { fallback: '提供非空文本', degraded: false })
  }
  if (content.trim() === '' && !EMPTY_IS_VERDICT.has(target)) {
    return makeError(CODES.EMPTY_INPUT, '待校验内容为空', { fallback: '提供非空文本', degraded: false })
  }
  const baseRules = opts.rules ?? loadRules()
  const rules = opts.config ? mergeRules(baseRules, opts.config) : baseRules
  if (rules.secret?.enabled === false && target === 'secret') {
    return { target, ok: true, violations: [], skipped: true }
  }
  let result
  switch (target) {
    case 'commit': result = checkCommit(content, rules.commit ?? {}); break
    case 'branch': result = checkBranch(content, rules.branch ?? {}); break
    case 'pr': result = checkPr(content, { ...(rules.pr ?? {}), ...(opts.meta ?? {}) }); break
    case 'workflow': result = checkWorkflow(content); break
    case 'secret': result = checkSecret(content, rules.secret ?? {}); break
    case 'gitattributes': result = checkGitattributes(content); break
    case 'codeowners': result = checkCodeowners(content); break
    case 'package': result = checkPackage(content); break
    case 'npmrc': result = checkNpmrc(content); break
    default: return makeError(CODES.EMPTY_INPUT, '未知目标', { degraded: false })
  }
  // 自定义规则（FR-CF-03）在配置应用之前并入：disabled / severity 覆盖对它们同样生效，
  // ok 由 applyCheckConfig 统一重算（自定义 error 规则可以真正挡住门禁）。
  const custom = runCustomRules(target, content, opts.config?.custom?.rules)
  if (custom.length) result = { ...result, violations: [...(result.violations ?? []), ...custom] }
  return opts.config ? applyCheckConfig(result, opts.config) : result
}

export { TARGETS, checkCommit, checkBranch, checkPr, checkWorkflow, checkSecret, checkGitattributes, checkCodeowners, checkPackage, checkNpmrc }
