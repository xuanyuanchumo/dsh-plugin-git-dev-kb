/**
 * 工具公共基础设施：模板/反馈常量、schema 过滤枚举、可观测性记录、无损 JSON 序列化、
 * UTF-8 字节截断与统一 text/render 输出。无工具业务逻辑。
 * @module lib/tools/shared
 */

import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { FILTER_VALUES } from '../kb/filters.js'
import { CODES } from '../errors.js'
import { versionBanner } from '../kb-version.js'
import { defaultObservability } from '../observability/index.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
/** 模板根目录：lib/tools/shared.js → 仓库根/templates。 */
export const TEMPLATES = path.resolve(HERE, '..', '..', 'templates')
export const MAX_RESULT_BYTES = 64 * 1024

/** 原始模板文件映射（gitkb_template 的 kind 白名单与路径表）。 */
export const TEMPLATE_FILES = {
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

/** 生成器/模板占位符默认值：宁可给出可用默认，也不让 `{{VAR}}` 漏进产物。 */
export const DEFAULT_VARS = { DEFAULT_BRANCH: 'main', NODE_MAJOR: '22' }

/** 工具 schema 枚举：直接复用检索校验白名单（去掉 any，省略过滤即任意），避免两处漂移。 */
export const FILTER_ENUMS = Object.fromEntries(
  Object.entries(FILTER_VALUES).map(([key, values]) => [key, values.filter((value) => value !== 'any')]),
)

/**
 * 本地可观测性记录（NFR-OBS-01/02）：优先用 apply 注入的实例，离线/单测时按当前配置现建；
 * 任何异常都被吞掉，绝不阻断检索/校验/门禁主流程。
 */
export function record(host, method, payload) {
  try {
    const obs = host?.observability ?? defaultObservability(host)
    obs?.[method]?.(payload)
  } catch {
    // 可观测性永远不是主流程的失败点
  }
}

/** 记录工具入参错误（scope=args，不写原文），用于观察模型无效调用与修正效果。 */
export function recordInvalid(host, tool, message, code = CODES.EMPTY_INPUT) {
  record(host, 'recordException', { scope: 'args', code, message: `${tool}: ${message}`, degraded: false })
}

/**
 * 递归剔除 undefined：DSH 工具输出必须是无损 JSON（snapshotJsonValue 拒绝 undefined 自有属性），
 * 否则模型侧会收到 INVALID_TOOL_OUTPUT 并触发重试/回退。数组元素按原样保留。
 */
export function compactJson(value) {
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

export function textResult(value) {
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

export function render(_args, value) {
  return [{ type: 'text', text: value.text ?? JSON.stringify(value) }]
}

/** 工具 output.schema 公共骨架：text 必有，其余字段按需出现。 */
export function outputSchema(properties = {}) {
  return {
    schema: {
      type: 'object',
      required: ['text'],
      properties: { text: { type: 'string' }, ...properties },
      additionalProperties: true,
    },
    render,
  }
}
