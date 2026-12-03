/**
 * 斜杠命令：经 ctx.commands 注册，不产生模型轮次，结果直出 UI。
 * 口径与同名工具一致（复用 check / search / scan 核心）。
 * @module lib/commands
 */

import { check } from '../check/index.js'
import { search } from '../kb-search.js'
import { scanRepo } from '../scan/repo.js'
import { auditRepo } from '../audit/repo.js'

/**
 * @param {any} ctx Cordis 上下文
 * @param {{ enabled?: boolean }} config
 */
export function mountCommands(ctx, config = {}) {
  if (config.enabled === false || !ctx.commands?.register) {
    ctx.logger?.warn?.('git-dev-kb: ctx.commands 不可用，斜杠命令未注册')
    return
  }
  const defs = [
    {
      name: 'gitkb-check',
      description: '校验 commit / 分支名 / PR 元信息 / workflow / .gitattributes / CODEOWNERS',
      input: { hint: 'commit|branch|pr <内容>' },
      handler: async ({ rawInput }) => {
        const [target, ...rest] = String(rawInput ?? '').trim().split(/\s+/)
        const res = check(target, rest.join(' '))
        return { kind: res.ok ? 'success' : 'error', text: res.text ?? JSON.stringify(res) }
      },
    },
    {
      name: 'gitkb-search',
      description: '检索团队规范',
      input: { hint: '<问题>' },
      handler: async ({ rawInput }) => {
        const res = search(String(rawInput ?? ''))
        return { kind: 'success', text: res.hits.map((h) => `[kb:${h.id}@${h.version}] ${h.title}`).join('\n') || res.note }
      },
    },
    {
      name: 'gitkb-scan',
      description: '扫描当前仓库 flow',
      handler: async () => {
        const res = await scanRepo({})
        return { kind: 'success', text: `flow=${res.flow} target=${res.targetBranch ?? '?'}` }
      },
    },
    {
      name: 'gitkb-audit',
      description: '审计当前仓库的规范设施并给出评分',
      handler: async () => {
        const res = await auditRepo({ repoPath: process.cwd() })
        return { kind: res.ok ? 'success' : 'error', text: `score=${res.score}/100 findings=${res.findings.length}` }
      },
    },
  ]
  for (const def of defs) {
    ctx.effect(() => ctx.commands.register(def), `git-dev-kb: command ${def.name}`)
  }
}
