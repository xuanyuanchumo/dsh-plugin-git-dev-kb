/**
 * 斜杠命令：经 ctx.commands 注册，不产生模型轮次，结果直出 UI。
 * 口径与同名工具一致（复用 check / search / scan / audit 核心）。
 * @module lib/commands
 */

import { check } from '../check/index.js'
import { search } from '../kb-search.js'
import { scanRepo } from '../scan/repo.js'
import { auditRepo } from '../audit/repo.js'
import { loadRepoConfig } from '../repo-config.js'
import { readSource, versionBanner } from '../kb-version.js'
import { live } from '../live.js'
import { getService } from '../ctx-get.js'

/**
 * @param {any} ctx Cordis 上下文
 * @param {any} config 插件完整配置（含 commands / gate / search；volatile 字段经 live() 取值）
 */
export function mountCommands(ctx, config = {}) {
  const logger = getService(ctx, 'logger')
  const commands = getService(ctx, 'commands')
  const subprocess = getService(ctx, 'subprocess')
  if (live(config.commands?.enabled) === false || !commands?.register) {
    logger?.warn?.('git-dev-kb: ctx.commands 不可用，斜杠命令未注册')
    return
  }
  const defs = [
    {
      name: 'gitkb-check',
      description: '校验 commit / 分支名 / PR 元信息 / workflow / .gitattributes / CODEOWNERS',
      input: { hint: 'commit|branch|pr <内容>' },
      handler: async ({ rawInput }) => {
        const [target, ...rest] = String(rawInput ?? '').trim().split(/\s+/)
        const { config: repo } = loadRepoConfig(process.cwd(), { logger: logger })
        const res = check(target, rest.join(' '), { config: repo })
        return { kind: res.ok ? 'success' : 'error', text: res.text ?? JSON.stringify(res) }
      },
    },
    {
      name: 'gitkb-search',
      description: '检索团队规范',
      input: { hint: '<问题>' },
      handler: async ({ rawInput }) => {
        const { config: repo } = loadRepoConfig(process.cwd(), { logger: logger })
        const res = search(String(rawInput ?? ''), {}, { topK: repo.search?.topK ?? live(config.search?.topK) ?? 5 })
        return { kind: 'success', text: res.hits.map((h) => `[kb:${h.id}@${h.version}] ${h.title}`).join('\n') || res.note }
      },
    },
    {
      name: 'gitkb-scan',
      description: '扫描当前仓库 flow',
      handler: async () => {
        const res = await scanRepo({ subprocess: subprocess, logger: logger })
        const extra = [res.mixed ? 'mixed=true' : '', res.sampled ? 'sampled=true' : ''].filter(Boolean).join(' ')
        return { kind: 'success', text: `flow=${res.flow} target=${res.targetBranch ?? '?'}${extra ? ` ${extra}` : ''}` }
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
    {
      name: 'gitkb-status',
      description: '查看当前仓库 flow、知识库版本、门禁状态与配置来源',
      handler: async () => {
        const repo = await scanRepo({ subprocess: subprocess, logger: logger })
        const { config: repoConfig, source, error } = loadRepoConfig(process.cwd(), { logger: logger })
        const sourceMeta = readSource()
        const banner = versionBanner()
        const gate = { ...(config.gate ?? {}), ...(repoConfig.gate ?? {}) }
        const lines = [
          `flow=${repo.flow} target=${repo.targetBranch ?? '?'} confidence=${repo.confidence ?? 0}`,
          `kb=${sourceMeta?.kbVersion ?? 'unknown'} entries=${sourceMeta?.entryCount ?? '?'} verifiedAgainst=${sourceMeta?.verifiedAgainst ?? '?'}`,
          `gate=${live(gate.enabled) === true ? 'on' : 'off'} failMode=${live(gate.failMode) ?? 'open'} minSeverity=${live(gate.minSeverity) ?? 'error'} targets=${(live(gate.targets) ?? ['commit', 'branch', 'pr']).join('/')}`,
          `config=${source ?? '内置默认'}${error ? `（解析失败：${error.message}）` : ''}`,
        ]
        if (banner) lines.push(banner)
        return { kind: 'success', text: lines.join('\n') }
      },
    },
  ]
  for (const def of defs) {
    ctx.effect(() => commands.register(def), `git-dev-kb: command ${def.name}`)
  }
}
