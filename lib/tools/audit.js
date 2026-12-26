/**
 * gitkb_audit 工具：整仓规范设施审计与评分，支持宿主 jobs 后台执行（失败降级同步）。只读。
 * @module lib/tools/audit
 */

import { auditRepo } from '../audit/repo.js'
import { resolveCwd } from '../cwd.js'
import { formatAudit } from '../format.js'
import { outputSchema, record, textResult } from './shared.js'
import { injectJobSummary } from './inject.js'

export const auditTool = {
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
  output: outputSchema({
    ok: { type: 'boolean' },
    score: { type: 'number' },
    findings: { type: 'array' },
    code: { type: 'string' },
  }),
  async execute(args, exec = {}, host = {}) {
    const repoPath = resolveCwd(exec, args)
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
}
