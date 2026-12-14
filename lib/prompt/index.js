/**
 * 系统提示硬规则摘要 + 会话上下文注入。
 * 经 ctx.systemPrompt.section 注入 ≤400 token；可关。缺失服务时降级。
 * @module lib/prompt
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { live } from '../live.js'
import { getService } from '../ctx-get.js'
import { safeEffect, safeRegister } from '../host-probe.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const HARD_RULES = path.resolve(HERE, '..', '..', 'prompts', 'hard-rules.md')
const SECTION_NAME = 'git-dev-kb:hard-rules'
const ORDER = 3300

/**
 * @param {any} ctx
 * @param {{ enabled?: boolean }} config
 */
export function mountPrompt(ctx, config = {}) {
  if (live(config.enabled) === false) return
  const logger = getService(ctx, 'logger')
  const systemPrompt = getService(ctx, 'systemPrompt')
  if (!systemPrompt?.section) {
    logger?.warn?.('git-dev-kb: ctx.systemPrompt 不可用，跳过提示注入')
    return
  }
  let text = ''
  try {
    text = readFileSync(HARD_RULES, 'utf8').trim()
  } catch {
    logger?.warn?.('git-dev-kb: prompts/hard-rules.md 缺失，跳过提示注入')
    return
  }
  const effect = safeEffect(ctx)
  effect(() => safeRegister(() => systemPrompt.section({ name: SECTION_NAME, order: ORDER, text }), '提示段', logger), 'git-dev-kb: prompt section')
}
