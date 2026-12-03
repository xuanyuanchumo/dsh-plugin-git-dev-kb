import { test } from 'node:test'
import assert from 'node:assert/strict'
import { check } from '../../lib/check/index.js'

test('commit：合规首行通过', () => {
  const r = check('commit', 'fix(auth): 修复 token 过期后未刷新')
  assert.equal(r.ok, true)
})

test('commit：缺 type 判 CC-001 error', () => {
  const r = check('commit', '更新了代码。')
  assert.equal(r.ok, false)
  assert.ok(r.violations.some((v) => v.rule_id === 'CC-001'))
})

test('branch：gitflow feature 命名通过', () => {
  const r = check('branch', 'feature/ABC-123-login-refresh')
  assert.equal(r.ok, true)
})

test('branch：受保护分支直推判 BR-004', () => {
  const r = check('branch', 'main')
  assert.ok(r.violations.some((v) => v.rule_id === 'BR-004' && v.severity === 'error'))
})

test('pr：含必填段与 issue 通过', () => {
  const r = check('pr', 'feat(auth): 支持刷新\n## 测试说明\n单测\n## 影响面\nauth\nCloses #123')
  assert.equal(r.ok, true)
})

test('workflow：最小权限+固定SHA+concurrency+timeout 无 error', () => {
  const yaml = [
    'permissions:',
    '  contents: read',
    'concurrency:',
    '  group: ci',
    'jobs:',
    '  build:',
    '    timeout-minutes: 15',
    '    steps:',
    '      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683',
  ].join('\n')
  const r = check('workflow', yaml)
  assert.equal(r.violations.filter((v) => v.severity === 'error').length, 0)
})

test('workflow：明文密钥判 WF-004', () => {
  const yaml = 'permissions:\n  contents: read\njobs:\n  b:\n    timeout-minutes: 5\n    steps:\n      - run: echo token=ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890'
  const r = check('workflow', yaml)
  assert.ok(r.violations.some((v) => v.rule_id === 'WF-004'))
})

test('secret：AWS AKIA 命中 SEC-002', () => {
  const r = check('secret', 'key=AKIAABCDEFGHIJKLMNOP')
  assert.ok(r.violations.some((v) => v.rule_id === 'SEC-002'))
})

test('非法 target 返回结构化错误码', () => {
  const r = check('nope', 'x')
  assert.equal(r.code, 'GITKB_4002')
})
