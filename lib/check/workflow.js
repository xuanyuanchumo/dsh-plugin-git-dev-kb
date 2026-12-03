/**
 * GitHub Actions workflow 校验。纯函数，YAML 经零依赖子集解析。
 * @module lib/check/workflow
 */

import { parseYaml } from '../yaml-mini.js'

function v(rule_id, severity, message, doc_ref, fix_hint) {
  return { rule_id, severity, message, doc_ref, fix_hint }
}

/**
 * @param {string} content workflow YAML 文本
 */
export function checkWorkflow(content) {
  const violations = []
  const text = String(content ?? '')
  if (text.trim() === '') {
    return { target: 'workflow', ok: false, violations: [v('WF-000', 'error', 'workflow 为空', 'ci/actions-permissions', '填写 jobs 与 permissions')] }
  }
  let doc
  try {
    doc = parseYaml(text)
  } catch {
    return { target: 'workflow', ok: false, violations: [v('WF-000', 'error', 'workflow YAML 解析失败', 'ci/actions-permissions', '检查缩进与语法')] }
  }
  const perms = doc.permissions
  if (perms === undefined || perms === null) {
    violations.push(v('WF-001', 'error', '缺少 permissions 声明（默认过宽）', 'ci/actions-permissions', '显式声明最小权限，如 contents: read'))
  } else if (perms === 'write-all' || perms === 'write') {
    violations.push(v('WF-001', 'error', 'permissions 过宽（write-all）', 'ci/actions-permissions', '收窄到具体 scope'))
  }
  if (!doc.concurrency) {
    violations.push(v('WF-003', 'warn', '缺少 concurrency，可能重复运行', 'ci/actions-permissions', '配置 concurrency.group 与 cancel-in-progress'))
  }
  // WF-006：pull_request_target 在 fork PR 场景可触达密钥，须确认必要性。
  if (/\bpull_request_target\b/.test(text)) {
    violations.push(v('WF-006', 'warn', '使用了 pull_request_target（可触达 secrets 与写权限）', 'ci/actions-permissions', '优先 pull_request；确需使用时禁止 checkout PR head 代码，并最小化权限'))
  }
  const jobs = doc.jobs ?? {}
  for (const [jobName, job] of Object.entries(jobs)) {
    if (!job || typeof job !== 'object') continue
    if (!job['timeout-minutes']) {
      violations.push(v('WF-005', 'warn', `job "${jobName}" 缺少 timeout-minutes`, 'ci/actions-permissions', '设置合理超时'))
    }
    for (const step of job.steps ?? []) {
      const uses = step?.uses
      if (typeof uses === 'string' && !uses.startsWith('./') && !/@[0-9a-f]{40}$/.test(uses)) {
        violations.push(v('WF-002', 'warn', `action "${uses}" 未固定到 commit SHA`, 'ci/actions-permissions', '固定到 40 位 SHA'))
      }
    }
  }
  if (/(password|secret|token|api[_-]?key)\s*[:=]\s*["']?[A-Za-z0-9_\-]{12,}/i.test(text) && !/\$\{\{\s*secrets\./.test(text)) {
    violations.push(v('WF-004', 'error', '疑似明文密钥，须走 secrets', 'ci/actions-permissions', '改用 ${{ secrets.NAME }}'))
  }
  return { target: 'workflow', ok: !violations.some((x) => x.severity === 'error'), violations }
}
