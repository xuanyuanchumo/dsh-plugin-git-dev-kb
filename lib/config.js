/**
 * 插件配置 Schema（Schemastery）。默认值写在 schema 内。
 * 不导出普通对象——须满足 Cordis 的 Standard Schema 接口。
 * schemastery 由宿主提供（optional peer），本模块仅在挂载时加载。
 * @module lib/config
 */

import Schema from '@deepseek-ai/schemastery'

export const Config = Schema.object({
  search: Schema.object({
    enabled: Schema.boolean().default(true).description('启用知识库检索工具'),
    topK: Schema.number().default(5).description('默认返回条数'),
  }).default({}),
  check: Schema.object({
    enabled: Schema.boolean().default(true).description('启用规范校验工具'),
  }).default({}),
  audit: Schema.object({
    enabled: Schema.boolean().default(true).description('启用仓库卫生审计工具'),
  }).default({}),
  gate: Schema.object({
    enabled: Schema.boolean().default(false).description('提交门禁（默认关闭，团队显式开启）'),
    failMode: Schema.union(['open', 'closed']).default('open').description('校验自身故障时的失败模式'),
    timeoutMs: Schema.number().default(80).description('门禁校验超时（毫秒）'),
    minSeverity: Schema.union(['error', 'warn']).default('error').description('触发审批的最低严重度'),
  }).default({}),
  prompt: Schema.object({
    enabled: Schema.boolean().default(true).description('注入 ≤400 token 硬规则摘要'),
  }).default({}),
  commands: Schema.object({
    enabled: Schema.boolean().default(true).description('注册 /gitkb-* 斜杠命令'),
  }).default({}),
})
