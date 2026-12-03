/**
 * 插件入口：单行组合。导出 name / inject / Config / apply。
 * 所有注册经 ctx.effect，卸载自动撤销；服务缺失显式降级并写 WARN。
 * @module lib/index
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { tools } from './tools.js'
import { createGate } from './gate/index.js'
import { mountCommands } from './commands/index.js'
import { mountPrompt } from './prompt/index.js'
import { recordGateDecision } from './events/index.js'
import { assertHostFloor } from './host-floor.js'
import { KB_ROOT } from './kb-search.js'
import { setHostVersion } from './kb-version.js'
import { parseFrontmatter } from './yaml-mini.js'
import { loadRepoConfig } from './repo-config.js'
import { check } from './check/index.js'

export { Config } from './config.js'
export const name = 'dsh-plugin-git-dev-kb'
export const inject = ['tools', 'skills']

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SKILL_PATH = path.resolve(HERE, '..', 'skills', 'git-dev-kb.md')
/** Markdown 正文里注入的路径必须用正斜杠，Windows 反斜杠会破坏转义。 */
const KB_ROOT_POSIX = KB_ROOT.replaceAll('\\', '/')

/**
 * @param {any} ctx Cordis 上下文
 * @param {object} config 经 Config 校验后的配置
 */
export async function apply(ctx, config = {}) {
  const { version } = await assertHostFloor(ctx)
  setHostVersion(version)

  // 工具注册（零依赖原始 JSON Schema 形态）。
  if (ctx.tools?.register) {
    for (const tool of tools) {
      if (tool.name === 'gitkb_search' && config.search?.enabled === false) continue
      if (tool.name === 'gitkb_check' && config.check?.enabled === false) continue
      if (tool.name === 'gitkb_audit' && config.audit?.enabled === false) continue
      ctx.effect(() => ctx.tools.register(tool), `git-dev-kb: tool ${tool.name}`)
    }
  } else {
    ctx.logger?.warn?.('git-dev-kb: ctx.tools 不可用，工具未注册；技能仍可引导文件检索兜底')
  }

  // 技能注册：正文占位符替换为真实绝对路径。
  if (ctx.skills?.register) {
    try {
      const { data, body } = parseFrontmatter(readFileSync(SKILL_PATH, 'utf8'))
      ctx.effect(() => ctx.skills.register({
        name: data.name ?? 'git-dev-kb',
        description: data.description ?? 'Git/CI 规范检索与前置校验',
        whenToUse: data.whenToUse ?? '写 commit、开 PR、配 workflow 时',
        source: 'runtime',
        content: body.replaceAll('{{KB_ROOT}}', KB_ROOT_POSIX),
        resourceBase: { kind: 'directory', path: KB_ROOT },
      }), 'git-dev-kb: register skill')
    } catch {
      ctx.logger?.warn?.('git-dev-kb: 技能文件缺失，技能未注册')
    }
  } else {
    ctx.logger?.warn?.('git-dev-kb: ctx.skills 不可用，技能未注册')
  }

  // 提交门禁（默认关闭）。waterfall 监听器在所有分支都必须调用 next() 委托。
  if (typeof ctx.on === 'function') {
    const repo = loadRepoConfig(process.cwd(), { logger: ctx.logger })
    const gateConfig = { ...(config.gate ?? {}), ...(repo.config.gate ?? {}) }
    const gate = createGate(gateConfig, {
      logger: ctx.logger,
      onDecision: (decision) => recordGateDecision(ctx, decision),
      check: (target, content) => check(target, content, { config: repo.config }),
    })
    ctx.effect(() => ctx.on('tools/pre-execute', gate), 'git-dev-kb: pre-execute gate')
  } else {
    ctx.logger?.warn?.('git-dev-kb: ctx.on 不可用，提交门禁未挂载')
  }

  mountCommands(ctx, config)
  mountPrompt(ctx, config.prompt ?? {})
}
