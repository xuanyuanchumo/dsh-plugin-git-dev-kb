/**
 * 8 个 gitkb_* 工具定义：零依赖原始 JSON Schema 形态。
 * 宿主不校验入参，execute 自行兜底；每个工具声明 output.schema 与 render。
 * execute(args, exec, host)：exec 为官方 ToolRunContext（agent/signal/callId…），
 * host 为 apply 注入的宿主服务（subprocess/jobs/logger/config）；两者缺省时纯离线运行。
 * @module lib/tools
 */

import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { search, readEntry, FILTER_VALUES, validateFilters } from './kb-search.js'
import { check, TARGETS } from './check/index.js'
import { scanRepo } from './scan/repo.js'
import { auditRepo } from './audit/repo.js'
import { makeError, CODES, isError } from './errors.js'
import { versionBanner } from './kb-version.js'
import { loadEffectiveConfig } from './repo-config.js'
import { recordCheckResult, recordFeedback } from './events/index.js'
import { defaultObservability } from './observability/index.js'
import { live } from './live.js'
import { resolveCwd } from './cwd.js'
import { formatCheck, formatSearch, formatScan, formatAudit, AUTHORITY_LABEL } from './format.js'
import { applyFlowOverride } from './scan/repo.js'
import { fillPlaceholders } from './draft.js'
import { generateArtifact, WORKFLOW_VARIANTS } from './generate-artifacts.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const TEMPLATES = path.resolve(HERE, '..', 'templates')
const MAX_RESULT_BYTES = 64 * 1024

const TEMPLATE_FILES = {
  commit: 'commit.txt',
  pr: 'pull_request.md',
  codeowners: 'CODEOWNERS',
  ci: 'workflows/ci.yml',
  release: 'release-note.md',
  'dependency-update': 'dependency-update.md',
  'release-ci': 'workflows/release.yml',
  'pr-labeler': 'workflows/pr-labeler.yml',
  'dependency-ci': 'workflows/dependency-ci.yml',
}

/** 反馈类型白名单：工具入参自校验，避免任意字符串被持久化。 */
export const FEEDBACK_KINDS = ['recall-miss', 'outdated', 'wrong-rule', 'other']

/** 生成器占位符默认值：宁可给出可用默认，也不让 `{{VAR}}` 漏进产物。 */
const DEFAULT_VARS = { DEFAULT_BRANCH: 'main', NODE_MAJOR: '22' }

/** 工具 schema 枚举：直接复用检索校验白名单（去掉 any，省略过滤即任意），避免两处漂移。 */
const FILTER_ENUMS = Object.fromEntries(
  Object.entries(FILTER_VALUES).map(([key, values]) => [key, values.filter((value) => value !== 'any')]),
)

/** 每会话（每 Agent 对象）只注入一次仓库上下文（FR-HOST-10 幂等）。 */
const injectedAgents = new WeakSet()

/**
 * 本地可观测性记录（NFR-OBS-01/02）：优先用 apply 注入的实例，离线/单测时按当前配置现建；
 * 任何异常都被吞掉，绝不阻断检索/校验/门禁主流程。
 */
function record(host, method, payload) {
  try {
    const obs = host?.observability ?? defaultObservability(host)
    obs?.[method]?.(payload)
  } catch {
    // 可观测性永远不是主流程的失败点
  }
}

/** 记录工具入参错误（scope=args，不写原文），用于观察模型无效调用与修正效果。 */
function recordInvalid(host, tool, message) {
  record(host, 'recordException', { scope: 'args', code: CODES.EMPTY_INPUT, message: `${tool}: ${message}`, degraded: false })
}

/**
 * 递归剔除 undefined：DSH 工具输出必须是无损 JSON（snapshotJsonValue 拒绝 undefined 自有属性），
 * 否则模型侧会收到 INVALID_TOOL_OUTPUT 并触发重试/回退。数组元素按原样保留。
 */
function compactJson(value) {
  if (Array.isArray(value)) return value.map(compactJson)
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out = {}
    for (const [key, item] of Object.entries(value)) {
      if (item !== undefined) out[key] = compactJson(item)
    }
    return out
  }
  return value
}

/**
 * 首次扫描成功后经 agent.inject 注入仓库上下文（官方 core 子系统：持久、下一请求可见、不唤醒）。
 * UserMessage.source.kind 自行声明（SessionSourceMap 合并扩展）；agent 已 dispose 时降级跳过。
 */
function injectRepoContext(exec, host, cwd, res) {
  const agent = exec?.agent
  if (!agent || typeof agent !== 'object' || injectedAgents.has(agent)) return
  if (live(host.config?.context?.enabled) === false) return
  if (typeof agent.inject !== 'function' || !res?.ok) return
  try {
    const disabled = loadEffectiveConfig(cwd).config.check?.disabled ?? []
    const text = [
      '[git-dev-kb 仓库上下文]',
      `flow=${res.flow} target=${res.targetBranch ?? '?'} confidence=${res.confidence ?? 0}`,
      disabled.length ? `生效例外: check.disabled=[${disabled.join(', ')}]` : '生效例外: 无',
      res.note ? `提示: ${res.note}` : null,
      '本上下文由插件注入；仅当分支或 workflow 明显变化且需要最新上下文时再调用 gitkb_repo_scan，无需每轮重扫。',
    ].filter(Boolean).join('\n')
    agent.inject({
      role: 'user',
      id: randomUUID(),
      content: [{ type: 'text', text }],
      source: { kind: 'git-dev-kb', form: 'snapshot' },
    })
    injectedAgents.add(agent)
  } catch {
    host.logger?.warn?.('git-dev-kb: agent.inject 失败（agent 可能已 dispose），跳过上下文注入')
  }
}

/**
 * 后台 job 结束后经 agent.inject 追加结束摘要（FR-HOST-07）：不唤醒，下一请求可见。
 * 失败（agent 已 dispose / 服务缺失）静默降级，不影响 job 结果。
 */
function injectJobSummary(agent, text) {
  if (!agent || typeof agent.inject !== 'function') return false
  try {
    agent.inject({
      role: 'user',
      id: randomUUID(),
      content: [{ type: 'text', text }],
      source: { kind: 'git-dev-kb-job', form: 'summary' },
    })
    return true
  } catch {
    return false
  }
}

/**
 * 按 UTF-8 字节上限截断（不能按字符切：CJK 一字 3 字节，按字符截会超限近 3 倍）。
 * @param {string} text
 * @param {number} maxBytes
 * @returns {{ text: string, truncated: boolean }}
 */
export function truncateByBytes(text, maxBytes) {
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return { text, truncated: false }
  const suffix = '\n…[truncated]'
  const budget = Math.max(0, maxBytes - Buffer.byteLength(suffix, 'utf8'))
  let used = 0
  let end = 0
  for (const ch of text) {
    const size = Buffer.byteLength(ch, 'utf8')
    if (used + size > budget) break
    used += size
    end += ch.length
  }
  return { text: text.slice(0, end) + suffix, truncated: true }
}

function textResult(value) {
  const banner = versionBanner()
  const safe = compactJson(value)
  const text = (banner ? banner + '\n\n' : '') + (safe.text ?? JSON.stringify(safe, null, 2))
  const out = { ...safe, text }
  // 宿主 output.schema 要求单一类型字符串（不支持 type 数组）：note 仅在有值时出现，
  // null/undefined 一律剔除，避免运行时输出校验把 note:null 判为违反 type:'string'。
  if (out.note == null) delete out.note
  const cut = truncateByBytes(text, MAX_RESULT_BYTES)
  if (cut.truncated) {
    out.text = cut.text
    out.truncated = true
  }
  return out
}

function render(_args, value) {
  return [{ type: 'text', text: value.text ?? JSON.stringify(value) }]
}

export const tools = [
  {
    name: 'gitkb_search',
    description: '检索团队 Git/GitHub 规范知识库（只读），返回 [kb:id@version] 片段；不够再 gitkb_read。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['query'],
      properties: {
        query: { type: 'string', description: '关键词或自然语言问题' },
        filters: {
          type: 'object',
          additionalProperties: false,
          description: '精确过滤；不确定就省略',
          properties: {
            flow: { type: 'string', enum: FILTER_ENUMS.flow },
            stage: { type: 'string', enum: FILTER_ENUMS.stage },
            ci_platform: { type: 'string', enum: FILTER_ENUMS.ci_platform },
            tool: { type: 'string', enum: FILTER_ENUMS.tool },
            authority: { type: 'string', enum: FILTER_ENUMS.authority },
          },
        },
        top_k: { type: 'integer', minimum: 1, maximum: 20 },
        include_deprecated: { type: 'boolean', description: '包含已废弃条目（默认不含）' },
        cwd: { type: 'string', description: '仓库根目录（默认会话目录）' },
      },
    },
    output: {
      // 成功与结构化错误共用同一 canonical 形状：text 必有，其余字段按需出现。
      // （output.schema 会校验每个成功返回值，错误分支也必须可验证。）
      schema: {
        type: 'object',
        required: ['text'],
        properties: {
          text: { type: 'string' },
          hits: { type: 'array' },
          degraded: { type: 'boolean' },
          code: { type: 'string' },
          note: { type: 'string' },
        },
        additionalProperties: true,
      },
      render,
    },
    async execute(args, exec = {}, host = {}) {
      if (!args || typeof args.query !== 'string' || args.query.trim() === '') {
        recordInvalid(host, 'gitkb_search', 'query 不能为空')
        return textResult(makeError(CODES.EMPTY_INPUT, 'query 不能为空', { fallback: '给出具体关键词，如 "commit 规范"', degraded: false }))
      }
      const filterCheck = validateFilters(args.filters)
      if (!filterCheck.ok) {
        recordInvalid(host, 'gitkb_search', filterCheck.message)
        return textResult(makeError(CODES.EMPTY_INPUT, filterCheck.message, { fallback: filterCheck.fallback, degraded: false }))
      }
      const { config: repoConfig, error: configError } = loadEffectiveConfig(resolveCwd(exec, args))
      const topKRaw = args.top_k ?? repoConfig.search?.topK ?? live(host.config?.search?.topK) ?? 5
      // 宿主不保证执行 parameters 校验（JSON Schema 是给模型的契约），这里再兜一次底。
      const topK = Math.min(20, Math.max(1, Math.floor(Number(topKRaw) || 5)))
      const res = search(args.query, filterCheck.filters, {
        topK,
        includeDeprecated: args.include_deprecated === true,
      })
      if (!res.code) {
        record(host, 'recordSearch', {
          query: args.query,
          hits: res.hits ?? [],
          topK,
          includeDeprecated: args.include_deprecated === true,
          degraded: Boolean(configError),
        })
        if (configError) record(host, 'recordException', { scope: 'config', code: 'GITKB_2001', message: configError.message })
      }
      return textResult({ ...res, text: formatSearch(res) })
    },
  },
  {
    name: 'gitkb_read',
    description: '读取条目全文（id 或 relPath 二选一，先 search 拿 id；片段够就别调）。只读。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        id: { type: 'string', description: '条目 id（来自 search），如 flows/gitflow' },
        relPath: { type: 'string', description: 'kb/ 相对路径，如 flows/gitflow.md' },
        start_line: { type: 'integer', minimum: 1, description: '起始行，默认 1' },
        max_lines: { type: 'integer', minimum: 1, maximum: 1000, description: '最多行数，默认 200' },
      },
    },
    output: {
      schema: {
        type: 'object',
        required: ['text'],
        properties: {
          text: { type: 'string' },
          id: { type: 'string' },
          relPath: { type: 'string' },
          totalLines: { type: 'integer' },
          startLine: { type: 'integer' },
          endLine: { type: 'integer' },
          truncated: { type: 'boolean' },
          code: { type: 'string' },
        },
        additionalProperties: true,
      },
      render,
    },
    async execute(args, exec = {}, host = {}) {
      if (!args || (typeof args.id !== 'string' && typeof args.relPath !== 'string')) {
        recordInvalid(host, 'gitkb_read', '缺少 id 或 relPath')
        return textResult(makeError(CODES.EMPTY_INPUT, '需要 id 或 relPath（二选一）', { fallback: '先用 gitkb_search 取得条目 id，勿猜 id', degraded: false }))
      }
      let res
      try {
        res = readEntry({ id: args.id, relPath: args.relPath, startLine: args.start_line, maxLines: args.max_lines })
      } catch {
        res = null
      }
      if (!res) {
        return textResult(makeError(CODES.ENTRY_MISSING, `未找到条目 ${args.relPath ?? args.id}`, { fallback: '用 gitkb_search 重新定位，勿继续猜 id', degraded: false }))
      }
      const { entry, relPath, totalLines, startLine, endLine, body, truncated } = res
      const header = [
        `[kb:${entry.id}@${entry.version ?? '0.0.0'}] ${entry.title ?? ''}`,
        `路径=${relPath} 行=${startLine}-${endLine}/${totalLines} 依据=${AUTHORITY_LABEL[entry.authority] ?? AUTHORITY_LABEL.practice}${truncated ? '（未完，加 start_line 继续）' : ''}`,
      ].join('\n')
      return textResult({ id: entry.id, relPath, totalLines, startLine, endLine, truncated, text: `${header}\n\n${body}` })
    },
  },
  {
    name: 'gitkb_check',
    description: '前置校验 commit/分支/PR/workflow/敏感信息等（只读）；产物改动后再校验，generate 未改可免。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['target', 'content'],
      properties: {
        target: { type: 'string', enum: TARGETS },
        content: { type: 'string', description: '待校验文本：commit 消息/分支名/PR 标题+正文/workflow YAML/secret 文本等' },
        meta: {
          type: 'object',
          properties: { files: { type: 'integer' }, lines: { type: 'integer' }, filesWarn: { type: 'integer', description: 'PR 文件数阈值' } },
        },
        cwd: { type: 'string', description: '仓库根目录（默认会话目录）' },
      },
    },
    output: {
      schema: {
        type: 'object',
        required: ['text'],
        properties: {
          text: { type: 'string' },
          ok: { type: 'boolean' },
          violations: { type: 'array' },
          code: { type: 'string' },
        },
        additionalProperties: true,
      },
      render,
    },
    async execute(args, exec = {}, host = {}) {
      if (!args || typeof args.target !== 'string' || typeof args.content !== 'string') {
        recordInvalid(host, 'gitkb_check', '缺少 target 或 content')
        return textResult(makeError(CODES.EMPTY_INPUT, '需要 target 与 content', { fallback: `target 可选：${TARGETS.join(' / ')}；content 为待校验文本`, degraded: false }))
      }
      const { config, error } = loadEffectiveConfig(resolveCwd(exec, args))
      const res = check(args.target, args.content, { meta: args.meta, config })
      if (isError(res)) return textResult(res)
      // 校验结论持久化为会话插件记录（FR-HOST-12，ignorable）；无会话时静默降级，只存哈希不存原文
      const ruleIds = (res.violations ?? []).map((v) => v.rule_id)
      await recordCheckResult(exec.agent, {
        target: res.target ?? args.target,
        ok: res.ok,
        ruleIds,
        severityMax: res.severityMax ?? null,
        content: args.content,
      }, host.logger)
      // 本地可观测性（NFR-OBS-01/02）：只记目标/结论/规则 ID，不记 content 原文。
      record(host, 'recordCheck', {
        target: res.target ?? args.target,
        ok: res.ok,
        ruleIds,
        severityMax: res.severityMax ?? null,
        degraded: Boolean(error),
      })
      if (error) record(host, 'recordException', { scope: 'config', code: 'GITKB_2001', message: error.message })
      // 配置坏了不能只写日志：结论可能基于内置默认规则，必须让调用方看见（FR-EDGE-03）。
      const warn = error ? `\n⚠️ 配置无效（用户 Profile 或仓库配置），已降级可用层：${error.message}` : ''
      return textResult({ ...res, configError: error?.message ?? null, text: formatCheck(res, args.content) + warn })
    },
  },
  {
    name: 'gitkb_repo_scan',
    description: '只读扫描仓库推断 flow；仅在需要当前仓库上下文时调用。',
    parameters: { type: 'object', additionalProperties: false, properties: { cwd: { type: 'string', description: '仓库根目录（默认会话目录）' } } },
    output: {
      schema: {
        type: 'object',
        required: ['text'],
        properties: {
          text: { type: 'string' },
          flow: { type: 'string' },
          confidence: { type: 'number' },
          code: { type: 'string' },
        },
        additionalProperties: true,
      },
      render,
    },
    async execute(args, exec = {}, host = {}) {
      const cwd = resolveCwd(exec, args)
      const scanned = await scanRepo({ cwd, subprocess: host.subprocess, logger: host.logger })
      const { config: repoCfg } = loadEffectiveConfig(cwd, { logger: host.logger })
      const res = applyFlowOverride(scanned, repoCfg.flow)
      injectRepoContext(exec, host, cwd, res)
      if (!res.ok) {
        return textResult({ ...makeError(res.code ?? CODES.NOT_GIT_REPO, '当前目录不是 Git 仓库，无法推断分支模型', { fallback: '在仓库根目录调用，或传入 cwd', degraded: false }), ...res, text: formatScan(res) })
      }
      return textResult({ ...res, text: formatScan(res) })
    },
  },
  {
    name: 'gitkb_audit',
    description: '整仓规范设施审计并评分（只读）；仅用户要求仓库体检时调用，background 走宿主 jobs。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        cwd: { type: 'string', description: '仓库根目录（默认会话目录）' },
        background: { type: 'boolean', description: '后台 job（需 jobs 服务与会话 owner）' },
      },
    },
    output: {
      schema: {
        type: 'object',
        required: ['text'],
        properties: {
          text: { type: 'string' },
          ok: { type: 'boolean' },
          score: { type: 'number' },
          findings: { type: 'array' },
          code: { type: 'string' },
        },
        additionalProperties: true,
      },
      render,
    },
    async execute(args, exec = {}, host = {}) {
      const repoPath = resolveCwd(exec, args)
      if (args?.background === true) {
        // 官方 jobs 契约：start 同步返回 JobId；run(job) 返回 {cancel, done}；
        // 取消走 job 自有信号而非 exec.signal；无 attached controller / 无 owner 时 start 拒绝 → 降级同步。
        if (typeof host.jobs?.start === 'function' && exec.agent?.id) {
          try {
            let jobId
            jobId = host.jobs.start({
              kind: 'gitkb-audit',
              label: `gitkb audit ${repoPath ?? process.cwd()}`,
              owner: exec.agent.id,
              toolCall: exec.callId ? { callId: exec.callId, rootCallId: exec.rootCallId ?? exec.callId } : undefined,
              run(job) {
                let cancelled = false
                const done = (async () => {
                  job.updateProgress('正在盘点整仓规范设施…')
                  const r = await auditRepo({ repoPath })
                  if (cancelled) return { status: 'killed', detail: '用户取消' }
                  job.append(`score=${r.score}/100 ${r.ok ? '✅ 无 error' : '❌ 存在 error'} 已检查 ${r.checked.length} 项`)
                  for (const f of r.findings) job.append(`- [${f.severity}] ${f.rule_id}: ${f.message}`)
                  job.updateProgress(`完成：评分 ${r.score}/100`)
                  // FR-HOST-07：结束摘要经 agent.inject 追加（不唤醒，下一请求可见）；只注入一次。
                  const errors = r.findings.filter((f) => f.severity === 'error').length
                  const warns = r.findings.filter((f) => f.severity === 'warn').length
                  injectJobSummary(exec.agent, `[git-dev-kb 后台审计完成] ${repoPath} 评分 ${r.score}/100（error ${errors} / warn ${warns}）。摘要已自动附加，无需轮询 job_output。`)
                  return { status: 'completed', result: { score: r.score, ok: r.ok } }
                })().catch((err) => ({ status: 'failed', detail: String(err?.message ?? err) }))
                return { cancel() { cancelled = true }, done }
              },
            })
            return textResult({ jobId, background: true, text: `已启动后台审计 job ${jobId}；完成后摘要会自动附加到后续请求，无需轮询；如需立即查看或取消可用 job_output / job_kill。` })
          } catch (err) {
            host.logger?.warn?.(`git-dev-kb: jobs.start 拒绝（${err?.message ?? err}），降级同步执行`)
            record(host, 'recordException', {
              scope: 'jobs',
              code: 'jobs-rejected',
              message: String(err?.message ?? err),
            })
          }
        } else {
          record(host, 'recordException', {
            scope: 'jobs',
            code: 'jobs-unavailable',
            message: 'jobs 服务不可用或缺少会话 owner，后台审计降级为同步执行',
          })
        }
        const r = await auditRepo({ repoPath })
        return textResult({ ...r, background: false, text: `${formatAudit(r)}\n（jobs 服务不可用或缺少会话 owner，已同步执行）` })
      }
      const res = await auditRepo({ repoPath })
      return textResult({ ...res, text: formatAudit(res) })
    },
  },
  {
    name: 'gitkb_template',
    description: '读取原始规范模板（类型见 kind）；仅用户要模板骨架时调用，成品用 gitkb_generate。只读。',
    parameters: { type: 'object', additionalProperties: false, required: ['kind'], properties: { kind: { type: 'string', enum: Object.keys(TEMPLATE_FILES) } } },
    output: {
      schema: {
        type: 'object',
        required: ['text'],
        properties: {
          text: { type: 'string' },
          kind: { type: 'string' },
          content: { type: 'string' },
          missing: { type: 'array' },
          code: { type: 'string' },
        },
        additionalProperties: true,
      },
      render,
    },
    async execute(args, exec = {}, host = {}) {
      const kind = args?.kind
      const file = TEMPLATE_FILES[kind]
      if (!file) {
        recordInvalid(host, 'gitkb_template', `未知模板类型 "${kind}"`)
        return textResult(makeError(CODES.EMPTY_INPUT, `未知模板类型 "${kind}"`, { fallback: `可选：${Object.keys(TEMPLATE_FILES).join(' / ')}`, degraded: false }))
      }
      try {
        const raw = readFileSync(path.join(TEMPLATES, file), 'utf8')
        // 含 {{VAR}} 的骨架在读取时即替换：调用方拿到的一定是可直接落盘的文本。
        const { text: content, missing } = fillPlaceholders(raw, DEFAULT_VARS)
        return textResult({ kind, content, missing, text: content })
      } catch {
        return textResult(makeError(CODES.ENTRY_MISSING, `模板 ${file} 缺失`, {}))
      }
    },
  },
  {
    name: 'gitkb_generate',
    description: '按模板生成 commit/PR/workflow 候选，已内置 gitkb_check；未手工改动勿重复校验，勿编造动机/测试/风险。只读。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['kind'],
      properties: {
        kind: { type: 'string', enum: ['commit', 'pr', 'workflow'], description: '产物类型' },
        variant: { type: 'string', enum: Object.keys(WORKFLOW_VARIANTS), description: 'workflow 骨架类型，默认 ci' },
        cwd: { type: 'string', description: '仓库根目录（默认会话目录）' },
        base: { type: 'string', description: '对比基线，默认自动探测' },
        issue: { type: 'number', description: 'PR 填入 Closes #issue' },
      },
    },
    output: {
      schema: {
        type: 'object',
        required: ['text'],
        properties: {
          text: { type: 'string' },
          ok: { type: 'boolean' },
          kind: { type: 'string' },
          variant: { type: 'string' },
          blocked: { type: 'boolean' },
          tooMixed: { type: 'boolean' },
          code: { type: 'string' },
        },
        additionalProperties: true,
      },
      render,
    },
    async execute(args, exec = {}, host = {}) {
      if (!args || typeof args.kind !== 'string') {
        recordInvalid(host, 'gitkb_generate', '缺少 kind')
        return textResult(makeError(CODES.EMPTY_INPUT, '需要 kind（commit / pr / workflow）', { fallback: '可选：commit / pr / workflow', degraded: false }))
      }
      const cwd = resolveCwd(exec, args) ?? process.cwd()
      const config = loadEffectiveConfig(cwd).config ?? {}
      const gen = await generateArtifact({
        kind: args.kind,
        variant: args.variant,
        cwd,
        host,
        config,
        base: args.base,
        issue: Number.isInteger(args.issue) && args.issue > 0 ? args.issue : undefined,
      })
      const payload = { ok: gen.ok, kind: gen.kind, text: gen.text }
      for (const key of ['variant', 'blocked', 'tooMixed', 'code']) {
        if (gen[key] !== undefined) payload[key] = gen[key]
      }
      return textResult(payload)
    },
  },
  {
    name: 'gitkb_feedback',
    description: '登记知识库反馈（召回不准/过期/误判）；仅用户要求或确认误判/过期时调用一次。只读。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['kind'],
      properties: {
        kind: { type: 'string', enum: FEEDBACK_KINDS, description: '反馈类型' },
        entry_id: { type: 'string', description: '相关条目 id' },
        note: { type: 'string', description: '补充说明（≤500 字）' },
      },
    },
    output: {
      schema: {
        type: 'object',
        required: ['text'],
        properties: {
          text: { type: 'string' },
          ok: { type: 'boolean' },
          persisted: { type: 'boolean' },
          code: { type: 'string' },
        },
        additionalProperties: true,
      },
      render,
    },
    async execute(args, exec = {}, host = {}) {
      if (!args || typeof args.kind !== 'string') {
        recordInvalid(host, 'gitkb_feedback', '缺少 kind')
        return textResult(makeError(CODES.EMPTY_INPUT, '需要 kind（反馈类型）', { fallback: `可选：${FEEDBACK_KINDS.join(' / ')}`, degraded: false }))
      }
      if (!FEEDBACK_KINDS.includes(args.kind)) {
        recordInvalid(host, 'gitkb_feedback', `未知反馈类型 "${args.kind}"`)
        return textResult(makeError(CODES.EMPTY_INPUT, `未知反馈类型 "${args.kind}"`, { fallback: `可选：${FEEDBACK_KINDS.join(' / ')}`, degraded: false }))
      }
      const persisted = await recordFeedback(exec.agent, { kind: args.kind, entryId: args.entry_id, note: args.note }, host.logger)
      return textResult({
        ok: true,
        persisted,
        text: persisted
          ? '反馈已写入会话日志（plugin:git-dev-kb/feedback，ignorable 插件记录），可从会话事件重建并聚合修订。'
          : '反馈已记日志（当前无会话上下文，未持久化）。',
      })
    },
  },
]
