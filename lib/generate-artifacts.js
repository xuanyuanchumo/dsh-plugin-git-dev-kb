/**
 * 生成器的编排层（IO + 校验），工具与斜杠命令共用同一实现，避免两份逻辑漂移。
 *
 * 统一约束（FR-GEN-05）：任何产物在返回前必须过 `check()`；error 级不过就**拦下不输出**，
 * 只回违规与修法。生成器不猜业务意图：能由 diff 事实推出的自动填，推不出的写显式占位。
 *
 * @module lib/generate-artifacts
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { check } from './check/index.js'
import { readChanges } from './scan/changes.js'
import { defaultBranchOf } from './scan/repo.js'
import { analyzeChangeSet, draftPrBody, fillPlaceholders } from './draft.js'
import { CODES, makeError, isError } from './errors.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const TEMPLATES = path.resolve(HERE, '..', 'templates')

/** workflow 骨架变体 → 模板文件。 */
export const WORKFLOW_VARIANTS = {
  ci: 'workflows/ci.yml',
  release: 'workflows/release.yml',
  'pr-labeler': 'workflows/pr-labeler.yml',
  'dependency-ci': 'workflows/dependency-ci.yml',
}

/** 占位符默认值：宁可给可用默认，也不让 `{{VAR}}` 漏进产物。 */
export const DEFAULT_VARS = { DEFAULT_BRANCH: 'main', NODE_MAJOR: '22' }

function readTemplate(rel) {
  return readFileSync(path.join(TEMPLATES, rel), 'utf8')
}

/** 校验未过：只回违规与修法，绝不把不合格产物当成果输出（FR-GEN-05）。 */
function blockedText(target, res) {
  const items = (res?.violations ?? []).filter((v) => v.severity === 'error')
  const lines = [
    `生成物未通过 gitkb_check（target=${target}），已拦下不输出：`,
    ...items.map((v) => `- [error] ${v.rule_id} ${v.message}${v.fix_hint ? `（${v.fix_hint}）` : ''}`),
    '',
    '按上面的修法调整模板或变更集后重试；不要绕过校验直接使用。',
  ]
  return lines.join('\n')
}

/** 统一错误外包：保留统一错误码，同时给一段可直接展示的文本。 */
function errorResult(code, message, fallback) {
  const err = makeError(code, message, { fallback, degraded: false })
  return { ok: false, code, text: fallback ? `${message}\n建议：${fallback}` : message, error: err }
}

/**
 * 生成一个产物。
 * @param {{ kind: 'commit'|'pr'|'workflow', variant?: string, cwd?: string, host?: object, config?: object, base?: string, issue?: number }} opts
 * @returns {Promise<{ ok: boolean, kind: string, variant?: string, blocked?: boolean, tooMixed?: boolean, code?: string, text: string, error?: object }>}
 */
export async function generateArtifact(opts = {}) {
  const kind = opts.kind
  const config = opts.config ?? {}
  if (!['commit', 'pr', 'workflow'].includes(kind)) {
    return errorResult(CODES.EMPTY_INPUT, `未知产物类型 "${kind}"`, 'kind 取 commit / pr / workflow')
  }

  if (kind === 'workflow') {
    const variant = opts.variant ?? 'ci'
    const file = WORKFLOW_VARIANTS[variant]
    if (!file) return errorResult(CODES.EMPTY_INPUT, `未知 workflow 变体 "${variant}"`, `可选：${Object.keys(WORKFLOW_VARIANTS).join(' / ')}`)
    let raw
    try {
      raw = readTemplate(file)
    } catch {
      return errorResult(CODES.ENTRY_MISSING, `模板 ${file} 缺失`, '重装插件或检查 templates/ 是否完整')
    }
    // 默认分支优先取仓库真实默认分支（origin/HEAD 或 main/master/trunk）；
    // 不把当前 feature 分支当默认分支：探测只能回退到当前分支时，模板仍用 main。
    const detected = defaultBranchOf(opts.cwd ?? process.cwd(), { fallbackCurrent: false })
    const stable = detected && !detected.includes('/') ? detected : DEFAULT_VARS.DEFAULT_BRANCH
    const vars = {
      ...DEFAULT_VARS,
      DEFAULT_BRANCH: stable,
    }
    const filled = fillPlaceholders(raw, vars)
    if (filled.missing.length > 0) {
      return errorResult(CODES.ENTRY_MISSING, `模板 ${file} 含未定义占位符：${filled.missing.join(', ')}`, '在 generate-artifacts 的 DEFAULT_VARS 中补默认值')
    }
    const res = check('workflow', filled.text, { config })
    if (isError(res)) return { ...errorResult(res.code, res.message, res.fallback), kind, variant }
    if (!res.ok) return { ok: false, kind, variant, blocked: true, code: CODES.RULE_CONFLICT, text: blockedText('workflow', res) }
    const warns = (res.violations ?? []).filter((v) => v.severity !== 'error')
    const head = [
      `# gitkb_generate · workflow/${variant}`,
      `来源模板：templates/${file}（占位符已替换：${Object.keys(vars).join(' / ')}）`,
      `校验：workflow ok=true，warn=${warns.length}`,
      ...warns.map((v) => `- [${v.severity}] ${v.rule_id} ${v.message}`),
    ]
    return { ok: true, kind, variant, text: `${head.join('\n')}\n\n${filled.text}` }
  }

  const cwd = opts.cwd ?? process.cwd()
  const changes = await readChanges(cwd, opts.host ?? {}, { base: opts.base })
  if (!changes.ok) {
    return { ...errorResult(CODES.NOT_GIT_REPO, `无法读取变更集：${changes.error ?? '未知原因'}`, '确认目录是 git 仓库，或显式传 repo_path'), kind }
  }
  if (changes.files.length === 0) {
    return { ...errorResult(CODES.EMPTY_INPUT, '没有可归纳的变更（工作区干净且与 base 无差异）', '先提交或在工作区改动文件，或用 base 指定对比基线'), kind }
  }
  const analysis = analyzeChangeSet({ files: changes.files, commits: changes.commits, subjectMax: config.commit?.subjectMax })
  const env = `变更集：branch=${changes.branch ?? 'detached'} base=${changes.base ?? '无'} source=${changes.source} 文件=${changes.files.length} 提交=${changes.commits.length}`
  const flags = analysis.tooMixed ? `⚠ 变更过杂：${analysis.reasons.join('；')}` : '变更集中（未触发拆分阈值）'

  if (kind === 'commit') {
    const res = check('commit', analysis.suggested.message, { config })
    if (isError(res)) return { ...errorResult(res.code, res.message, res.fallback), kind }
    if (!res.ok) return { ok: false, kind, blocked: true, code: CODES.RULE_CONFLICT, text: blockedText('commit', res) }
    const warns = (res.violations ?? []).filter((v) => v.severity !== 'error')
    const head = [`# gitkb_generate · commit`, env, `校验：commit ok=true，warn=${warns.length}`, flags]
    if (warns.length) head.push(...warns.map((v) => `- [warn] ${v.rule_id} ${v.message}`))
    if (analysis.tooMixed) {
      head.push('', '拆分计划（可直接执行）：')
      analysis.groups.forEach((g, i) => {
        head.push(`${i + 1}. ${g.scope}（${g.count} 个文件）`, ...g.commands.map((c) => `   ${c}`))
      })
    }
    return { ok: true, kind, tooMixed: analysis.tooMixed, text: `${head.join('\n')}\n\n${analysis.suggested.message}` }
  }

  let template
  try {
    template = readTemplate('pull_request.md')
  } catch {
    return { ...errorResult(CODES.ENTRY_MISSING, 'PR 模板缺失', '重装插件或检查 templates/pull_request.md'), kind }
  }
  const draft = draftPrBody({
    branch: changes.branch,
    base: changes.base,
    files: changes.files,
    commits: changes.commits,
    template,
    analysis,
    issue: Number.isInteger(opts.issue) && opts.issue > 0 ? opts.issue : undefined,
  })
  const res = check('pr', draft.text, { config, meta: { files: changes.files.length } })
  if (isError(res)) return { ...errorResult(res.code, res.message, res.fallback), kind }
  if (!res.ok) return { ok: false, kind, blocked: true, code: CODES.RULE_CONFLICT, text: blockedText('pr', res) }
  const warns = (res.violations ?? []).filter((v) => v.severity !== 'error')
  const head = [`# gitkb_generate · pr`, env, `校验：pr ok=true，warn=${warns.length}`, flags]
  if (warns.length) head.push(...warns.map((v) => `- [warn] ${v.rule_id} ${v.message}`))
  if (draft.placeholders.length) head.push(`显式占位：${draft.placeholders.join('；')}`)
  return { ok: true, kind, tooMixed: analysis.tooMixed, text: `${head.join('\n')}\n\n${draft.text}` }
}
