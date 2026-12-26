/**
 * 8 个 gitkb_* 工具门面：实现按领域拆分在 lib/tools/（每个工具一个模块，共享逻辑在 shared.js / inject.js / limits.js）。
 * 保留既有公共导出（tools / FEEDBACK_KINDS / truncateByBytes），外部调用方与宿主入口无需感知内部拆分。
 * @module lib/tools
 */

export { tools, FEEDBACK_KINDS, truncateByBytes } from './tools/index.js'
