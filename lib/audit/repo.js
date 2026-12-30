/**
 * 仓库卫生审计：只读盘点「规范设施是否到位」，输出评分与可定位的问题清单。
 * 直接复用 check 内核（workflow / gitattributes / codeowners / package / npmrc），不重复实现规则。
 * 不读 .git，不跑 git 命令，不做网络请求。
 * @module lib/audit/repo
 */

import { readdirSync, readFileSync, lstatSync } from 'node:fs'
import path from 'node:path'
import { checkWorkflow } from '../check/workflow.js'
import { checkGitattributes } from '../check/gitattributes.js'
import { checkCodeowners } from '../check/codeowners.js'
import { checkPackage } from '../check/package.js'
import { checkNpmrc } from '../check/npmrc.js'

const WEIGHT = { error: 20, warn: 8, info: 3 }
const MAX_WORKFLOWS = 20
/** 单个规范文本文件上限：审计只读固定路径，超大文件按不可读处理，避免一次审计拉满内存。 */
export const MAX_AUDIT_FILE_BYTES = 1024 * 1024
const CODEOWNERS_PATHS = ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS']

function readText(file) {
  try {
    // 不跟随符号链接：审计只读仓库内常规文件，避免经 .gitattributes/CODEOWNERS 链到仓外。
    const st = lstatSync(file)
    if (!st.isFile() || st.size > MAX_AUDIT_FILE_BYTES) return null
    return readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

function listDir(dir) {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

/**
 * 目录内是否存在匹配的**常规文件**。
 * 用 dirent 判断类型：不跟随符号链接，断链软链不会让 statSync 抛异常。
 */
function hasFile(root, pattern) {
  let entries
  try {
    entries = readdirSync(root, { withFileTypes: true })
  } catch {
    return false
  }
  return entries.some((e) => pattern.test(e.name) && e.isFile())
}

/**
 * @param {{ repoPath?: string }} [opts]
 * @returns {Promise<{ target: string, root: string, ok: boolean, score: number, findings: object[], checked: string[] }>}
 */
export async function auditRepo({ repoPath } = {}) {
  const root = path.resolve(repoPath ?? process.cwd())
  const findings = []
  const checked = []

  const add = (rule_id, severity, message, fix_hint, file) => {
    const item = { rule_id, severity, message, fix_hint }
    if (file) item.file = file
    findings.push(item)
  }

  // 1. 行尾策略
  const gitattributes = readText(path.join(root, '.gitattributes'))
  if (gitattributes === null) {
    add('AUD-001', 'warn', '缺少 .gitattributes，行尾策略未固化', '新增 * text=auto eol=lf，并覆盖 .bat/.cmd 为 CRLF')
  } else {
    checked.push('.gitattributes')
    for (const x of checkGitattributes(gitattributes).violations) add(x.rule_id, x.severity, x.message, x.fix_hint, '.gitattributes')
  }

  // 2. 忽略规则 / 许可证 / 变更日志 / 说明
  if (!hasFile(root, /^\.gitignore$/)) add('AUD-003', 'warn', '缺少 .gitignore', '忽略 node_modules、构建产物与本地配置')
  else checked.push('.gitignore')
  if (!hasFile(root, /^LICENSE(\.|$)/i)) add('AUD-005', 'warn', '缺少 LICENSE', '明确许可证，避免使用方合规风险')
  else checked.push('LICENSE')
  if (!hasFile(root, /^CHANGELOG(\.|$)/i)) add('AUD-006', 'info', '缺少 CHANGELOG', '按 Keep a Changelog 记录对外变更')
  else checked.push('CHANGELOG')
  if (!hasFile(root, /^README(\.|$)/i)) add('AUD-009', 'warn', '缺少 README', '写清用途、安装、配置与最小示例')
  else checked.push('README')

  // 3. CODEOWNERS
  const coPath = CODEOWNERS_PATHS.find((rel) => readText(path.join(root, rel)) !== null)
  if (!coPath) {
    add('AUD-004', 'warn', '缺少 CODEOWNERS（.github/、根目录或 docs/）', '配置目录属主，配合「Require review from Code Owners」')
  } else {
    checked.push(coPath)
    for (const x of checkCodeowners(readText(path.join(root, coPath))).violations) add(x.rule_id, x.severity, x.message, x.fix_hint, coPath)
  }

  // 4. CI workflow：逐文件跑官方规则集（权限/SHA/超时/明文/并发/pull_request_target）
  const wfDir = path.join(root, '.github', 'workflows')
  const wfFiles = listDir(wfDir).filter((n) => /\.ya?ml$/i.test(n)).slice(0, MAX_WORKFLOWS)
  if (wfFiles.length === 0) {
    add('AUD-010', 'warn', '未发现 .github/workflows 下的 CI 配置', '至少提供 lint + test 的 PR 检查')
  }
  for (const name of wfFiles) {
    const rel = `.github/workflows/${name}`
    const text = readText(path.join(wfDir, name))
    if (text === null) continue
    checked.push(rel)
    for (const x of checkWorkflow(text).violations) add(x.rule_id, x.severity, x.message, x.fix_hint, rel)
  }

  // 5. 发布包元数据与 .npmrc 安全（存在才检查；非 JS 仓库不强制要求 package.json）
  const pkgText = readText(path.join(root, 'package.json'))
  if (pkgText !== null) {
    checked.push('package.json')
    for (const x of checkPackage(pkgText).violations) add(x.rule_id, x.severity, x.message, x.fix_hint, 'package.json')
  }
  const npmrcText = readText(path.join(root, '.npmrc'))
  if (npmrcText !== null) {
    checked.push('.npmrc')
    for (const x of checkNpmrc(npmrcText).violations) add(x.rule_id, x.severity, x.message, x.fix_hint, '.npmrc')
  }

  // 评分：错误权重最高；只读、可复现，不做主观加分。
  const penalty = findings.reduce((sum, f) => sum + (WEIGHT[f.severity] ?? 0), 0)
  const score = Math.max(0, 100 - penalty)
  const errors = findings.filter((f) => f.severity === 'error').length
  return { target: 'repo', root, ok: errors === 0, score, findings, checked }
}
