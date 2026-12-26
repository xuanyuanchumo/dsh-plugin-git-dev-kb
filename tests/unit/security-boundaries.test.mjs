import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { loadRepoConfig, loadUserProfiles, readOriginUrl } from '../../lib/repo-config.js'
import { listWorkflowFiles, readWorkflowBranches } from '../../lib/scan/workflows.js'
import { resolveGitDir, scanRepo } from '../../lib/scan/repo.js'

function tempDir(t, prefix = 'gitkb-sec-') {
  const dir = mkdtempSync(path.join(tmpdir(), prefix))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

/** 创建目录联结点/符号链接；无权限时返回 false（测试跳过）。 */
function linkDir(t, target, link) {
  try {
    symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir')
    return true
  } catch {
    t.skip('当前环境无创建目录链接权限')
    return false
  }
}

test('安全边界：仓库 .dsh 指向仓外目录时拒绝读取配置', (t) => {
  const base = tempDir(t)
  const outside = path.join(base, 'outside')
  mkdirSync(outside)
  writeFileSync(path.join(outside, 'git-dev-kb.yml'), 'flow: gitflow\n', 'utf8')
  const repo = path.join(base, 'repo')
  mkdirSync(repo)
  if (!linkDir(t, outside, path.join(repo, '.dsh'))) return
  const { config, error } = loadRepoConfig(repo)
  assert.ok(error, '越界配置必须被拒绝并报错')
  assert.match(error.message, /超出允许目录|符号链接/)
  assert.deepEqual(config, {})
})

test('安全边界：仓库配置文件本身为符号链接时拒绝读取', (t) => {
  const base = tempDir(t)
  const outside = path.join(base, 'outside.yml')
  writeFileSync(outside, 'flow: gitflow\n', 'utf8')
  const repo = path.join(base, 'repo')
  mkdirSync(path.join(repo, '.dsh'), { recursive: true })
  try {
    symlinkSync(outside, path.join(repo, '.dsh', 'git-dev-kb.yml'), 'file')
  } catch {
    t.skip('当前环境无创建文件符号链接权限')
    return
  }
  const { config, error } = loadRepoConfig(repo)
  assert.ok(error)
  assert.match(error.message, /符号链接/)
  assert.deepEqual(config, {})
})

test('安全边界：用户 Profile 路径越出 home 时拒绝读取', (t) => {
  const base = tempDir(t)
  const outside = path.join(base, 'outside')
  mkdirSync(outside)
  writeFileSync(path.join(outside, 'git-dev-kb.yml'), 'flow: gitflow\nprofiles: []\n', 'utf8')
  const home = path.join(base, 'home')
  mkdirSync(home)
  if (!linkDir(t, outside, path.join(home, '.dsh'))) return
  const res = loadUserProfiles({ home })
  assert.ok(res.error)
  assert.deepEqual(res.profiles, [])
  assert.deepEqual(res.config ?? res.defaults, {})
})

test('安全边界：.github/workflows 为符号链接或包含越界链接时跳过，不读取仓外 YAML', (t) => {
  const base = tempDir(t)
  const outside = path.join(base, 'outside-wf')
  mkdirSync(outside)
  writeFileSync(path.join(outside, 'ci.yml'), 'on:\n  push:\n    branches: [pwned-from-outside]\n', 'utf8')
  const repo = path.join(base, 'repo')
  mkdirSync(path.join(repo, '.github'), { recursive: true })
  if (!linkDir(t, outside, path.join(repo, '.github', 'workflows'))) return
  assert.deepEqual(listWorkflowFiles(repo), [])
  assert.deepEqual(readWorkflowBranches(repo, ['ci.yml']), [])
})

test('安全边界：.git 为符号链接时不当作 Git 仓库（拒绝仓外元数据）', (t) => {
  const base = tempDir(t)
  const outside = path.join(base, 'outside-git')
  mkdirSync(path.join(outside, 'refs', 'heads'), { recursive: true })
  writeFileSync(path.join(outside, 'HEAD'), 'ref: refs/heads/main\n', 'utf8')
  writeFileSync(path.join(outside, 'config'), '[remote "origin"]\n\turl = https://example.com/leak.git\n', 'utf8')
  const repo = path.join(base, 'repo')
  mkdirSync(repo)
  if (!linkDir(t, outside, path.join(repo, '.git'))) return
  assert.equal(resolveGitDir(repo), null)
  assert.equal(readOriginUrl(repo), '')
})

test('链路闭合：扫描时越界 workflow 不产生分支信号', async (t) => {
  const base = tempDir(t)
  const outside = path.join(base, 'wf-out')
  mkdirSync(outside)
  writeFileSync(path.join(outside, 'ci.yml'), 'on:\n  push:\n    branches: [develop, release/9]\n', 'utf8')
  const repo = path.join(base, 'repo')
  mkdirSync(path.join(repo, '.git', 'refs', 'heads'), { recursive: true })
  mkdirSync(path.join(repo, '.github'), { recursive: true })
  writeFileSync(path.join(repo, '.git', 'HEAD'), 'ref: refs/heads/main\n', 'utf8')
  writeFileSync(path.join(repo, '.git', 'refs', 'heads', 'main'), '0'.repeat(40) + '\n', 'utf8')
  if (!linkDir(t, outside, path.join(repo, '.github', 'workflows'))) return
  const res = await scanRepo({ cwd: repo, subprocess: undefined, logger: { warn: () => {} } })
  assert.equal(res.workflowBranches.length, 0)
  assert.equal(res.flow, 'trunk')
})

test('用户 Profile：未知顶层键产生告警但仍加载可用配置', (t) => {
  const home = tempDir(t)
  mkdirSync(path.join(home, '.dsh'))
  writeFileSync(path.join(home, '.dsh', 'git-dev-kb.yml'), 'flow: trunk\nunknownTop: 1\n', 'utf8')
  const res = loadUserProfiles({ home })
  assert.equal(res.error, null)
  assert.equal(res.defaults.flow, 'trunk')
  assert.ok(res.warnings.some((w) => w.includes('unknownTop')))
  assert.ok(readFileSync(path.join(home, '.dsh', 'git-dev-kb.yml'), 'utf8').includes('trunk'))
})
