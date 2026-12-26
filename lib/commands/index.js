/**
 * 斜杠命令：经 ctx.commands 注册，不产生模型轮次，结果直出 UI。
 * 口径与同名工具一致（复用 check / search / readEntry / scan / audit 核心 + lib/format 同一套文本）。
 * 命令运行在宿主进程里，拿不到工具侧的 exec.agent，故 cwd 依次取：
 *   命令载荷里的 cwd/session.header.cwd → 环境变量 GITKB_CWD → process.cwd()。
 * @module lib/commands
 */

import { check, TARGETS } from '../check/index.js'
import { search, readEntry } from '../kb-search.js'
import { scanRepo, applyFlowOverride } from '../scan/repo.js'
import { auditRepo } from '../audit/repo.js'
import { generateBranchName, resolveBranchConflict } from '../generate.js'
import { generateArtifact } from '../generate-artifacts.js'
import { describeConfigLayers, loadEffectiveConfig } from '../repo-config.js'
import { readSource, versionBanner } from '../kb-version.js'
import { live } from '../live.js'
import { getService } from '../ctx-get.js'
import { readHostProbe, safeEffect, safeRegister } from '../host-probe.js'
import { countCustomRules } from '../custom-rules.js'
import { formatCheck, formatSearch, formatScan, formatAudit } from '../format.js'
import { createObservability } from '../observability/index.js'
import { formatStatsReport, formatStatus } from '../observability/format.js'
import { CODES } from '../errors.js'
import { MAX_CHECK_CONTENT_BYTES, MAX_QUERY_CHARS, byteLength } from '../input-limits.js'

/** 命令侧工作目录回退链。 */
function commandCwd(payload) {
  const candidates = [payload?.cwd, payload?.session?.header?.cwd, process.env.GITKB_CWD]
  for (const c of candidates) if (typeof c === 'string' && c.trim() !== '') return c
  return process.cwd()
}

/**
 * @param {any} ctx Cordis 上下文
 * @param {any} config 插件完整配置（含 commands / gate / search；volatile 字段经 live() 取值）
 */
export function mountCommands(ctx, config = {}, obsArg) {
  const logger = getService(ctx, 'logger')
  const commands = getService(ctx, 'commands')
  const subprocess = getService(ctx, 'subprocess')
  const obs = obsArg ?? createObservability({ config: config.observability ?? {}, logger })
  const safeObs = (method, payload) => {
    try {
      obs?.[method]?.(payload)
    } catch {
      // 可观测性失败不影响命令结果
    }
  }
  const recordInvalid = (tool, message, code = CODES.EMPTY_INPUT) => {
    safeObs('recordException', { scope: 'args', code, message: `${tool}: ${message}`, degraded: false })
  }
  if (live(config.commands?.enabled) === false) {
    logger?.info?.('git-dev-kb: commands.enabled=false，斜杠命令已按配置关闭')
    return
  }
  if (!commands?.register) {
    logger?.warn?.('git-dev-kb: ctx.commands 不可用，斜杠命令未注册')
    return
  }
  const defs = [
    {
      name: 'gitkb-check',
      description: `校验 ${TARGETS.join(' / ')}`,
      input: { hint: `${TARGETS.join('|')} <内容>` },
      handler: async (payload) => {
        const [target, ...rest] = String(payload?.rawInput ?? '').trim().split(/\s+/)
        if (!target) {
          recordInvalid('gitkb-check', '缺少 target')
          return { kind: 'error', text: `用法：/gitkb-check <${TARGETS.join('|')}> <内容>` }
        }
        if (!TARGETS.includes(target)) {
          recordInvalid('gitkb-check', `未知目标 "${target}"`)
          return { kind: 'error', text: `未知目标 "${target}"；支持：${TARGETS.join(', ')}` }
        }
        const content = rest.join(' ')
        const bytes = byteLength(content)
        if (bytes > MAX_CHECK_CONTENT_BYTES) {
          recordInvalid('gitkb-check', `content 过大（${bytes} 字节）`, CODES.INPUT_TOO_LARGE)
          return { kind: 'error', text: `待校验内容过大（${bytes} 字节 > ${MAX_CHECK_CONTENT_BYTES} 字节上限）；精简要校验文本后重试` }
        }
        const { config: repo, error } = loadEffectiveConfig(commandCwd(payload), { logger })
        const res = check(target, content, { config: repo })
        if (res.code) {
          recordInvalid('gitkb-check', res.message, res.code)
          return { kind: 'error', text: `${res.message}（${res.code}）${res.fallback ? `；建议：${res.fallback}` : ''}` }
        }
        safeObs('recordCheck', {
          target: res.target ?? target,
          ok: res.ok,
          ruleIds: (res.violations ?? []).map((v) => v.rule_id),
          severityMax: res.severityMax ?? null,
          degraded: Boolean(error),
        })
        if (error) safeObs('recordException', { scope: 'config', code: 'GITKB_2001', message: error.message })
        const warn = error ? `\n⚠️ 仓库配置无效，已降级为可用层（内置默认 + Profile），自定义规则未生效：${error.message}` : ''
        return { kind: res.ok ? 'success' : 'error', text: formatCheck(res, content) + warn }
      },
    },
    {
      name: 'gitkb-search',
      description: '检索团队规范（返回带 id@version 引用的片段）',
      input: { hint: '<问题>' },
      handler: async (payload) => {
        const query = String(payload?.rawInput ?? '').trim()
        if (!query) {
          recordInvalid('gitkb-search', 'query 不能为空')
          return { kind: 'error', text: '用法：/gitkb-search <问题>' }
        }
        if (query.length > MAX_QUERY_CHARS) {
          recordInvalid('gitkb-search', `query 过长（${query.length} 字符）`, CODES.INPUT_TOO_LARGE)
          return { kind: 'error', text: `query 过长（${query.length} 字符 > ${MAX_QUERY_CHARS} 字符上限）；精简为关键词或短句后重试` }
        }
        const { config: repo, error: configError } = loadEffectiveConfig(commandCwd(payload), { logger })
        const topK = repo.search?.topK ?? live(config.search?.topK) ?? 5
        const res = search(query, {}, { topK })
        safeObs('recordSearch', { query, hits: res.hits ?? [], topK, includeDeprecated: false, degraded: Boolean(configError) })
        if (configError) safeObs('recordException', { scope: 'config', code: 'GITKB_2001', message: configError.message })
        return { kind: 'success', text: formatSearch(res) }
      },
    },
    {
      name: 'gitkb-read',
      description: '读取一条规范全文（id 或 relPath，可选行窗口）',
      input: { hint: '<id|relPath> [起行] [行数]' },
      handler: async (payload) => {
        const [key, start, count] = String(payload?.rawInput ?? '').trim().split(/\s+/)
        if (!key) {
          recordInvalid('gitkb-read', '缺少 id 或 relPath')
          return { kind: 'error', text: '用法：/gitkb-read <id|relPath> [起行] [行数]' }
        }
        const isPath = key.endsWith('.md') || key.includes('/')
        const res = readEntry({
          [isPath ? 'relPath' : 'id']: key,
          startLine: Number(start) || 1,
          maxLines: Number(count) || 200,
        })
        if (!res) return { kind: 'error', text: `未找到条目 ${key}` }
        const head = `[kb:${res.entry.id}@${res.entry.version ?? '0.0.0'}] ${res.entry.title ?? ''}（${res.startLine}-${res.endLine}/${res.totalLines}）`
        return { kind: 'success', text: `${head}\n\n${res.body}` }
      },
    },
    {
      name: 'gitkb-scan',
      description: '扫描当前仓库 flow',
      handler: async (payload) => {
        const cwd = commandCwd(payload)
        const scanned = await scanRepo({ cwd, subprocess, logger })
        const { config: repoCfg, error: configError } = loadEffectiveConfig(cwd, { logger })
        if (configError) safeObs('recordException', { scope: 'config', code: 'GITKB_2001', message: configError.message })
        const res = applyFlowOverride(scanned, repoCfg.flow)
        const warn = configError ? `\n⚠️ 配置无效，已降级可用层：${configError.message}` : ''
        return { kind: res.ok ? 'success' : 'error', text: formatScan(res) + warn }
      },
    },
    {
      name: 'gitkb-branch',
      description: '按 flow 生成合规分支名，并检查当前仓库是否已存在',
      input: { hint: '<feature|bugfix|hotfix|release> <ABC-123|1.4.0> [slug]' },
      handler: async (payload) => {
        const parts = String(payload?.rawInput ?? '').trim().split(/\s+/).filter(Boolean)
        if (parts.length < 2) {
          recordInvalid('gitkb-branch', '缺少类型或编号/版本')
          return { kind: 'error', text: '用法：/gitkb-branch <feature|bugfix|hotfix|release> <ABC-123|1.4.0> [slug]' }
        }
        const [type, ref, ...slugParts] = parts
        const cwd = commandCwd(payload)
        const { config, error: configError } = loadEffectiveConfig(cwd, { logger })
        if (configError) safeObs('recordException', { scope: 'config', code: 'GITKB_2001', message: configError.message })
        const scanned = await scanRepo({ cwd, subprocess, logger })
        const flow = config.flow ?? config.branch?.flow ?? (scanned.ok ? scanned.flow : 'gitflow')
        const gen = generateBranchName({ type, issue: ref, version: ref, slug: slugParts.join(' '), flow, patterns: config.branch?.patterns })
        if (!gen.ok) {
          const detail = (gen.violations ?? []).map((v) => `${v.rule_id} ${v.message}`).join('；')
          return { kind: 'error', text: `无法生成：${gen.error}${detail ? `\n${detail}` : ''}` }
        }
        const fix = resolveBranchConflict(gen.name, scanned.ok ? scanned.branches : [])
        const lines = [fix.name]
        if (fix.conflict && fix.name !== gen.name) lines.push(`已存在 ${gen.name}，顺延为 ${fix.name}`)
        else if (fix.conflict) lines.push(`${gen.name} 与 -2…-9 均已被占用，请换一个 slug`)
        lines.push(`git switch -c ${fix.name}`)
        if (!scanned.ok) lines.push('（当前目录不是可读取的 Git 仓库，未做冲突检查）')
        if (configError) lines.push(`配置警告：${configError.message}`)
        return { kind: 'success', text: lines.join('\n') }
      },
    },
    {
      name: 'gitkb-commit',
      description: '归纳当前变更生成 commit message（含拆分建议），先过校验再输出',
      input: { hint: '[base]' },
      handler: async (payload) => {
        const base = String(payload?.rawInput ?? '').trim().split(/\s+/).filter(Boolean)[0]
        const cwd = commandCwd(payload)
        const { config, error: configError } = loadEffectiveConfig(cwd, { logger })
        if (configError) safeObs('recordException', { scope: 'config', code: 'GITKB_2001', message: configError.message })
        const gen = await generateArtifact({ kind: 'commit', cwd, config, base, host: { subprocess, logger } })
        const warn = configError ? `\n⚠️ 配置无效，已降级可用层：${configError.message}` : ''
        return { kind: gen.ok ? 'success' : 'error', text: gen.text + warn }
      },
    },
    {
      name: 'gitkb-pr',
      description: '按 PR 模板生成描述草稿（摘要 / 测试 / 影响面 / 风险回滚），先过校验再输出',
      input: { hint: '[base] [#issue]' },
      handler: async (payload) => {
        const parts = String(payload?.rawInput ?? '').trim().split(/\s+/).filter(Boolean)
        let base
        let issue
        for (const part of parts) {
          if (/^#?\d+$/.test(part)) issue = Number(part.replace('#', ''))
          else base = part
        }
        const cwd = commandCwd(payload)
        const { config, error: configError } = loadEffectiveConfig(cwd, { logger })
        if (configError) safeObs('recordException', { scope: 'config', code: 'GITKB_2001', message: configError.message })
        const gen = await generateArtifact({ kind: 'pr', cwd, config, base, issue, host: { subprocess, logger } })
        const warn = configError ? `\n⚠️ 配置无效，已降级可用层：${configError.message}` : ''
        return { kind: gen.ok ? 'success' : 'error', text: gen.text + warn }
      },
    },
    {
      name: 'gitkb-audit',
      description: '审计当前仓库的规范设施并给出评分',
      handler: async (payload) => {
        const res = await auditRepo({ repoPath: commandCwd(payload) })
        return { kind: res.ok ? 'success' : 'error', text: formatAudit(res, 10) }
      },
    },
    {
      name: 'gitkb-observability',
      description: '查看或清理本地可观测日志与统计（NFR-OBS：仅本地、脱敏、可关闭）',
      input: { hint: '[status|stats|clean]' },
      handler: async (payload) => {
        const action = String(payload?.rawInput ?? '').trim().split(/\s+/)[0] || 'status'
        if (action === 'status') return { kind: 'success', text: formatStatus(obs.status()) }
        if (action === 'stats') return { kind: 'success', text: formatStatsReport(obs.status()) }
        if (action === 'clean') {
          const r = obs.clear()
          if (r.refused) return { kind: 'error', text: `已拒绝清理：${obs.dir} 不是普通目录（疑似符号链接），请人工检查` }
          if (!r.removed) return { kind: 'success', text: '本地无可观测数据（已是干净状态）' }
          return { kind: 'success', text: `已清理本地可观测数据：${r.files} 个文件（${r.bytes} 字节）` }
        }
        recordInvalid('gitkb-observability', `未知子命令 "${action}"`)
        return { kind: 'error', text: '用法：/gitkb-observability [status|stats|clean]' }
      },
    },
    {
      name: 'gitkb-status',
      description: '查看当前仓库 flow、知识库版本、门禁状态与配置来源',
      handler: async (payload) => {
        const cwd = commandCwd(payload)
        const scanned = await scanRepo({ cwd, subprocess, logger })
        const { config: repoConfig, layers, error, warnings } = loadEffectiveConfig(cwd, { logger })
        const repo = applyFlowOverride(scanned, repoConfig.flow)
        const sourceMeta = readSource()
        const banner = versionBanner()
        const probe = readHostProbe()
        const gate = { ...(config.gate ?? {}), ...(repoConfig.gate ?? {}) }
        const lines = [
          formatScan(repo),
          `kb=${sourceMeta?.kbVersion ?? 'unknown'} entries=${sourceMeta?.entryCount ?? '?'} verifiedAgainst=${sourceMeta?.verifiedAgainst ?? '?'}`,
          `gate=${live(gate.enabled) === true ? 'on' : 'off'} failMode=${live(gate.failMode) ?? 'open'} minSeverity=${live(gate.minSeverity) ?? 'error'} targets=${(live(gate.targets) ?? ['commit', 'branch', 'pr']).join('/')}`,
          `config=${describeConfigLayers(layers)}${error ? `（解析失败：${error.message}）` : ''}`,
          `observability=${obs.enabled() ? 'on' : 'off'} retentionDays=${obs.retentionDays()}`,
        ]
        if (probe) lines.push(`host=${probe.version ?? 'unknown'} ${probe.text}${probe.configSchema?.degraded ? ' configSchema=degraded' : ''}`)
        for (const warning of warnings ?? []) lines.push(`configWarn: ${warning}`)
        const customCount = countCustomRules(repoConfig.custom?.rules)
        if (customCount) lines.push(`customRules=${customCount}（声明式，随 check / 门禁生效）`)
        if (banner) lines.push(banner)
        return { kind: 'success', text: lines.join('\n') }
      },
    },
  ]
  const effect = safeEffect(ctx)
  for (const def of defs) {
    effect(() => safeRegister(() => commands.register(def), `命令 ${def.name}`, logger), `git-dev-kb: command ${def.name}`)
  }
}
