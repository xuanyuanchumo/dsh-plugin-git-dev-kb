/**
 * 工具注册表聚合：按领域拆分的 8 个 gitkb_* 工具按稳定顺序导出。
 * @module lib/tools/index
 */

import { searchTool } from './search.js'
import { readTool } from './read.js'
import { checkTool } from './check.js'
import { repoTool } from './repo-scan.js'
import { auditTool } from './audit.js'
import { templateTool } from './template.js'
import { generateTool } from './generate.js'
import { feedbackTool } from './feedback.js'

export const tools = [
  searchTool,
  readTool,
  checkTool,
  repoTool,
  auditTool,
  templateTool,
  generateTool,
  feedbackTool,
]

export { FEEDBACK_KINDS, truncateByBytes } from './shared.js'
