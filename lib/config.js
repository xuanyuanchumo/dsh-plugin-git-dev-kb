/**
 * 插件配置 Schema（Schemastery）。默认值写在 schema 内。
 * 不导出普通对象——须满足 Cordis 的 Standard Schema 接口。
 * schemastery 由宿主提供（optional peer），本模块仅在挂载时加载。
 *
 * 布尔/数值叶子标 `.volatile()`：宿主设置服务自动投影成表单，保存即生效、
 * 按 revision 拒绝陈旧写入（官方 settings 子系统）；业务侧经 lib/live.js 取当前值。
 * union/array 字段不做 volatile（官方拒绝 union 分支内独立引用），改动需重挂载。
 * @module lib/config
 */

import Schema from '@deepseek-ai/schemastery'

export const Config = Schema.object({
  search: Schema.object({
    enabled: Schema.boolean().default(true).volatile().description('启用知识库检索工具'),
    topK: Schema.number().default(5).volatile().description('默认返回条数'),
  }).default({}),
  check: Schema.object({
    enabled: Schema.boolean().default(true).volatile().description('启用规范校验工具'),
  }).default({}),
  audit: Schema.object({
    enabled: Schema.boolean().default(true).volatile().description('启用仓库卫生审计工具'),
  }).default({}),
  gate: Schema.object({
    enabled: Schema.boolean().default(false).volatile().description('提交门禁（默认关闭，团队显式开启）'),
    failMode: Schema.union(['open', 'closed']).default('open').description('校验自身故障时的失败模式'),
    timeoutMs: Schema.number().default(80).volatile().description('门禁校验超时（毫秒）'),
    minSeverity: Schema.union(['error', 'warn']).default('error').description('触发审批的最低严重度'),
    targets: Schema.array(Schema.union(['commit', 'branch', 'pr'])).default(['commit', 'branch', 'pr']).description('门禁生效的命令类型（FR-HOST-04 按类型开关）'),
  }).default({}),
  prompt: Schema.object({
    enabled: Schema.boolean().default(true).volatile().description('注入 ≤400 token 硬规则摘要'),
  }).default({}),
  commands: Schema.object({
    enabled: Schema.boolean().default(true).volatile().description('注册 /gitkb-* 斜杠命令'),
  }).default({}),
  context: Schema.object({
    enabled: Schema.boolean().default(true).volatile().description('每会话首次扫描后注入仓库上下文（agent.inject）'),
  }).default({}),
})
