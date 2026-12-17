/**
 * 面向用户的文本格式化：工具与斜杠命令共用同一套输出口径，避免两处实现漂移。
 * 只做纯字符串拼装，无宿主依赖、无 I/O。
 * @module lib/format
 */

import { renderAutofix, formatAutofixHint } from './autofix.js'

const SEV_ICON = { error: '✖', warn: '▲', info: 'ℹ' }
export const AUTHORITY_LABEL = { official: '官方规范', practice: '工程实践', mixed: '官方+实践' }

/**
 * 校验结论文本。
 * @param {{ ok?: boolean, target?: string, violations?: object[], skipped?: boolean }} res
 * @param {string} [content] 原始待校验文本：有 autofix 时据此渲染 diff 级建议（FR-CK-07）
 */
export function formatCheck(res, content = '') {
  if (res?.skipped) return `⏭️ ${res.target ?? ''} 校验已按配置跳过（rules.secret.enabled=false）`
  const violations = res?.violations ?? []
  const head = res?.ok ? `✅ 通过（${res.target ?? ''}）` : `❌ 未通过（${res.target ?? ''}）：${violations.filter((v) => v.severity === 'error').length} 个 error`
  if (violations.length === 0) return head
  const lines = violations.map((v) => {
    const icon = SEV_ICON[v.severity] ?? '·'
    // 内置规则带知识条目引用；自定义规则（X-xxx）没有 doc_ref，回落为「自定义规则」而不是 [kb:undefined]。
    const ref = v.doc_ref ? `（[kb:${v.doc_ref}]）` : '（自定义规则）'
    const where = v.line ? `（第 ${v.line} 行）` : ''
    const base = `${icon} [${v.severity}] ${v.rule_id}: ${v.message}${where}\n   修法：${v.fix_hint}${ref}`
    if (!v.autofix) return base
    const hint = formatAutofixHint(renderAutofix(content, v.autofix))
    return hint ? `${base}\n${hint}` : base
  })
  return `${head}\n${lines.join('\n')}`
}

/**
 * 检索结果文本（含引用与降级说明）。
 * @param {{ hits?: object[], note?: string|null, degraded?: boolean }} res
 */
export function formatSearch(res) {
  const hits = res?.hits ?? []
  const parts = []
  if (res?.note) parts.push(res.note)
  if (res?.degraded) parts.push('（索引缺失，已内存重建；结果可能略慢）')
  if (hits.length === 0) {
    if (!res?.note) parts.push('无结果')
    return parts.join('\n')
  }
  for (const h of hits) {
    const authority = AUTHORITY_LABEL[h.authority] ?? AUTHORITY_LABEL.practice
    const confidence = typeof h.confidence === 'number' ? `相关度 ${h.confidence.toFixed(2)}` : ''
    const low = typeof h.confidence === 'number' && h.confidence < 0.5 ? '（低相关，优先用 gitkb_read 核对或换关键词）' : ''
    const flags = [authority, confidence, h.stale ? 'stale' : '', h.deprecated ? '已废弃' : '', h.related?.length ? `相关：${h.related.join('、')}` : '']
      .filter(Boolean)
      .join('；')
    parts.push(`- [kb:${h.id}@${h.version}] ${h.title}（${flags}）${low}\n  ${h.snippet}`)
  }
  return parts.join('\n')
}

/**
 * 仓库扫描结论文本。
 * @param {object} res scanRepo 返回值
 */
export function formatScan(res) {
  if (!res?.ok) return `⚠️ 不是 Git 仓库或元数据不可读（${res?.code ?? 'GITKB_1001'}）；请在仓库根目录调用或传入 cwd`
  const head = res.detached ? `detached@${res.headSha ?? '?'}` : res.currentBranch ?? '?'
  const lines = [
    `flow=${res.flow} confidence=${res.confidence ?? 0} target=${res.targetBranch ?? '?'}${res.fallback ? '（识别失败，请确认）' : ''}`,
    `当前分支=${head} 默认分支=${res.defaultBranch ?? '?'} 分支数=${res.branches?.length ?? 0}${res.sampled ? '（采样）' : ''}${res.cached ? '（缓存结果，10s 内复用）' : ''}`,
  ]
  if (res.commitCount !== null && res.commitCount !== undefined) {
    lines.push(`提交数=${res.commitCount}${res.commitSampled && res.commitLimit ? `（采样近 ${res.commitLimit} 条）` : ''}`)
  }
  if (res.note) lines.push(`提示：${res.note}`)
  return lines.join('\n')
}

/**
 * 审计结论文本。
 * @param {{ score?: number, ok?: boolean, checked?: string[], findings?: object[] }} res
 * @param {number} [maxFindings] 最多展示条数
 */
export function formatAudit(res, maxFindings = 20) {
  const findings = res?.findings ?? []
  const summary = `score=${res?.score ?? 0}/100 ${res?.ok ? '✅ 无 error' : '❌ 存在 error'} 已检查 ${res?.checked?.length ?? 0} 项`
  if (findings.length === 0) return `${summary}\n无问题`
  const shown = findings.slice(0, maxFindings).map((f) => `- [${f.severity}] ${f.rule_id}: ${f.message}${f.file ? ` (${f.file})` : ''}\n  修法：${f.fix_hint}`)
  if (findings.length > shown.length) shown.push(`…另有 ${findings.length - shown.length} 条（用 gitkb_audit 查看完整列表）`)
  return `${summary}\n${shown.join('\n')}`
}
