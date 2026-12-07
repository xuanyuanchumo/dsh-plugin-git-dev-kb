/**
 * 6 个 gitkb_* 工具定义：零依赖原始 JSON Schema 形态。
 * 宿主不校验入参，execute 自行兜底；每个工具声明 output.schema 与 render。
 * execute(args, exec, host)：exec 为官方 ToolRunContext（agent/signal/callId…），
 * host 为 apply 注入的宿主服务（subprocess/jobs/logger/config）；两者缺省时纯离线运行。
 * @module lib/tools
 */

import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { search } from './kb-search.js'
import { check, TARGETS } from './check/index.js'
import { scanRepo } from './scan/repo.js'
import { auditRepo } from './audit/repo.js'
import { makeError, CODES, isError } from './errors.js'
import { versionBanner } from './kb-version.js'
import { loadRepoConfig } from './repo-config.js'
import { recordCheckResult, recordFeedback } from './events/index.js'
import { live } from './live.js'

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
}

/** 每会话（每 Agent 对象）只注入一次仓库上下文（FR-HOST-10 幂等）。 */
const injectedAgents = new WeakSet()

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
    const disabled = loadRepoConfig(cwd).config.check?.disabled ?? []
    const text = [
      '[git-dev-kb 仓库上下文]',
      `flow=${res.flow} target=${res.targetBranch ?? '?'} confidence=${res.confidence ?? 0}`,
      disabled.length ? `生效例外: check.disabled=[${disabled.join(', ')}]` : '生效例外: 无',
      res.note ? `提示: ${res.note}` : null,
      '本上下文由插件注入；仓库变化后可用 gitkb_repo_scan 重新检测。',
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

function textResult(value) {
  const banner = versionBanner()
  const text = (banner ? banner + '\n\n' : '') + (value.text ?? JSON.stringify(value, null, 2))
  const out = { ...value, text }
  // 宿主 output.schema 要求单一类型字符串（不支持 type 数组）：note 仅在有值时出现，
  // null/undefined 一律剔除，避免运行时输出校验把 note:null 判为违反 type:'string'。
  if (out.note == null) delete out.note
  const bytes = Buffer.byteLength(text, 'utf8')
  if (bytes > MAX_RESULT_BYTES) {
    out.text = text.slice(0, MAX_RESULT_BYTES) + '\n…[truncated]'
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
    description: '检索团队 Git/GitHub 工程规范知识库。只读、离线。返回带 id@version 引用的条目。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['query'],
      properties: {
        query: { type: 'string', description: '自然语言问题' },
        filters: {
          type: 'object',
          properties: {
            flow: { type: 'string', enum: ['gitflow', 'github-flow', 'trunk', 'any'] },
            stage: { type: 'string' },
            ci_platform: { type: 'string' },
            tool: { type: 'string' },
          },
        },
        top_k: { type: 'integer', minimum: 1, maximum: 20 },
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
        return textResult(makeError(CODES.EMPTY_INPUT, 'query 不能为空', { degraded: false }))
      }
      const topK = Number.isInteger(args.top_k) ? args.top_k : 5
      const config = loadRepoConfig(process.cwd()).config
      const res = search(args.query, args.filters ?? {}, { topK: args.top_k ?? config.search?.topK ?? live(host.config?.search?.topK) ?? topK })
      const lines = res.hits.map((h) => `- [kb:${h.id}@${h.version}] ${h.title}${h.stale ? '（stale）' : ''}${h.deprecated ? '（已废弃）' : ''}\n  ${h.snippet}`)
      return textResult({ ...res, text: (res.note ? res.note + '\n' : '') + lines.join('\n') })
    },
  },
  {
    name: 'gitkb_check',
    description: '团队规范前置校验：commit / 分支名 / PR 元信息 / workflow / 敏感信息 / .gitattributes / CODEOWNERS。只读、离线。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['target', 'content'],
      properties: {
        target: { type: 'string', enum: TARGETS },
        content: { type: 'string' },
        meta: { type: 'object', properties: { files: { type: 'integer' }, lines: { type: 'integer' } } },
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
        return textResult(makeError(CODES.EMPTY_INPUT, '需要 target 与 content', { degraded: false }))
      }
      const res = check(args.target, args.content, { meta: args.meta, config: loadRepoConfig(process.cwd()).config })
      if (isError(res)) return textResult(res)
      // 校验结论持久化为会话插件记录（FR-HOST-12，ignorable）；无会话时静默降级，只存哈希不存原文
      await recordCheckResult(exec.agent, {
        target: res.target ?? args.target,
        ok: res.ok,
        ruleIds: (res.violations ?? []).map((v) => v.rule_id),
        severityMax: res.severityMax ?? null,
        content: args.content,
      }, host.logger)
      const summary = res.ok ? '✅ 通过' : '❌ 未通过'
      const lines = res.violations.map((x) => `- [${x.severity}] ${x.rule_id}: ${x.message}\n  修法：${x.fix_hint}（[kb:${x.doc_ref}]）`)
      return textResult({ ...res, text: `${summary}\n${lines.join('\n')}` })
    },
  },
  {
    name: 'gitkb_repo_scan',
    description: '只读采集当前仓库上下文并推断分支模型（flow）。不写任何文件。',
    parameters: { type: 'object', additionalProperties: false, properties: { cwd: { type: 'string' } } },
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
      const cwd = args?.cwd ?? process.cwd()
      const res = await scanRepo({ cwd, subprocess: host.subprocess, logger: host.logger })
      injectRepoContext(exec, host, cwd, res)
      return textResult({ ...res, text: `flow=${res.flow} confidence=${res.confidence ?? 0} target=${res.targetBranch ?? '?'}${res.fallback ? '（识别失败，请确认）' : ''}` })
    },
  },
  {
    name: 'gitkb_audit',
    description: '仓库规范设施审计：盘点 .gitattributes / CODEOWNERS / CI / 许可证 / 变更日志是否到位，复用校验规则并给出 0–100 评分。只读、离线。background=true 时经宿主 jobs 后台执行，jobs 不可用则同步执行并明示。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        repo_path: { type: 'string', description: '仓库根目录，默认当前工作目录' },
        background: { type: 'boolean', description: 'true 时尝试后台 job（需宿主 jobs 服务与会话 owner）' },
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
      const repoPath = args?.repo_path
      if (args?.background === true) {
        // 官方 jobs 契约：start 同步返回 JobId；run(job) 返回 {cancel, done}；
        // 取消走 job 自有信号而非 exec.signal；无 attached controller / 无 owner 时 start 拒绝 → 降级同步。
        if (typeof host.jobs?.start === 'function' && exec.agent?.id) {
          try {
            const jobId = host.jobs.start({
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
                  return { status: 'completed', result: { score: r.score, ok: r.ok } }
                })().catch((err) => ({ status: 'failed', detail: String(err?.message ?? err) }))
                return { cancel() { cancelled = true }, done }
              },
            })
            return textResult({ jobId, background: true, text: `已启动后台审计 job ${jobId}；用 job_output / job_list 查看进度与结果，job_kill 可取消。` })
          } catch (err) {
            host.logger?.warn?.(`git-dev-kb: jobs.start 拒绝（${err?.message ?? err}），降级同步执行`)
          }
        }
        const r = await auditRepo({ repoPath })
        const lines = r.findings.map((f) => `- [${f.severity}] ${f.rule_id}: ${f.message}${f.file ? ` (${f.file})` : ''}\n  修法：${f.fix_hint}`)
        const summary = `score=${r.score}/100 ${r.ok ? '✅ 无 error' : '❌ 存在 error'} 已检查 ${r.checked.length} 项`
        return textResult({ ...r, background: false, text: `${summary}\n${lines.join('\n')}\n（jobs 服务不可用或缺少会话 owner，已同步执行）` })
      }
      const res = await auditRepo({ repoPath })
      const lines = res.findings.map((f) => `- [${f.severity}] ${f.rule_id}: ${f.message}${f.file ? ` (${f.file})` : ''}\n  修法：${f.fix_hint}`)
      const summary = `score=${res.score}/100 ${res.ok ? '✅ 无 error' : '❌ 存在 error'} 已检查 ${res.checked.length} 项`
      return textResult({ ...res, text: lines.length ? `${summary}\n${lines.join('\n')}` : `${summary}\n无问题` })
    },
  },
  {
    name: 'gitkb_template',
    description: '读取规范模板：commit / pr / codeowners / ci / release / dependency-update。只读。',
    parameters: { type: 'object', additionalProperties: false, required: ['kind'], properties: { kind: { type: 'string', enum: Object.keys(TEMPLATE_FILES) } } },
    output: {
      schema: {
        type: 'object',
        required: ['text'],
        properties: {
          text: { type: 'string' },
          kind: { type: 'string' },
          content: { type: 'string' },
          code: { type: 'string' },
        },
        additionalProperties: true,
      },
      render,
    },
    async execute(args) {
      const kind = args?.kind
      const file = TEMPLATE_FILES[kind]
      if (!file) return textResult(makeError(CODES.EMPTY_INPUT, `未知模板类型 "${kind}"`, { degraded: false }))
      try {
        const content = readFileSync(path.join(TEMPLATES, file), 'utf8')
        return textResult({ kind, content, text: content })
      } catch {
        return textResult(makeError(CODES.ENTRY_MISSING, `模板 ${file} 缺失`, {}))
      }
    },
  },
  {
    name: 'gitkb_feedback',
    description: '登记知识库反馈（召回不准 / 内容过期 / 规则误判），持久化为会话事件供修订聚合。只读，不修改知识库文件。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['kind'],
      properties: {
        kind: { type: 'string', enum: ['recall-miss', 'outdated', 'wrong-rule', 'other'], description: '反馈类型' },
        entry_id: { type: 'string', description: '相关条目 id，如 builtin/flows/gitflow' },
        note: { type: 'string', description: '补充说明（截断至 500 字）' },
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
        return textResult(makeError(CODES.EMPTY_INPUT, '需要 kind（反馈类型）', { degraded: false }))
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
