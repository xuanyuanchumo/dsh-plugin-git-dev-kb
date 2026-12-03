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
import { makeError, CODES } from '../errors.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const RULES_PATH = path.resolve(HERE, '..', '..', 'kb', 'meta', 'rules.json')

/** 加载团队规则覆盖（构建期由 rules/*.yaml 编译）；缺失返回 {}。 */
export function loadRules() {
  try {
    return JSON.parse(readFileSync(RULES_PATH, 'utf8'))
  } catch {
    return {}
  }
}

const TARGETS = ['commit', 'branch', 'pr', 'workflow', 'secret', 'gitattributes', 'codeowners']

/**
 * 统一校验入口。
 * @param {string} target commit | branch | pr | workflow | secret | gitattributes | codeowners
 * @param {string} content
 * @param {{ rules?: object, meta?: object }} [opts]
 */
export function check(target, content, opts = {}) {
  if (!TARGETS.includes(target)) {
    return makeError(CODES.EMPTY_INPUT, `不支持的校验目标 "${target}"`, { fallback: `支持：${TARGETS.join(', ')}`, degraded: false })
  }
  if (typeof content !== 'string' || content.trim() === '') {
    return makeError(CODES.EMPTY_INPUT, '待校验内容为空', { fallback: '提供非空文本', degraded: false })
  }
  const rules = opts.rules ?? loadRules()
  switch (target) {
    case 'commit': return checkCommit(content, rules.commit ?? {})
    case 'branch': return checkBranch(content, rules.branch ?? {})
    case 'pr': return checkPr(content, { ...(rules.pr ?? {}), ...(opts.meta ?? {}) })
    case 'workflow': return checkWorkflow(content)
    case 'secret': return checkSecret(content, rules.secret ?? {})
    case 'gitattributes': return checkGitattributes(content)
    case 'codeowners': return checkCodeowners(content)
    default: return makeError(CODES.EMPTY_INPUT, '未知目标', { degraded: false })
  }
}

export { TARGETS, checkCommit, checkBranch, checkPr, checkWorkflow, checkSecret, checkGitattributes, checkCodeowners }
