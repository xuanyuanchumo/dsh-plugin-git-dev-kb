import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { scopeOf, groupByScope, inferTypeFromFiles, analyzeChangeSet, draftPrBody, fillPlaceholders, DRAFT_LIMITS } from '../../lib/draft.js'
import { parseNameStatus, parsePorcelain, readChanges } from '../../lib/scan/changes.js'
import { checkCommit } from '../../lib/check/commit.js'
import { checkPr } from '../../lib/check/pr.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const PR_TEMPLATE = readFileSync(path.join(ROOT, 'templates', 'pull_request.md'), 'utf8')
const f = (status, p) => ({ status, path: p })

test('scopeOf 取首段目录，根文件归 (root)', () => {
  assert.equal(scopeOf('lib/scan/repo.js'), 'lib')
  assert.equal(scopeOf('lib\\scan\\repo.js'), 'lib')
  assert.equal(scopeOf('CHANGELOG.md'), '(root)')
})

test('groupByScope 组内排序、组间按数量降序', () => {
  const groups = groupByScope([f('M', 'docs/b.md'), f('M', 'docs/a.md'), f('M', 'lib/x.js')])
  assert.deepEqual(groups.map((g) => g.scope), ['docs', 'lib'])
  assert.deepEqual(groups[0].paths, ['docs/a.md', 'docs/b.md'])
  assert.deepEqual(groups[0].commands, ['git add -- docs/'])
})

test('inferTypeFromFiles：纯 docs → docs，纯 workflow → ci', () => {
  assert.equal(inferTypeFromFiles([f('M', 'docs/a.md')]), 'docs')
  assert.equal(inferTypeFromFiles([f('M', '.github/workflows/ci.yml')]), 'ci')
  assert.equal(inferTypeFromFiles([f('A', 'lib/a.js')]), 'feat')
  assert.equal(inferTypeFromFiles([f('M', 'lib/a.js')]), 'fix')
})

test('analyzeChangeSet 小改动：type/scope 取提交，message 过 CC 校验且无超长行', () => {
  const files = [f('A', 'lib/a.js'), f('M', 'lib/b.js')]
  const commits = [
    { subject: 'feat(lib): 新增 a', type: 'feat', scope: 'lib' },
    { subject: 'feat(lib): 调整 b', type: 'feat', scope: 'lib' },
  ]
  const a = analyzeChangeSet({ files, commits })
  assert.equal(a.tooMixed, false)
  assert.equal(a.suggested.type, 'feat')
  assert.equal(a.suggested.scope, 'lib')
  assert.match(a.suggested.subject, /^feat\(lib\): /)
  assert.equal(checkCommit(a.suggested.message).ok, true)
  assert.ok(a.suggested.message.includes('待补充'), '推不出的动机必须显式占位')
  assert.equal(a.suggested.message.split('\n').filter((l) => l.length > 100).length, 0)
})

test('analyzeChangeSet 过杂：给出原因与可直接执行的拆分命令', () => {
  const files = []
  for (let i = 0; i < 10; i += 1) files.push(f('M', `lib/f${i}.js`))
  for (let i = 0; i < 10; i += 1) files.push(f('M', `.github/workflows/w${i}.yml`))
  files.push(f('M', 'CHANGELOG.md'), f('A', 'package.json'))
  const a = analyzeChangeSet({ files })
  assert.equal(a.tooMixed, true)
  assert.ok(a.reasons.some((r) => r.includes('变更文件')), a.reasons.join('|'))
  assert.match(a.suggested.subject, /^chore: 待拆分/)
  assert.match(a.suggested.message, /待拆分/)
  for (const g of a.groups) {
    assert.ok(g.commands.length > 0)
    for (const cmd of g.commands) assert.match(cmd, /^git add -- \S/)
  }
  assert.ok(a.groups.some((g) => g.scope === '(root)'))
  assert.equal(checkCommit(a.suggested.message).ok, true)
  assert.equal(a.suggested.message.split('\n').filter((l) => l.length > 100).length, 0)
})

test('analyzeChangeSet 阈值可覆盖，空变更不炸', () => {
  const a = analyzeChangeSet({ files: [], commits: [], limits: { maxFiles: 1 } })
  assert.equal(a.files, 0)
  assert.equal(a.tooMixed, false)
  assert.equal(a.counts.A, 0)
  assert.ok(DRAFT_LIMITS.maxFiles > 0)
})

test('draftPrBody 填满四段并显式标注占位，过 PR 校验', () => {
  const files = [f('A', 'lib/a.js'), f('M', 'docs/a.md')]
  const draft = draftPrBody({ branch: 'feature/x', base: 'origin/main', files, commits: [], template: PR_TEMPLATE })
  for (const section of ['## 变更摘要', '## 测试说明', '## 影响面', '## 风险与回滚']) {
    assert.ok(draft.text.includes(section), `缺段落 ${section}`)
  }
  assert.ok(draft.text.includes('待补充'))
  assert.ok(draft.text.includes('feature/x'))
  assert.equal(checkPr(draft.text).ok, true)
  assert.equal(draft.tooMixed, false)
})

test('draftPrBody：issue 填入 Closes，旧模板缺段时自动补', () => {
  const legacy = 'type(scope): 标题\n\n## 变更摘要\n\n## 测试说明\n\n## 影响面\n\nCloses #<issue>\n'
  const draft = draftPrBody({ branch: 'b', base: 'main', files: [f('M', 'lib/a.js')], commits: [], template: legacy, issue: 42 })
  assert.ok(draft.text.includes('Closes #42'))
  assert.ok(draft.text.includes('## 风险与回滚'))
  assert.equal(checkPr(draft.text).ok, true)
})

test('fillPlaceholders 替换已知变量并报告缺失', () => {
  const r = fillPlaceholders('node {{NODE_MAJOR}} on {{DEFAULT_BRANCH}} / {{UNKNOWN}}', { NODE_MAJOR: '22', DEFAULT_BRANCH: 'main' })
  assert.equal(r.text.includes('{{UNKNOWN}}'), true)
  assert.deepEqual(r.missing, ['UNKNOWN'])
  assert.ok(r.text.includes('node 22 on main'))
})

test('parseNameStatus 处理重命名只留新路径', () => {
  const rows = parseNameStatus('M\tlib/a.js\nR100\tlib/old.js\tlib/new.js\nA\tdocs/x.md\n')
  assert.deepEqual(rows, [
    { status: 'M', path: 'lib/a.js' },
    { status: 'R', path: 'lib/new.js' },
    { status: 'A', path: 'docs/x.md' },
  ])
})

test('parsePorcelain 处理未跟踪、修改与重命名', () => {
  const rows = parsePorcelain('?? new.md\n M lib/a.js\nR  lib/old.js -> lib/new.js\n')
  assert.deepEqual(rows.map((r) => r.path), ['new.md', 'lib/a.js', 'lib/new.js'])
  assert.equal(rows[0].status, 'A')
})

test('readChanges 在真实仓库上返回结构化变更集', async () => {
  const r = await readChanges(ROOT)
  assert.equal(r.ok, true)
  assert.ok(Array.isArray(r.files))
  assert.ok(['range', 'worktree', 'none'].includes(r.source))
  assert.ok(r.branch === null || typeof r.branch === 'string')
  for (const item of r.files.slice(0, 5)) {
    assert.equal(typeof item.path, 'string')
    assert.equal(typeof item.status, 'string')
  }
})
