import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkPr } from '../../lib/check/pr.js'
import { checkBranch } from '../../lib/check/branch.js'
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

test('commit：! 无 BREAKING CHANGE 脚注判 CC-006 warn', () => {
  const r = check('commit', 'feat(api)!: 移除分页参数')
  const hit = r.violations.find((v) => v.rule_id === 'CC-006')
  assert.equal(hit?.severity, 'warn')
})

test('commit：BREAKING CHANGE 写进 subject 判 CC-006 error', () => {
  const r = check('commit', 'feat(api): BREAKING CHANGE 移除分页参数')
  assert.ok(r.violations.some((v) => v.rule_id === 'CC-006' && v.severity === 'error'))
})

test('commit：! + 脚注通过', () => {
  const r = check('commit', 'feat(api)!: 移除分页参数\n\nBREAKING CHANGE: 改用 cursor 分页')
  assert.equal(r.ok, true)
})

test('workflow：pull_request_target 判 WF-006 warn', () => {
  const yaml = 'on: pull_request_target\npermissions:\n  contents: read\nconcurrency:\n  group: ci\njobs:\n  b:\n    timeout-minutes: 5\n    steps:\n      - run: echo ok'
  const r = check('workflow', yaml)
  assert.ok(r.violations.some((v) => v.rule_id === 'WF-006' && v.severity === 'warn'))
})

test('gitattributes：缺 eol=lf 判 EOL-001', () => {
  const r = check('gitattributes', '*.png binary')
  assert.ok(r.violations.some((v) => v.rule_id === 'EOL-001' && v.severity === 'error'))
})

test('gitattributes：标准策略通过', () => {
  const r = check('gitattributes', '* text=auto eol=lf\n*.bat text eol=crlf\n*.png binary')
  assert.equal(r.ok, true)
})

test('codeowners：* 兜底写在末尾判 CO-002 error', () => {
  const r = check('codeowners', '/src/ @org/core\n* @org/core')
  assert.ok(r.violations.some((v) => v.rule_id === 'CO-002' && v.severity === 'error'))
})

test('codeowners：整行注释被忽略', () => {
  const r = check('codeowners', '# 说明文字\n* @org/core\n')
  assert.equal(r.ok, true)
})

test('codeowners：规范写法通过', () => {
  const r = check('codeowners', '* @org/core\n/.github/ @org/devops')
  assert.equal(r.ok, true)
})

test('gitattributes：空文件判 EOL-000（入口不得提前以“内容为空”拒绝）', () => {
  const r = check('gitattributes', '')
  assert.equal(r.target, 'gitattributes')
  assert.equal(r.ok, false)
  assert.ok(r.violations.some((v) => v.rule_id === 'EOL-000' && v.severity === 'error'))
})

test('codeowners：空文件判 CO-000', () => {
  const r = check('codeowners', '   \n\n')
  assert.equal(r.target, 'codeowners')
  assert.equal(r.ok, false)
  assert.ok(r.violations.some((v) => v.rule_id === 'CO-000' && v.severity === 'error'))
})

test('commit：空内容仍按输入错误拒绝（不放宽）', () => {
  const r = check('commit', '  ')
  assert.equal(r.code, 'GITKB_4002')
})

test('PR-004：filesWarn 可由规则/配置覆盖（不再写死 30）', () => {
  const content = `# feat(a): x

## 测试说明

## 影响面

Closes #1`
  const base = { files: 12 }
  assert.ok(!checkPr(content, base).violations.some((v) => v.rule_id === 'PR-004'))
  const tight = checkPr(content, { ...base, filesWarn: 10 })
  assert.ok(tight.violations.some((v) => v.rule_id === 'PR-004' && /10/.test(v.message)))
})

test('branch.flow：trunk 只接受 feature，github-flow 接受 release/bugfix', () => {
  assert.equal(checkBranch('bugfix/ABC-1-auth', { flow: 'trunk' }).ok, false)
  assert.equal(checkBranch('feature/ABC-1-auth', { flow: 'trunk' }).ok, true)
  assert.equal(checkBranch('release/1.2.0', { flow: 'github-flow' }).ok, true)
  assert.equal(checkBranch('bugfix/ABC-1-auth', { flow: 'github-flow' }).ok, true)
  assert.equal(checkBranch('hotfix/ABC-1-auth', { flow: 'github-flow' }).ok, false)
})
