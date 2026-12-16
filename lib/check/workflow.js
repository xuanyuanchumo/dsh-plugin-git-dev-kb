/**
 * GitHub Actions workflow 校验。纯函数，YAML 经零依赖子集解析。
 * FR-CK-04 的 7 类问题：权限、SHA 固定、并发、明文密钥、超时、缓存 key、job 依赖成环。
 * @module lib/check/workflow
 */

import { parseYaml } from '../yaml-mini.js'

function v(rule_id, severity, message, doc_ref, fix_hint) {
  return { rule_id, severity, message, doc_ref, fix_hint }
}

/** `needs` 允许字符串或字符串数组（YAML 里也可能写成逗号分隔的一行）。 */
function needsOf(job) {
  const raw = job?.needs
  if (typeof raw === 'string') return raw.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean)
  if (Array.isArray(raw)) return raw.map((s) => String(s).trim()).filter(Boolean)
  return []
}

/**
 * 检测 job 依赖成环与悬空依赖。返回每条边只报一次，避免环上每个节点都刷一条。
 * @param {Record<string, any>} jobs
 * @returns {{ cycles: string[][], unknown: Array<{ job: string, need: string }> }}
 */
export function analyzeJobNeeds(jobs = {}) {
  const names = Object.keys(jobs)
  const graph = new Map(names.map((name) => [name, needsOf(jobs[name])]))
  const unknown = []
  for (const [job, needs] of graph) {
    for (const need of needs) if (!graph.has(need)) unknown.push({ job, need })
  }
  const cycles = []
  const visited = new Set()
  const visiting = new Map()
  const dfs = (name, stack) => {
    if (visited.has(name)) return
    if (visiting.has(name)) {
      const at = stack.indexOf(name)
      cycles.push([...stack.slice(at), name])
      return
    }
    visiting.set(name, stack.length)
    stack.push(name)
    for (const need of graph.get(name) ?? []) {
      if (graph.has(need)) dfs(need, stack)
    }
    stack.pop()
    visiting.delete(name)
    visited.add(name)
  }
  for (const name of names) dfs(name, [])
  return { cycles, unknown }
}

/** 缓存步骤的 key 是否包含稳定内容哈希（锁文件 hashFiles / commit SHA / run_id 等）。 */
function isStableCacheKey(key) {
  return /hashFiles\s*\(|github\.(?:sha|run_id|run_number|ref)|inputs\./i.test(key)
}

/** 逐行扫描明文密钥：同一文件里用了 secrets 不代表其他行没有硬编码。 */
function findPlaintextSecret(text) {
  const re = /(password|secret|token|api[_-]?key)\s*[:=]\s*["']?[A-Za-z0-9_\-]{12,}/i
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*#/.test(line)) continue
    if (/\$\{\{\s*secrets\./i.test(line)) continue
    if (re.test(line)) return line.trim()
  }
  return null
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
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    return { target: 'workflow', ok: false, violations: [v('WF-000', 'error', 'workflow 顶层必须是映射（permissions/jobs）', 'ci/actions-permissions', '检查 YAML 顶层结构')] }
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
    for (const step of Array.isArray(job.steps) ? job.steps : []) {
      const uses = step?.uses
      if (typeof uses === 'string' && !uses.startsWith('./') && !/@[0-9a-f]{40}$/.test(uses)) {
        violations.push(v('WF-002', 'warn', `action "${uses}" 未固定到 commit SHA`, 'ci/actions-permissions', '固定到 40 位 SHA'))
      }
      // WF-007：缓存 key 必须绑定锁文件哈希或 commit SHA，否则跨分支/跨提交命中旧依赖。
      if (typeof uses === 'string' && /^actions\/cache(@|$)/.test(uses)) {
        const key = step?.with?.key
        if (typeof key !== 'string' || key.trim() === '') {
          violations.push(v('WF-007', 'warn', `job "${jobName}" 的缓存步骤缺少 key`, 'ci/actions-permissions', '设置 key: ${{ runner.os }}-deps-${{ hashFiles(\'**/pnpm-lock.yaml\') }}'))
        } else if (!isStableCacheKey(key)) {
          violations.push(v('WF-007', 'warn', `job "${jobName}" 的缓存 key 未包含锁文件哈希或 commit SHA`, 'ci/actions-permissions', '在 key 中加入 hashFiles(...) 或 github.sha'))
        }
      }
    }
  }
  // WF-008：job 依赖成环（GitHub 会拒绝整份 workflow）或引用不存在的 job。
  const { cycles, unknown } = analyzeJobNeeds(jobs)
  if (cycles.length) {
    const path = cycles[0].join(' → ')
    violations.push(v('WF-008', 'error', `job 依赖成环：${path}`, 'ci/actions-permissions', '拆开 needs 依赖，保证 DAG 无环'))
  }
  for (const { job, need } of unknown) {
    violations.push(v('WF-008', 'error', `job "${job}" 的 needs 引用了不存在的 job "${need}"`, 'ci/actions-permissions', '改成已定义的 job 名，或补上该 job'))
  }
  const plaintext = findPlaintextSecret(text)
  if (plaintext) {
    violations.push(v('WF-004', 'error', '疑似明文密钥，须走 secrets', 'ci/actions-permissions', '改用 ${{ secrets.NAME }}'))
  }
  return { target: 'workflow', ok: !violations.some((x) => x.severity === 'error'), violations }
}
