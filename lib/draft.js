/**
 * 生成器的纯函数层（无 IO、无宿主依赖，便于单测）：
 *   - `analyzeChangeSet`：把「变更文件 + 区间提交」归纳成 type/scope/标题，判断是否过杂，
 *     给出**可执行**的拆分建议（按目录分组 + 明确的 `git add` 命令）。
 *   - `draftPrBody`：按 PR 模板填充变更摘要 / 测试说明 / 影响面 / 风险与回滚，
 *     无法自动推断的内容一律写**显式占位**（`待补充`），不留空段。
 *   - `fillPlaceholders`：workflow 骨架的 `{{VAR}}` 替换；返回缺失变量，避免静默产出坏 YAML。
 *
 * 设计取舍：生成器不猜业务意图。能从 diff 事实推出的（涉及哪些范围、新增/修改/删除各几个、
 * 是否触及发布元数据）自动填；推不出的（为什么改、怎么测）只给可编辑的占位，绝不编造。
 *
 * @module lib/draft
 */

/** 过杂判定阈值：文件数 / 涉及范围数 / 提交类型数，任一超限即建议拆分。 */
export const DRAFT_LIMITS = { maxFiles: 12, maxScopes: 3, maxTypes: 2 }
/** 摘要里每个范围最多列几个文件名（其余折叠成「等 n 个」）。 */
const FILES_PER_GROUP_INLINE = 3
/** 正文单行预算：与 CC-003 的 100 字符上限对齐，留 8 字符余量。 */
const BODY_LINE_BUDGET = 92

/** 把路径按压行预算折叠成一行：超出预算就折成「等 n 个」，保证不触发 CC-003。 */
function inlinePaths(scope, paths) {
  let line = `- ${scope}：`
  let used = 0
  for (const p of paths) {
    const next = used === 0 ? p : `、${p}`
    if (line.length + next.length > BODY_LINE_BUDGET) break
    line += next
    used += 1
  }
  if (used === 0) return `${line}${paths.length} 个文件`
  return used < paths.length ? `${line} 等 ${paths.length} 个` : line
}

/** 根目录文件只能逐个 `git add`：按行预算切成多条命令，保证每条都可直接执行。 */
function chunkCommands(paths) {
  const out = []
  let current = []
  for (const p of paths) {
    const candidate = [...current, p].join(' ')
    if (current.length > 0 && `git add -- ${candidate}`.length > BODY_LINE_BUDGET) {
      out.push(`git add -- ${current.join(' ')}`)
      current = [p]
    } else {
      current.push(p)
    }
  }
  if (current.length > 0) out.push(`git add -- ${current.join(' ')}`)
  return out
}

const TYPE_VERB = {
  A: '新增',
  M: '修改',
  D: '删除',
  R: '重命名',
  C: '复制',
  T: '改类型',
}

/** 取文件所属范围：`lib/scan/repo.js` → `lib`，根目录文件 → `(root)`。 */
export function scopeOf(filePath) {
  const p = String(filePath ?? '').replace(/\\/g, '/')
  const idx = p.indexOf('/')
  return idx > 0 ? p.slice(0, idx) : '(root)'
}

/** 统计各状态数量，按 A/M/D/R 固定顺序输出（保证快照稳定）。 */
function countByStatus(files) {
  const counts = { A: 0, M: 0, D: 0, R: 0, other: 0 }
  for (const f of files) {
    const s = String(f.status ?? 'M').charAt(0).toUpperCase()
    if (s in counts && s !== 'other') counts[s] += 1
    else counts.other += 1
  }
  return counts
}

/** 把状态计数写成中文短语：`新增 2、修改 1`。 */
function statusPhrase(counts) {
  const parts = []
  for (const key of ['A', 'M', 'D', 'R']) {
    if (counts[key] > 0) parts.push(`${TYPE_VERB[key]} ${counts[key]}`)
  }
  if (counts.other > 0) parts.push(`其他 ${counts.other}`)
  return parts.join('、') || '无变更'
}

/** 按范围分组，组内按路径排序（输出确定性）；组按文件数降序、同数按名称升序。 */
export function groupByScope(files) {
  const map = new Map()
  for (const f of files) {
    const scope = scopeOf(f.path)
    if (!map.has(scope)) map.set(scope, [])
    map.get(scope).push(f)
  }
  const groups = [...map.entries()].map(([scope, items]) => {
    const paths = items.map((x) => x.path).sort()
    // 目录范围用目录参数（短且可执行）；根文件只能逐个列，按行预算拆成多条命令。
    const commands = scope === '(root)' ? chunkCommands(paths) : [`git add -- ${scope}/`]
    return { scope, paths, count: paths.length, commands }
  })
  groups.sort((a, b) => b.count - a.count || a.scope.localeCompare(b.scope))
  return groups
}

/** 提交里出现最多的 type（忽略非 Conventional Commits 的 subject）。 */
function dominantType(commits) {
  const tally = new Map()
  for (const c of commits ?? []) {
    if (c?.type) tally.set(c.type, (tally.get(c.type) ?? 0) + 1)
  }
  let best = null
  let bestN = 0
  for (const [type, n] of tally) {
    if (n > bestN) {
      best = type
      bestN = n
    }
  }
  return best
}

/** 提交里唯一 scope（全部一致才算），否则 null。 */
function uniformScope(commits) {
  const scopes = new Set((commits ?? []).map((c) => c?.scope).filter(Boolean))
  return scopes.size === 1 ? [...scopes][0] : null
}

/** 从文件路径猜 type（提交里没有可用 type 时的兜底）。 */
export function inferTypeFromFiles(files) {
  const paths = files.map((f) => String(f.path ?? '').replace(/\\/g, '/'))
  if (paths.length === 0) return 'chore'
  const every = (re) => paths.every((p) => re.test(p))
  if (every(/^docs\//)) return 'docs'
  if (every(/^\.github\/workflows\//)) return 'ci'
  if (every(/(^tests?\/|\.test\.[cm]?js$|\.spec\.[cm]?js$)/)) return 'test'
  if (every(/(^package\.json$|^package-lock\.json$|^pnpm-lock\.yaml$|^\.npmrc$)/)) return 'build'
  const counts = countByStatus(files)
  if (counts.D > 0 && counts.A === 0 && counts.M === 0) return 'chore'
  return counts.A > 0 ? 'feat' : 'fix'
}

/**
 * 归纳变更集。
 * @param {{ files?: {status: string, path: string}[], commits?: object[], subjectMax?: number, limits?: object }} input
 * @returns {{
 *   files: number, scopes: string[], types: string[], tooMixed: boolean, reasons: string[],
 *   groups: object[], counts: object,
 *   suggested: { type: string, scope: string|null, subject: string, message: string, placeholder: boolean }
 * }}
 */
export function analyzeChangeSet(input = {}) {
  const files = Array.isArray(input.files) ? input.files.filter((f) => f?.path) : []
  const commits = Array.isArray(input.commits) ? input.commits.filter((c) => c?.subject) : []
  const limits = { ...DRAFT_LIMITS, ...(input.limits ?? {}) }
  const subjectMax = Number.isInteger(input.subjectMax) && input.subjectMax > 0 ? input.subjectMax : 72

  const groups = groupByScope(files)
  const scopes = groups.map((g) => g.scope)
  const counts = countByStatus(files)
  const types = [...new Set(commits.map((c) => c.type).filter(Boolean))]

  const reasons = []
  if (files.length > limits.maxFiles) reasons.push(`变更文件 ${files.length} 个 > ${limits.maxFiles}`)
  if (scopes.length > limits.maxScopes) reasons.push(`涉及范围 ${scopes.length} 个（${scopes.join('、')}）> ${limits.maxScopes}`)
  if (types.length > limits.maxTypes) reasons.push(`提交类型 ${types.length} 种（${types.join('、')}）> ${limits.maxTypes}`)
  const tooMixed = reasons.length > 0

  const type = dominantType(commits) ?? inferTypeFromFiles(files)
  const scope = uniformScope(commits) ?? (scopes.length === 1 && scopes[0] !== '(root)' ? scopes[0] : null)
  const head = `${type}${scope ? `(${scope})` : ''}`

  const desc = files.length === 0 ? '无文件变更' : `${statusPhrase(counts)}，共 ${files.length} 个文件`
  const rawSubject = tooMixed ? `chore: 待拆分（${files.length} 个文件跨 ${scopes.length} 个范围）` : `${head}: ${desc}`
  // 标题超长时保留 type/scope，压缩描述（不做截断半句的傻事，直接换成计数摘要）。
  const subject = rawSubject.length <= subjectMax ? rawSubject : `${head}: 调整 ${files.length} 个文件`

  const body = []
  if (tooMixed) {
    body.push('本提交包含多个主题，建议按下面的分组拆成多个提交：', '')
    groups.forEach((g, i) => {
      body.push(`${i + 1}. ${g.scope}（${g.count} 个文件）：`)
      for (const cmd of g.commands) body.push(`   ${cmd}`)
    })
    body.push('')
  } else {
    body.push('改动范围：')
    for (const g of groups) {
      body.push(inlinePaths(g.scope, g.paths))
    }
    body.push('')
  }
  body.push('<!-- 待补充：一句话说明这次变更的动机（why），必要时补 BREAKING CHANGE 脚注 -->')

  return {
    files: files.length,
    scopes,
    types,
    tooMixed,
    reasons,
    groups,
    counts,
    suggested: {
      type,
      scope,
      subject,
      message: [subject, '', ...body].join('\n').replace(/\n+$/, '\n'),
      placeholder: true,
    },
  }
}

/** 段尾判定：下一个 `##` 标题，或 issue 关联脚注（Closes / Fixes / Refs）。 */
function isSectionBoundary(line) {
  return /^##\s/.test(line) || /^(Closes|Fixes|Refs)\b/i.test(line.trim())
}

/** 把模板中某个 `## 标题` 段落整体替换为给定行；找不到该段则原样返回。 */
function replaceSection(lines, title, bodyLines) {
  const start = lines.findIndex((l) => l.trim() === `## ${title}`)
  if (start < 0) return lines
  let end = lines.length
  for (let i = start + 1; i < lines.length; i += 1) {
    if (isSectionBoundary(lines[i])) {
      end = i
      break
    }
  }
  const tail = lines.slice(end)
  // 段尾保留一个空行，再接下一段或文末。
  return [...lines.slice(0, start + 1), '', ...bodyLines, '', ...tail].map((l, i, arr) => {
    // 折叠连续空行（保留缩进内容原样）。
    if (l === '' && arr[i - 1] === '' && i > 0) return null
    return l
  }).filter((l) => l !== null)
}

/**
 * 按 PR 模板生成描述草稿。
 * @param {{ branch?: string|null, base?: string|null, files?: object[], commits?: object[], template: string, analysis?: object, issue?: string }} input
 * @returns {{ text: string, title: string, placeholders: string[], tooMixed: boolean }}
 */
export function draftPrBody(input) {
  const template = String(input.template ?? '')
  const analysis = input.analysis ?? analyzeChangeSet({ files: input.files, commits: input.commits })
  const files = Array.isArray(input.files) ? input.files : []
  const commits = Array.isArray(input.commits) ? input.commits : []
  const placeholders = []

  const lines = template.split(/\r?\n/)
  const head = `${analysis.suggested.type}${analysis.suggested.scope ? `(${analysis.suggested.scope})` : ''}`
  const title = analysis.tooMixed ? `${head}: 整理 ${analysis.files} 个文件的改动（建议拆分）` : analysis.suggested.subject
  lines[0] = title

  const summary = []
  summary.push(`- 变更 ${analysis.files} 个文件（${statusPhrase(analysis.counts)}），涉及 ${analysis.scopes.length} 个范围：${analysis.scopes.join('、') || '无'}`)
  for (const g of analysis.groups.slice(0, 6)) {
    const inline = g.paths.slice(0, FILES_PER_GROUP_INLINE).join('、')
    const more = g.paths.length > FILES_PER_GROUP_INLINE ? ` 等 ${g.paths.length} 个` : ''
    summary.push(`- \`${g.scope}\`：${inline}${more}`)
  }
  if (analysis.groups.length > 6) summary.push(`- 其余 ${analysis.groups.length - 6} 个范围见 \`git diff --stat\``)
  if (commits.length > 0) summary.push(`- 区间提交 ${commits.length} 条：${commits.slice(0, 5).map((c) => `\`${c.subject}\``).join('；')}`)
  if (analysis.tooMixed) summary.push(`- ⚠ 变更过杂（${analysis.reasons.join('；')}），建议按 \`gitkb_generate kind=commit\` 的拆分计划拆 PR`)

  const testLines = [
    '<!-- 生成器无法替你判断测试充分性：以下占位必须逐条改写或勾选 -->',
    '- [ ] 待补充：本地执行的验证命令与结果（如 `npm run verify`）',
    '- [ ] 待补充：新增/修改行为的覆盖方式（单测名或手动步骤）',
    '- [ ] 待补充：未覆盖部分及原因（没有就写「无」）',
  ]
  placeholders.push('测试说明：3 条待补充')

  const impact = []
  impact.push(`- 触及范围：${analysis.scopes.join('、') || '无'}`)
  const releaseMeta = files.map((f) => f.path).filter((p) => /(^package\.json$|^dsh-plugin\.json$|^SHA256SUMS$|^kb\/meta\/)/.test(p))
  const apiSurface = files.map((f) => f.path).filter((p) => /^lib\/(index|tools|commands)\b/.test(p))
  impact.push(releaseMeta.length > 0 ? `- ⚠ 触及发布元数据（${releaseMeta.join('、')}）：需同步版本号与校验和` : '- 未触及发布元数据（package.json / dsh-plugin.json / SHA256SUMS）')
  impact.push(apiSurface.length > 0 ? `- ⚠ 触及宿主接缝（${apiSurface.join('、')}）：需复核工具/命令签名与 schema 预算` : '- 未触及宿主接缝（lib/index.js、lib/tools.js、lib/commands/）')
  impact.push(`- 分支：\`${input.branch ?? 'detached'}\` → \`${input.base ?? '未探测到 base'}\``)

  const risk = [
    '- 风险：待补充（按「影响面 × 触发概率」写一句；不确定就写「低：变更集中在内部模块，无对外契约变化」）',
    '- 回滚：`git revert <commit>`；若含数据/配置变更，补充回滚后需要恢复的状态',
  ]
  placeholders.push('风险与回滚：2 条待补充')

  let out = lines
  out = replaceSection(out, '变更摘要', summary)
  out = replaceSection(out, '测试说明', testLines)
  out = replaceSection(out, '影响面', impact)
  out = replaceSection(out, '风险与回滚', risk)
  // 模板里若缺「风险与回滚」段（旧模板），补在 Closes 之前，保证 FR-GEN-03 的字段齐全。
  if (!out.some((l) => l.trim() === '## 风险与回滚')) {
    const closesAt = out.findIndex((l) => /^Closes\s/i.test(l.trim()))
    const at = closesAt >= 0 ? closesAt : out.length
    out = [...out.slice(0, at), '## 风险与回滚', '', ...risk, '', ...out.slice(at)]
  }

  const issue = String(input.issue ?? '').trim()
  const text = out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\n+$/, '\n')
  return {
    text: issue ? text.replace(/Closes\s+#<issue>/, `Closes #${issue}`) : text,
    title,
    placeholders,
    tooMixed: analysis.tooMixed,
  }
}

/**
 * 替换 workflow 骨架里的 `{{VAR}}`。
 * @param {string} text
 * @param {Record<string, string>} vars
 * @returns {{ text: string, missing: string[] }} missing 为模板中未被赋值、原样残留的变量名
 */
export function fillPlaceholders(text, vars) {
  const missing = new Set()
  const out = String(text ?? '').replace(/\{\{([A-Z0-9_]+)\}\}/g, (all, name) => {
    const value = vars?.[name]
    if (value === undefined || value === null || String(value).trim() === '') {
      missing.add(name)
      return all
    }
    return String(value)
  })
  return { text: out, missing: [...missing] }
}
