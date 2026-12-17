import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { search, readEntry, loadIndex, clearIndexCache } from '../../lib/kb-search.js'

/** 构造一个最小知识库根（builtin/team/meta）。 */
function makeKb(entries = []) {
  const root = mkdtempSync(path.join(tmpdir(), 'gitkb-team-'))
  for (const layer of ['builtin', 'team', 'meta']) mkdirSync(path.join(root, layer), { recursive: true })
  for (const e of entries) {
    const file = path.join(root, e.layer, `${e.id.replaceAll('/', '-')}.md`)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, [
      '---',
      `id: ${e.id}`,
      `title: ${e.title}`,
      'type: rule',
      'flow: [any]',
      'stage: [branch]',
      'tool: [git]',
      'ci_platform: []',
      `priority: P0`,
      `version: ${e.version}`,
      'last_reviewed: 2026-12-01',
      'owner: team',
      `authority: ${e.authority ?? 'practice'}`,
      `tags: [${e.tag ?? 'gitflow'}]`,
      'rule_refs: []',
      `deprecated_by: ${e.deprecatedBy ?? 'null'}`,
      '---',
      '',
      '## 规则',
      e.body ?? `${e.title} 正文`,
      '',
      '## 正例',
      '正例',
      '',
      '## 反例',
      '反例',
      '',
      '## 判定方法',
      '判定',
      '',
    ].join('\n'))
  }
  return root
}

test('团队层同 id 覆盖内置层：检索/读取都返回团队版本（FR-KB-08）', () => {
  const root = makeKb([
    { layer: 'builtin', id: 'flows/gitflow', title: '内置 GitFlow', version: '1.0.0', body: '内置正文' },
    { layer: 'team', id: 'flows/gitflow', title: '团队 GitFlow', version: '2.0.0', body: '团队正文' },
  ])
  try {
    clearIndexCache()
    const idx = loadIndex(root)
    assert.equal(idx.entries.filter((e) => e.id === 'flows/gitflow').length, 1)
    assert.equal(idx.entries.find((e) => e.id === 'flows/gitflow').version, '2.0.0')
    assert.match(readEntry({ id: 'flows/gitflow', kbRoot: root }).body, /团队正文/)
    const r = search('gitflow', {}, { kbRoot: root, topK: 5 })
    assert.equal(r.hits.find((h) => h.id === 'flows/gitflow')?.version, '2.0.0')
  } finally {
    clearIndexCache()
    rmSync(root, { recursive: true, force: true })
  }
})

test('运行期新增 kb/team 条目无需重建索引即可检索（索引只含 builtin）', () => {
  const root = makeKb([
    { layer: 'builtin', id: 'commits/message-format', title: 'Commit 规范', version: '1.0.0', tag: 'commit' },
    { layer: 'team', id: 'team/release-train', title: '团队发布列车', version: '1.0.0', tag: 'release' },
  ])
  try {
    // 模拟发布包里的旧索引：只有 builtin 条目。
    const builtin = loadIndex(root).entries.filter((e) => e.layer === 'builtin')
    writeFileSync(path.join(root, 'meta', 'search-index.json'), JSON.stringify({ entries: builtin }))
    clearIndexCache()
    const r = search('发布列车', {}, { kbRoot: root, topK: 5 })
    assert.ok(r.hits.some((h) => h.id === 'team/release-train'), '团队新增条目应被运行期合并')
  } finally {
    clearIndexCache()
    rmSync(root, { recursive: true, force: true })
  }
})

test('includeDeprecated：默认不返回，显式开启返回并带警示（FR-KB-07）', () => {
  const root = makeKb([
    { layer: 'builtin', id: 'old/rule', title: '旧规则', version: '1.0.0', tag: 'old', deprecatedBy: 'new/rule' },
    { layer: 'builtin', id: 'new/rule', title: '新规则', version: '1.0.0', tag: 'new' },
  ])
  try {
    clearIndexCache()
    const normal = search('旧规则', {}, { kbRoot: root, topK: 5 })
    assert.ok(!normal.hits.some((h) => h.id === 'old/rule'))
    const withDeprecated = search('旧规则', {}, { kbRoot: root, topK: 5, includeDeprecated: true })
    assert.ok(withDeprecated.hits.some((h) => h.id === 'old/rule' && h.deprecated === true))
    assert.match(String(withDeprecated.note), /已废弃/)
  } finally {
    clearIndexCache()
    rmSync(root, { recursive: true, force: true })
  }
})

test('检索 commit 命中并带 id@version', () => {
  const r = search('commit 格式')
  assert.ok(r.hits.length > 0)
  const h = r.hits[0]
  assert.ok(h.id && h.version)
  assert.match(`[kb:${h.id}@${h.version}]`, /^\[kb:.+@.+\]$/)
})

test('stage 过滤命中 commit 条目', () => {
  const r = search('commit', { stage: 'commit' })
  assert.ok(r.hits.some((h) => h.id === 'commits/message-format'))
})

test('空查询走兜底（≤topK）', () => {
  const r = search('', {}, { topK: 3 })
  assert.ok(r.hits.length <= 3)
})

test('topK 生效', () => {
  const r = search('分支', {}, { topK: 2 })
  assert.ok(r.hits.length <= 2)
})

test('结果带适用条件与置信度', () => {
  const r = search('commit 格式')
  const h = r.hits[0]
  assert.ok(Array.isArray(h.applicability.flow))
  assert.ok(h.confidence >= 0 && h.confidence <= 1)
  assert.ok(h.applicability.stage.includes('commit'))
})

test('同主题折叠并列出 related', () => {
  const r = search('commit 提交信息', {}, { topK: 5 })
  const ids = r.hits.map((h) => h.id)
  const commitHits = ids.filter((id) => id.startsWith('commits/'))
  assert.ok(commitHits.length <= 1)
  assert.ok(r.hits.some((h) => Array.isArray(h.related) && h.related.length > 0))
})

test('tool 过滤生效', () => {
  const r = search('权限', { ci_platform: 'github-actions' })
  assert.ok(r.hits.every((h) => h.applicability.ci_platform.includes('any') || h.applicability.ci_platform.includes('github-actions')))
})

test('检索结果带 authority 并可过滤官方规范/工程实践', () => {
  const r = search('权限', {}, { topK: 20 })
  assert.ok(r.hits.length > 0)
  assert.ok(r.hits.every((h) => ['official', 'practice', 'mixed'].includes(h.authority)))
  const official = search('权限', { authority: 'official' }, { topK: 20 })
  assert.ok(official.hits.length > 0)
  assert.ok(official.hits.every((h) => h.authority === 'official'))
  const practice = search('gitflow', { authority: 'practice' }, { topK: 20 })
  assert.ok(practice.hits.every((h) => h.authority === 'practice'))
})

test('团队覆盖条目保留团队 authority', () => {
  const root = makeKb([
    { layer: 'builtin', id: 'flows/gitflow', title: '内置 GitFlow', version: '1.0.0', authority: 'practice' },
    { layer: 'team', id: 'flows/gitflow', title: '团队 GitFlow', version: '2.0.0', authority: 'mixed' },
  ])
  try {
    clearIndexCache()
    const r = search('gitflow', {}, { kbRoot: root, topK: 5 })
    assert.equal(r.hits.find((h) => h.id === 'flows/gitflow')?.authority, 'mixed')
  } finally {
    clearIndexCache()
    rmSync(root, { recursive: true, force: true })
  }
})

// 回归（真实端到端实测）：元词「规范」曾把无关条目抬到第一，标题复数形态也拿不到标题分。
test('排序：主题词压过元词「规范」', () => {
  const r = search('commit message 规范', {}, { topK: 3 })
  assert.equal(r.hits[0].id, 'commits/message-format')
})

test('排序：标题复数（Commits）仍算标题命中', () => {
  const r = search('如何写 commit', {}, { topK: 3 })
  assert.equal(r.hits[0].id, 'commits/message-format')
})

test('异形词归一：泄露命中「泄漏」条目', () => {
  const r = search('密钥泄露', {}, { topK: 3 })
  assert.equal(r.hits[0].id, 'security/secret-scanning')
})

test('纯元词查询仍返回结果（过滤有兜底）', () => {
  const r = search('规范', {}, { topK: 3 })
  assert.ok(r.hits.length > 0)
})

test('相关性门槛：噪声查询零命中且不返回无关兜底条目，并给出查询建议', () => {
  for (const q of [
    '完全不存在的中文问题 火星基地 量子咖啡',
    '可观测性 日志 数据保留 必要性',
    '单一真相源 权威 数据源',
    '测试 覆盖率 门禁 构建',
  ]) {
    const r = search(q, {}, { topK: 3 })
    assert.deepEqual(r.hits, [], `不应误命中：${q}`)
    assert.match(String(r.note), /未命中/)
    assert.match(String(r.note), /更具体|放宽|移除/)
  }
})

test('相关性正例集：典型自然语言问题命中预期条目', () => {
  const cases = [
    ['commit 格式', 'commits/message-format'],
    ['PR 模板', 'pr/pr-template'],
    ['PR 标题', 'pr/pr-template'],
    ['密钥泄露', 'security/secret-scanning'],
    ['分支保护 rulesets', 'branch/protected-baseline'],
    ['ESLint 行尾 CRLF', 'hygiene/gitattributes-eol'],
    ['workflow 权限', 'ci/actions-permissions'],
    ['CODEOWNERS 目录属主', 'review/codeowners'],
    ['合并队列', 'review/merge-queue'],
  ]
  for (const [query, expected] of cases) {
    const r = search(query, {}, { topK: 3 })
    assert.ok(r.hits.length > 0, `不应空命中：${query}`)
    assert.equal(r.hits[0].id, expected, `排序不符：${query} → ${r.hits.map((h) => h.id).join(',')}`)
  }
})

test('过滤校验：非法键/值返回错误提示，下划线与大小写归一，any/空等价省略', async () => {
  const { validateFilters } = await import('../../lib/kb-search.js')
  const badValue = validateFilters({ ci_platform: 'github_actions' })
  assert.equal(badValue.ok, true)
  assert.deepEqual(badValue.filters, { ci_platform: 'github-actions' })
  const unknownKey = validateFilters({ floww: 'gitflow' })
  assert.equal(unknownKey.ok, false)
  assert.match(unknownKey.message, /floww/)
  assert.match(unknownKey.fallback, /flow/)
  const badStage = validateFilters({ stage: 'commits' })
  assert.equal(badStage.ok, false)
  assert.match(badStage.fallback, /release/)
  assert.equal(validateFilters({ flow: 'any', tool: '' }).filters.flow, undefined)
  assert.deepEqual(validateFilters({ flow: 'any', tool: '' }).filters, {})
  assert.equal(validateFilters(null).ok, true)
  assert.equal(validateFilters([]).ok, false)
  // 直接调用 search 也执行同样校验，非法过滤不再静默退化为全量任意结果。
  const direct = search('workflow 权限', { stage: 'commits' })
  assert.deepEqual(direct.hits, [])
  assert.match(String(direct.note), /过滤条件无效/)
})

test('flow 过滤生效且命中条目标注 flow', () => {
  const r = search('workflow 权限', { flow: 'github-flow' })
  assert.ok(Array.isArray(r.hits))
  assert.ok(r.hits.every((h) => h.applicability.flow.includes('any') || h.applicability.flow.includes('github-flow')))
})
