/**
 * gitkb_search 工具：枚举过滤 + 相关性检索 + 可观测性记录。只读。
 * @module lib/tools/search
 */

import { search, validateFilters } from '../kb-search.js'
import { loadEffectiveConfig } from '../repo-config.js'
import { live } from '../live.js'
import { resolveCwd } from '../cwd.js'
import { CODES, makeError } from '../errors.js'
import { formatSearch } from '../format.js'
import { FILTER_ENUMS, outputSchema, record, recordInvalid, textResult } from './shared.js'
import { MAX_QUERY_CHARS } from '../input-limits.js'

export const searchTool = {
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
  output: outputSchema({
    hits: { type: 'array' },
    degraded: { type: 'boolean' },
    code: { type: 'string' },
    note: { type: 'string' },
  }),
  async execute(args, exec = {}, host = {}) {
    if (!args || typeof args.query !== 'string' || args.query.trim() === '') {
      recordInvalid(host, 'gitkb_search', 'query 不能为空')
      return textResult(makeError(CODES.EMPTY_INPUT, 'query 不能为空', { fallback: '给出具体关键词，如 "commit 规范"', degraded: false }))
    }
    if (args.query.length > MAX_QUERY_CHARS) {
      recordInvalid(host, 'gitkb_search', `query 过长（${args.query.length} 字符 > ${MAX_QUERY_CHARS}）`, CODES.INPUT_TOO_LARGE)
      return textResult(makeError(CODES.INPUT_TOO_LARGE, `query 过长（${args.query.length} 字符 > ${MAX_QUERY_CHARS} 字符上限）`, { fallback: '精简为关键词或短句后重试', degraded: false }))
    }
    const filterCheck = validateFilters(args.filters)
    if (!filterCheck.ok) {
      recordInvalid(host, 'gitkb_search', filterCheck.message)
      return textResult(makeError(CODES.EMPTY_INPUT, filterCheck.message, { fallback: filterCheck.fallback, degraded: false }))
    }
    const { config: repoConfig, error: configError } = loadEffectiveConfig(resolveCwd(exec, args), { logger: host.logger })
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
}
