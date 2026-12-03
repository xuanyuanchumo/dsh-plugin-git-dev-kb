/**
 * 5 个 gitkb_* 工具定义：零依赖原始 JSON Schema 形态。
 * 宿主不校验入参，execute 自行兜底；每个工具声明 output.schema 与 render。
 * @module lib/tools
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { search } from './kb-search.js'
import { check, TARGETS } from './check/index.js'
import { scanRepo } from './scan/repo.js'
import { auditRepo } from './audit/repo.js'
import { makeError, CODES, isError } from './errors.js'
import { versionBanner } from './kb-version.js'
import { loadRepoConfig } from './repo-config.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const TEMPLATES = path.resolve(HERE, '..', 'templates')
const MAX_RESULT_BYTES = 64 * 1024

const TEMPLATE_FILES = {
  commit: 'commit.txt',
  pr: 'pull_request.md',
  codeowners: 'CODEOWNERS',
  ci: 'workflows/ci.yml',
}

function textResult(value) {
  const banner = versionBanner()
  const text = (banner ? banner + '\n\n' : '') + (value.text ?? JSON.stringify(value, null, 2))
  const bytes = Buffer.byteLength(text, 'utf8')
  if (bytes > MAX_RESULT_BYTES) {
    return { ...value, text: text.slice(0, MAX_RESULT_BYTES) + '\n…[truncated]', truncated: true }
  }
  return { ...value, text }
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
          note: { type: ['string', 'null'] },
        },
        additionalProperties: true,
      },
      render,
    },
    async execute(args) {
      if (!args || typeof args.query !== 'string' || args.query.trim() === '') {
        return textResult(makeError(CODES.EMPTY_INPUT, 'query 不能为空', { degraded: false }))
      }
      const topK = Number.isInteger(args.top_k) ? args.top_k : 5
      const config = loadRepoConfig(process.cwd()).config
      const res = search(args.query, args.filters ?? {}, { topK: args.top_k ?? config.search?.topK ?? topK })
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
    async execute(args) {
      if (!args || typeof args.target !== 'string' || typeof args.content !== 'string') {
        return textResult(makeError(CODES.EMPTY_INPUT, '需要 target 与 content', { degraded: false }))
      }
      const res = check(args.target, args.content, { meta: args.meta, config: loadRepoConfig(process.cwd()).config })
      if (isError(res)) return textResult(res)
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
    async execute(args) {
      const res = await scanRepo({ cwd: args?.cwd })
      return textResult({ ...res, text: `flow=${res.flow} confidence=${res.confidence ?? 0} target=${res.targetBranch ?? '?'}${res.fallback ? '（识别失败，请确认）' : ''}` })
    },
  },
  {
    name: 'gitkb_audit',
    description: '仓库规范设施审计：盘点 .gitattributes / CODEOWNERS / CI / 许可证 / 变更日志是否到位，复用校验规则并给出 0–100 评分。只读、离线。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: { repo_path: { type: 'string', description: '仓库根目录，默认当前工作目录' } },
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
    async execute(args) {
      const res = await auditRepo({ repoPath: args?.repo_path })
      const lines = res.findings.map((f) => `- [${f.severity}] ${f.rule_id}: ${f.message}${f.file ? ` (${f.file})` : ''}\n  修法：${f.fix_hint}`)
      const summary = `score=${res.score}/100 ${res.ok ? '✅ 无 error' : '❌ 存在 error'} 已检查 ${res.checked.length} 项`
      return textResult({ ...res, text: lines.length ? `${summary}\n${lines.join('\n')}` : `${summary}\n无问题` })
    },
  },
  {
    name: 'gitkb_template',
    description: '读取规范模板：commit / pr / codeowners / ci。只读。',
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
]
