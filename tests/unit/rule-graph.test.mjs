import { test } from 'node:test'
import path from 'node:path'
import assert from 'node:assert/strict'
import { parseRegistry, scanImplementations, buildGraph, renderRuleGraphMd, scanTemplates } from '../../scripts/kb-rule-graph.mjs'

const REGISTRY = `
commit:
  - id: CC-001
    severity: error
    summary: subject 格式
  - id: CC-002
    severity: error
    summary: subject 超长
branch:
  - id: BR-001
    severity: error
    summary: 分支前缀
`

function graphWith(overrides = {}) {
  return buildGraph({
    registry: parseRegistry(REGISTRY),
    implIds: ['CC-001', 'CC-002', 'BR-001'],
    docRefs: new Map([['commits/message-format', new Set(['lib/check/commit.js'])]]),
    entries: [
      { id: 'commits/message-format', refs: ['CC-001', 'CC-002'], relPath: 'builtin/commits/message-format.md' },
      { id: 'branch/naming', refs: ['BR-001'], relPath: 'builtin/branch/naming.md' },
    ],
    templates: [{ kind: 'commit', file: 'commit.txt', exists: true }],
    allowlist: {},
    ...overrides,
  })
}

test('规则图：总表解析出分组与严重度', () => {
  const rows = parseRegistry(REGISTRY)
  assert.equal(rows.length, 3)
  assert.deepEqual(rows[0], { group: 'commit', id: 'CC-001', severity: 'error', summary: 'subject 格式' })
  assert.equal(rows[2].group, 'branch')
})

test('规则图：从源码提取规则编号与条目回链', () => {
  const { ids, docRefs } = scanImplementations([
    { file: 'a.js', text: "v('CC-001', 'error', 'x', 'commits/message-format', 'h')" },
    { file: 'b.js', text: "v('BR-001', 'error', 'y', 'branch/naming', 'h')" },
  ])
  assert.deepEqual([...ids].sort(), ['BR-001', 'CC-001'])
  assert.deepEqual([...docRefs.keys()].sort(), ['branch/naming', 'commits/message-format'])
})

test('规则图：四边齐全时无问题，分组计数正确', () => {
  const g = graphWith()
  assert.deepEqual(g.issues, [])
  assert.equal(g.ruleCount, 3)
  assert.equal(g.byGroup.commit.documented, 2)
  assert.deepEqual(g.undocumented, [])
})

test('规则图：检查器输出未登记编号、登记未实现、回链缺失都会报错', () => {
  const g = graphWith({
    implIds: ['CC-001', 'CC-002', 'ZZ-999'],
    docRefs: new Map([['nope/missing', new Set(['lib/check/commit.js'])]]),
    entries: [],
  })
  const codes = g.issues.map((i) => i.code)
  assert.ok(codes.includes('RG-001'), '未登记编号')
  assert.ok(codes.includes('RG-002'), '已登记未实现')
  assert.ok(codes.includes('RG-003'), '回链不存在')
  assert.ok(codes.includes('RG-004'), '无条目引用')
})

test('规则图：允许清单只接受「已登记且确实无条目」的规则', () => {
  const documented = graphWith({ allowlist: { 'CC-001': 'x' } })
  assert.ok(documented.issues.some((i) => i.code === 'RG-008'))
  const stale = graphWith({ allowlist: { 'QQ-001': 'x' } })
  assert.ok(stale.issues.some((i) => i.code === 'RG-005'))
  const ok = graphWith({ docRefs: new Map(), entries: [{ id: 'branch/naming', refs: ['BR-001'], relPath: 'builtin/branch/naming.md' }], allowlist: { 'CC-001': '守卫', 'CC-002': '守卫' } })
  assert.deepEqual(ok.undocumented, [])
  assert.deepEqual(ok.allowlisted.map((a) => a.id), ['CC-001', 'CC-002'])
  assert.deepEqual(ok.issues, [])
})

test('规则图：条目引用不存在的规则、模板文件缺失都会报错', () => {
  const g = graphWith({
    entries: [{ id: 'branch/naming', refs: ['BR-001', 'XX-000'], relPath: 'builtin/branch/naming.md' }],
    templates: [{ kind: 'ci', file: 'workflows/ci.yml', exists: false }],
  })
  assert.ok(g.issues.some((i) => i.code === 'RG-006'))
  assert.ok(g.issues.some((i) => i.code === 'RG-007'))
})

test('规则图：模板映射解析带引号键并按 kind 排序', () => {
  const text = `const TEMPLATE_FILES = {\n  commit: 'commit.txt',\n  'dependency-update': 'dependency-update.md',\n}`
  const list = scanTemplates(text, path.join(process.cwd(), 'templates'))
  assert.deepEqual(list.map((t) => t.kind), ['commit', 'dependency-update'])
  assert.deepEqual(list.map((t) => t.exists), [true, true])
})

test('规则图：Markdown 报告含分组表、允许清单与结论', () => {
  const md = renderRuleGraphMd(graphWith())
  assert.match(md, /规则-设施一致性报告/)
  assert.match(md, /分组一致性/)
  assert.match(md, /模板设施/)
  assert.match(md, /✅ 规则总表、检查器、知识条目、模板设施四者一致/)
})
