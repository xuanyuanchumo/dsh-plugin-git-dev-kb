/**
 * gitkb_repo_scan 工具：只读扫描仓库推断 flow + 首次会话上下文注入。只读。
 * @module lib/tools/repo-scan
 */

import { scanRepo, applyFlowOverride } from '../scan/repo.js'
import { loadEffectiveConfig } from '../repo-config.js'
import { resolveCwd } from '../cwd.js'
import { CODES, makeError } from '../errors.js'
import { formatScan } from '../format.js'
import { outputSchema, record, textResult } from './shared.js'
import { injectRepoContext } from './inject.js'

export const repoTool = {
  name: 'gitkb_repo_scan',
  description: '只读扫描仓库推断 flow；仅在需要当前仓库上下文时调用。',
  parameters: { type: 'object', additionalProperties: false, properties: { cwd: { type: 'string', description: '仓库根目录（默认会话目录）' } } },
  output: outputSchema({
    flow: { type: 'string' },
    confidence: { type: 'number' },
    code: { type: 'string' },
  }),
  async execute(args, exec = {}, host = {}) {
    const cwd = resolveCwd(exec, args)
    const scanned = await scanRepo({ cwd, subprocess: host.subprocess, logger: host.logger })
    const { config: repoCfg, error: configError } = loadEffectiveConfig(cwd, { logger: host.logger })
    if (configError) record(host, 'recordException', { scope: 'config', code: 'GITKB_2001', message: configError.message })
    const res = applyFlowOverride(scanned, repoCfg.flow)
    injectRepoContext(exec, host, cwd, res)
    const warn = configError ? `\n⚠️ 配置无效，已降级可用层：${configError.message}` : ''
    if (!res.ok) {
      return textResult({ ...makeError(res.code ?? CODES.NOT_GIT_REPO, '当前目录不是 Git 仓库，无法推断分支模型', { fallback: '在仓库根目录调用，或传入 cwd', degraded: false }), ...res, text: formatScan(res) + warn })
    }
    return textResult({ ...res, text: formatScan(res) + warn })
  },
}
