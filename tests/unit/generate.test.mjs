import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { generateBranchName, resolveBranchConflict, slugify, branchTypesForFlow } from '../../lib/generate.js'
import { generateArtifact } from '../../lib/generate-artifacts.js'

test('slugify：大小写/空格/符号折叠为小写连字符', () => {
  assert.equal(slugify('  Login Refresh!! '), 'login-refresh')
  assert.equal(slugify('用户 登录'), '') // 非 ASCII 不猜音译，交由调用方补 slug
  assert.equal(slugify('a--b__c'), 'a-b-c')
})

test('生成 feature：类型+issue+slug，且自身通过校验', () => {
  const res = generateBranchName({ type: 'feature', issue: 'abc-123', slug: 'Login Refresh', flow: 'gitflow' })
  assert.equal(res.ok, true)
  assert.equal(res.name, 'feature/ABC-123-login-refresh')
})

test('生成 release：只认版本号', () => {
  assert.equal(generateBranchName({ type: 'release', version: '1.4.0' }).name, 'release/1.4.0')
  assert.equal(generateBranchName({ type: 'release', version: 'v1.4' }).name, 'release/1.4')
  assert.equal(generateBranchName({ type: 'release', version: 'next' }).ok, false)
})

test('flow 约束：trunk 只允许 feature，github-flow 无 hotfix', () => {
  assert.equal(generateBranchName({ type: 'bugfix', issue: 'ABC-1', slug: 'fix-login', flow: 'trunk' }).ok, false)
  assert.equal(generateBranchName({ type: 'hotfix', issue: 'ABC-1', slug: 'fix-login', flow: 'github-flow' }).ok, false)
  assert.deepEqual(branchTypesForFlow('trunk'), ['feature'])
})

test('非法输入：issue 形态、slug 过短、超长', () => {
  assert.equal(generateBranchName({ type: 'feature', issue: '123', slug: 'login' }).ok, false)
  assert.equal(generateBranchName({ type: 'feature', issue: 'ABC-1', slug: 'a' }).ok, false)
  const long = generateBranchName({ type: 'feature', issue: 'ABC-1', slug: 'x'.repeat(80) })
  assert.equal(long.ok, true)
  assert.ok(long.name.length <= 80)
})

test('自定义 patterns 与生成结果冲突时明确报错', () => {
  const res = generateBranchName({
    type: 'feature',
    issue: 'ABC-1',
    slug: 'login',
    flow: 'gitflow',
    patterns: { feature: '^feat/\\d+$' },
  })
  assert.equal(res.ok, false)
  assert.match(res.error, /自定义 patterns/)
})

test('冲突消解：同名顺延到 -2，origin/ 前缀视为同名', () => {
  assert.deepEqual(resolveBranchConflict('feature/ABC-1-login', []), { name: 'feature/ABC-1-login', conflict: false, tries: 0 })
  assert.equal(resolveBranchConflict('feature/ABC-1-login', ['feature/ABC-1-login']).name, 'feature/ABC-1-login-2')
  assert.equal(resolveBranchConflict('feature/ABC-1-login', ['origin/feature/ABC-1-login']).name, 'feature/ABC-1-login-2')
  const full = ['feature/ABC-1-login', ...Array.from({ length: 8 }, (_, i) => `feature/ABC-1-login-${i + 2}`)]
  assert.deepEqual(resolveBranchConflict('feature/ABC-1-login', full), { name: 'feature/ABC-1-login', conflict: true, tries: 9 })
})

test('workflow 生成：DEFAULT_BRANCH 跟随仓库默认分支，不再硬编码 main', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'gitkb-gen-'))
  try {
    const git = path.join(root, '.git')
    mkdirSync(path.join(git, 'refs', 'heads'), { recursive: true })
    writeFileSync(path.join(git, 'HEAD'), 'ref: refs/heads/trunk\n')
    writeFileSync(path.join(git, 'refs', 'heads', 'trunk'), '0'.repeat(40) + '\n')
    const r = await generateArtifact({ kind: 'workflow', variant: 'ci', cwd: root })
    assert.equal(r.ok, true)
    assert.match(r.text, /branches: \[trunk, develop\]/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
