import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildRuleChanges,
  idsInFile,
  migrationHints,
  missingRuleIds,
  parseRegistry,
  registryIdsInDiff,
  renderReport,
  ruleIdsInDiff,
  topChangelogSection,
} from '../../scripts/changelog-rules.mjs'

const registryText = `commit:
  - id: CC-001
    severity: error
    summary: subject 不合规
  - id: CC-002
    severity: warn
    summary: subject 超长
branch:
  - id: BR-001
    severity: error
    summary: 分支前缀未知
`

test('parseRegistry：按组解析 id/severity/summary，顺序稳定', () => {
  const map = parseRegistry(registryText)
  assert.deepEqual([...map.keys()], ['CC-001', 'CC-002', 'BR-001'])
  assert.equal(map.get('CC-002').group, 'commit')
  assert.equal(map.get('CC-002').severity, 'warn')
  assert.equal(map.get('BR-001').summary, '分支前缀未知')
})

test('ruleIdsInDiff：只收 +/- 行的规则编号，忽略文件头', () => {
  const diff = [
    '--- a/lib/check/commit.js',
    '+++ b/lib/check/commit.js',
    '-  violations.push(v(\'CC-003\', ...))',
    '+  violations.push(v(\'CC-004\', ...))',
    '+  // 引用 \"CC-001\"',
  ].join('\n')
  const { added, removed } = ruleIdsInDiff(diff)
  assert.deepEqual([...added].sort(), ['CC-001', 'CC-004'])
  assert.deepEqual([...removed], ['CC-003'])
})

test('registryIdsInDiff：识别总表登记增删', () => {
  const diff = ['+  - id: CC-009', '-  - id: CC-008'].join('\n')
  const { added, removed } = registryIdsInDiff(diff)
  assert.deepEqual([...added], ['CC-009'])
  assert.deepEqual([...removed], ['CC-008'])
})

test('buildRuleChanges：同编号实现变更、严重度变化、新增删除合并', () => {
  const oldRegistry = parseRegistry(registryText.replace('severity: warn', 'severity: info'))
  const newRegistry = parseRegistry(registryText)
  const changes = buildRuleChanges({
    idDiff: { added: new Set(['CC-004']), removed: new Set(['CC-003']) },
    registryDiff: registryIdsInDiff('+  - id: CC-004\n-  - id: CC-003'),
    oldRegistry,
    newRegistry,
    touched: ['CC-001'],
  })
  const byId = Object.fromEntries(changes.map((c) => [c.id, c]))
  assert.equal(byId['CC-001'].change, '修改')
  assert.match(byId['CC-001'].reasons.join('、'), /实现变更（同编号）/)
  assert.equal(byId['CC-002'].change, '修改')
  assert.match(byId['CC-002'].reasons.join('、'), /严重度 info→warn/)
  assert.equal(byId['CC-004'].change, '新增')
  assert.equal(byId['CC-003'].change, '删除')
  assert.match(byId['CC-003'].summary, /上一版/)
})

test('idsInFile：收集源码内全部规则编号', () => {
  assert.deepEqual([...idsInFile("v('CC-001')\nv('BR-002')")].sort(), ['BR-002', 'CC-001'])
})

test('renderReport：表格 + 分组迁移提示 + 条目 + 人工确认', () => {
  const markdown = renderReport({
    version: '9.9.9',
    range: 'a..b',
    changes: [
      { id: 'CC-004', change: '新增', severity: 'warn', summary: 'scope 必填', reasons: ['实现变更'] },
      { id: 'BR-001', change: '删除', severity: 'error', summary: '旧规则', reasons: ['总表登记变更'] },
    ],
    entries: [{ id: 'commits/message-format', refs: ['CC-001'] }],
    notes: ['规则参数变更：`rules/pr.yaml`'],
  })
  assert.match(markdown, /### 受影响规则（9\.9\.9）/)
  assert.match(markdown, /\| CC-004 \| warn \| 新增 \|/)
  assert.match(markdown, /新增（1）：CC-004/)
  assert.match(markdown, /删除（1）：BR-001/)
  assert.match(markdown, /`commits\/message-format`（引用 CC-001）/)
  assert.match(markdown, /rules\/pr\.yaml/)
})

test('migrationHints：无变化时给出阈值提示', () => {
  assert.match(migrationHints([])[0], /无规则编号变化/)
})

test('CHANGELOG 顶部段校验：缺编号即报告', () => {
  const md = '# Changelog\n\n## 0.6.0\n\n- CC-001 改了\n\n## 0.5.0\n\n- BR-001\n'
  const section = topChangelogSection(md)
  assert.match(section, /CC-001/)
  assert.ok(!section.includes('BR-001'))
  assert.deepEqual(missingRuleIds(section, [{ id: 'CC-001' }, { id: 'BR-001' }]), ['BR-001'])
})
