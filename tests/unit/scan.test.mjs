import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { inferFlow, scanRepo, collectBranches, readHead, resolveGitDir, applyFlowOverride, planSampling, describeSampling, defaultBranchOf, BIG_REPO_COMMIT_THRESHOLD, BIG_REPO_COMMIT_SAMPLE } from '../../lib/scan/repo.js'

/** 造一个只有 .git 元数据的假仓库（不需要真实 git 二进制）。 */
function makeRepo(shape) {
  const root = mkdtempSync(path.join(tmpdir(), 'gitkb-scan-'))
  const git = path.join(root, '.git')
  mkdirSync(path.join(git, 'refs', 'heads'), { recursive: true })
  writeFileSync(path.join(git, 'HEAD'), shape.head ?? 'ref: refs/heads/main\n')
  for (const b of shape.loose ?? []) {
    const full = path.join(git, 'refs', 'heads', ...b.split('/'))
    mkdirSync(path.dirname(full), { recursive: true })
    writeFileSync(full, '0'.repeat(40) + '\n')
  }
  if (shape.packed) writeFileSync(path.join(git, 'packed-refs'), shape.packed)
  if (shape.config) writeFileSync(path.join(git, 'config'), shape.config)
  return { root, git }
}

test('GitFlow：develop + release + hotfix 命中', () => {
  const r = inferFlow({ branches: ['main', 'develop', 'release/1.4', 'hotfix/ABC-1-x'] })
  assert.equal(r.flow, 'gitflow')
  assert.equal(r.targetBranch, 'develop')
  assert.ok(r.confidence >= 0.9)
})

test('trunk：只有 main', () => {
  const r = inferFlow({ branches: ['main'], defaultBranch: 'main' })
  assert.equal(r.flow, 'trunk')
  assert.equal(r.targetBranch, 'main')
})

test('GitHub Flow：feature + main 且无 develop', () => {
  const r = inferFlow({ branches: ['main', 'feature/ABC-1-x'], defaultBranch: 'main' })
  assert.equal(r.flow, 'github-flow')
})

test('证据不足 → unknown 且要求确认', () => {
  const r = inferFlow({ branches: ['random-branch'] })
  assert.equal(r.flow, 'unknown')
  assert.equal(r.fallback, true)
  assert.equal(r.confidence, 0)
})

test('collectBranches：递归采集命名空间分支（feature/、release/）', () => {
  const { git, root } = makeRepo({ loose: ['main', 'develop', 'feature/login', 'release/1.0'] })
  try {
    const { branches, total } = collectBranches(git)
    assert.deepEqual(branches, ['develop', 'feature/login', 'main', 'release/1.0'])
    assert.equal(total, 4)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('collectBranches：合并 packed-refs（gc/克隆后分支只在打包文件里）', () => {
  const { git, root } = makeRepo({
    loose: ['main'],
    packed:
      '# pack-refs with: peeled fully-peeled sorted\n' +
      '1'.repeat(40) + ' refs/heads/feature/pay\n' +
      '2'.repeat(40) + ' refs/heads/release/2.0\n' +
      '^' + '3'.repeat(40) + '\n' +
      '4'.repeat(40) + ' refs/tags/v1.0\n',
  })
  try {
    assert.deepEqual(collectBranches(git).branches, ['feature/pay', 'main', 'release/2.0'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('readHead：解析符号引用与 detached', () => {
  const a = makeRepo({ head: 'ref: refs/heads/develop\n' })
  const b = makeRepo({ head: 'f'.repeat(40) + '\n' })
  try {
    assert.deepEqual(readHead(a.git), { branch: 'develop', detached: false })
    assert.equal(readHead(b.git).detached, true)
    assert.equal(readHead(b.git).branch, null)
  } finally {
    rmSync(a.root, { recursive: true, force: true })
    rmSync(b.root, { recursive: true, force: true })
  }
})

test('scanRepo：main + feature/* 判为 github-flow（曾因漏读目录误判 trunk）', async () => {
  const { root } = makeRepo({ loose: ['main', 'feature/login', 'feature/pay'] })
  try {
    const r = await scanRepo({ cwd: root })
    assert.equal(r.ok, true)
    assert.equal(r.currentBranch, 'main')
    assert.equal(r.branches.length, 3)
    assert.equal(r.flow, 'github-flow')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('scanRepo：currentBranch 取 HEAD 而非目录首项', async () => {
  const { root } = makeRepo({ head: 'ref: refs/heads/release/1.0\n', loose: ['main', 'release/1.0'] })
  try {
    const r = await scanRepo({ cwd: root })
    assert.equal(r.currentBranch, 'release/1.0')
    assert.equal(r.defaultBranch, 'main')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('scanRepo：.git 为文件（worktree）时按 gitdir 解析', async () => {
  const real = makeRepo({ loose: ['main', 'develop'] })
  const wt = mkdtempSync(path.join(tmpdir(), 'gitkb-wt-'))
  try {
    writeFileSync(path.join(wt, '.git'), `gitdir: ${real.git}\n`)
    assert.equal(resolveGitDir(wt), real.git)
    const r = await scanRepo({ cwd: wt })
    assert.equal(r.currentBranch, 'main')
    assert.equal(r.flow, 'gitflow')
  } finally {
    rmSync(wt, { recursive: true, force: true })
    rmSync(real.root, { recursive: true, force: true })
  }
})

test('scanRepo：无 .git 返回 GITKB_1001 且 fallback', async () => {
  const empty = mkdtempSync(path.join(tmpdir(), 'gitkb-empty-'))
  try {
    const r = await scanRepo({ cwd: empty })
    assert.equal(r.ok, false)
    assert.equal(r.code, 'GITKB_1001')
    assert.equal(r.fallback, true)
  } finally {
    rmSync(empty, { recursive: true, force: true })
  }
})

test('FR-EDGE-02：超过 50000 条提交时采样上调到 200 条并标记', () => {
  const big = planSampling({ commitCount: BIG_REPO_COMMIT_THRESHOLD + 1, branchTotal: 3 })
  assert.equal(big.commitLimit, BIG_REPO_COMMIT_SAMPLE)
  assert.equal(big.bigCommits, true)
  assert.equal(big.sampled, true)
  assert.match(describeSampling(big), /仓库规模较大.*已启用采样模式.*近 200 条提交/)
})

test('FR-EDGE-02：阈值内/未知提交数保持 50 条且不声称采样', () => {
  for (const commitCount of [0, 120, BIG_REPO_COMMIT_THRESHOLD, null]) {
    const plan = planSampling({ commitCount })
    assert.equal(plan.commitLimit, 50)
    assert.equal(plan.sampled, false)
    assert.equal(describeSampling(plan), null)
  }
})

test('FR-EDGE-02：分支采样同样并入采样说明', () => {
  const plan = planSampling({ commitCount: 100, branchSampled: true, branchTotal: 1200 })
  assert.equal(plan.commitLimit, 50)
  assert.equal(plan.sampled, true)
  const note = describeSampling(plan)
  assert.match(note, /1200 个分支/)
  assert.match(note, /活跃分支/)
})

test('flow 配置覆盖：声明优先于推断，targetBranch 按模型取', () => {
  const inferred = { ok: true, flow: 'trunk', targetBranch: 'main', confidence: 0.6, fallback: false, mixed: false, note: null, branches: ['main'] }
  const gitflow = applyFlowOverride(inferred, 'gitflow')
  assert.equal(gitflow.flow, 'gitflow')
  assert.equal(gitflow.targetBranch, 'develop')
  assert.equal(gitflow.configuredFlow, true)
  assert.match(gitflow.note, /固定为 gitflow/)
  assert.equal(applyFlowOverride(inferred, 'trunk'), inferred)
  assert.equal(applyFlowOverride(inferred, 'unknown'), inferred)
  assert.equal(applyFlowOverride({ ok: false }, 'gitflow').ok, false)
})

test('FR-CTX-02：workflow 触发 develop/release 作为 GitFlow 弱信号可见', () => {
  const r = inferFlow({ branches: ['main'], defaultBranch: 'main', workflowBranches: ['main', 'develop'] })
  assert.equal(r.signals.workflow, 0.2)
  assert.ok(r.signals.gitflow >= 0.2)
})

test('scanRepo：读取 workflow on.push 分支并进入信号', async () => {
  const { root } = makeRepo({ loose: ['main'] })
  try {
    mkdirSync(path.join(root, '.github', 'workflows'), { recursive: true })
    writeFileSync(path.join(root, '.github', 'workflows', 'ci.yml'), 'on:\n  push:\n    branches: [main, develop]\npermissions:\n  contents: read\n')
    const r = await scanRepo({ cwd: root })
    assert.deepEqual(r.workflowBranches.sort(), ['develop', 'main'])
    assert.equal(r.signals.workflow, 0.2)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('defaultBranchOf：优先 main/master/trunk，其次 origin/HEAD 符号引用', () => {
  const a = makeRepo({ loose: ['main', 'develop'] })
  const b = makeRepo({ head: 'ref: refs/heads/feature/x\n', loose: ['feature/x'] })
  const c = makeRepo({ head: 'ref: refs/heads/feature/x\n', loose: ['feature/x'] })
  try {
    assert.equal(defaultBranchOf(a.root), 'main')
    mkdirSync(path.join(b.git, 'refs', 'remotes', 'origin'), { recursive: true })
    writeFileSync(path.join(b.git, 'refs', 'remotes', 'origin', 'HEAD'), 'ref: refs/remotes/origin/trunk\n')
    assert.equal(defaultBranchOf(b.root), 'trunk')
    // 只有当前 feature 分支、没有 origin/HEAD 时：扫描可回退当前分支，生成器必须回退 main。
    assert.equal(defaultBranchOf(c.root), 'feature/x')
    assert.equal(defaultBranchOf(c.root, { fallbackCurrent: false }), null)
  } finally {
    rmSync(a.root, { recursive: true, force: true })
    rmSync(b.root, { recursive: true, force: true })
    rmSync(c.root, { recursive: true, force: true })
  }
})
