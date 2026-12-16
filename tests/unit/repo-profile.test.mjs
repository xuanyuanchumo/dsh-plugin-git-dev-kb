import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  deepMerge,
  describeConfigLayers,
  loadEffectiveConfig,
  loadRepoConfig,
  loadUserProfiles,
  matchProfiles,
  readOriginUrl,
} from '../../lib/repo-config.js'

function sandbox(fn) {
  const home = mkdtempSync(path.join(tmpdir(), 'gitkb-home-'))
  const repo = mkdtempSync(path.join(tmpdir(), 'gitkb-repo-'))
  try {
    mkdirSync(path.join(home, '.dsh'), { recursive: true })
    mkdirSync(path.join(repo, '.dsh'), { recursive: true })
    return fn(home, repo)
  } finally {
    rmSync(home, { recursive: true, force: true })
    rmSync(repo, { recursive: true, force: true })
  }
}

const userYaml = `default:
  commit:
    subjectMax: 72
profiles:
  - name: team-a
    match:
      remote: github.com/team-a
    config:
      flow: github-flow
      gate:
        enabled: true
  - name: work
    match:
      path: ${path.join(tmpdir(), 'placeholder')}
    config:
      pr:
        filesWarn: 60
`

test('deepMerge：对象深合并、数组整体替换', () => {
  const out = deepMerge(
    { commit: { types: ['feat'], subjectMax: 72 }, gate: { enabled: false } },
    { commit: { types: ['feat', 'fix'] }, gate: { minSeverity: 'warn' } },
  )
  assert.deepEqual(out.commit.types, ['feat', 'fix'])
  assert.equal(out.commit.subjectMax, 72)
  assert.deepEqual(out.gate, { enabled: false, minSeverity: 'warn' })
})

test('用户 Profile：读取 default 与 profiles，缺文件返回空集', () => {
  sandbox((home) => {
    writeFileSync(path.join(home, '.dsh', 'git-dev-kb.yml'), userYaml, 'utf8')
    const res = loadUserProfiles({ home })
    assert.equal(res.error, null)
    assert.equal(res.defaults.commit.subjectMax, 72)
    assert.equal(res.profiles.length, 2)
    assert.equal(res.profiles[0].name, 'team-a')
    assert.equal(loadUserProfiles({ home: path.join(home, 'nope') }).profiles.length, 0)
  })
})

test('Profile 匹配：remote 子串忽略大小写，path 前缀命中', () => {
  const profiles = [
    { name: 'a', match: { remote: 'GitHub.com:Team-A' }, config: {} },
    { name: 'b', match: { path: path.resolve(tmpdir(), 'work') }, config: {} },
  ]
  assert.deepEqual(matchProfiles(profiles, { remote: 'git@github.com:team-a/repo.git' }).map((h) => h.profile.name), ['a'])
  assert.deepEqual(matchProfiles(profiles, { cwd: path.join(tmpdir(), 'work', 'repo') }).map((h) => h.profile.name), ['b'])
  assert.equal(matchProfiles(profiles, { cwd: path.join(tmpdir(), 'workshop') }).length, 0)
})

test('生效配置：仓库 > profile > 用户默认，来源链可展示', () => {
  sandbox((home) => {
    const workPath = path.join(tmpdir(), 'gitkb-work-' + process.pid)
    const repo = path.join(workPath, 'repo')
    mkdirSync(path.join(repo, '.dsh'), { recursive: true })
    writeFileSync(path.join(home, '.dsh', 'git-dev-kb.yml'), userYaml.replace(path.join(tmpdir(), 'placeholder'), workPath), 'utf8')
    writeFileSync(path.join(repo, '.dsh', 'git-dev-kb.yml'), 'commit:\n  subjectMax: 50\n', 'utf8')
    const res = loadEffectiveConfig(repo, { home, remote: 'https://github.com/team-a/x' })
    assert.equal(res.config.commit.subjectMax, 50)
    assert.equal(res.config.flow, 'github-flow')
    rmSync(workPath, { recursive: true, force: true })
    assert.equal(res.config.gate.enabled, true)
    const chain = describeConfigLayers(res.layers)
      assert.match(chain, /builtin ← user-default ← profile:team-a\(remote\) ← repo/)
  })
})

test('生效配置：仓库键压过 profile 同键', () => {
  sandbox((home, repo) => {
    writeFileSync(path.join(home, '.dsh', 'git-dev-kb.yml'), userYaml, 'utf8')
    writeFileSync(path.join(repo, '.dsh', 'git-dev-kb.yml'), 'flow: trunk\n', 'utf8')
    const res = loadEffectiveConfig(repo, { home, remote: 'git@github.com:team-a/x.git' })
    assert.equal(res.config.flow, 'trunk')
  })
})

test('配置边界：同规则 severity 跨层覆盖会给出可追踪告警', () => {
  sandbox((home, repo) => {
    writeFileSync(path.join(home, '.dsh', 'git-dev-kb.yml'), 'default:\n  check:\n    severity:\n      CC-003: warn\n', 'utf8')
    writeFileSync(path.join(repo, '.dsh', 'git-dev-kb.yml'), 'check:\n  severity:\n    CC-003: error\n', 'utf8')
    const res = loadEffectiveConfig(repo, { home })
    assert.equal(res.config.check.severity['CC-003'], 'error')
    assert.ok(res.warnings.some((w) => /CC-003/.test(w) && /user-default/.test(w) && /repo/.test(w)), res.warnings.join('\n'))
  })
})

test('配置边界：超过 256 KiB 的配置降级并给出明确错误', () => {
  sandbox((home, repo) => {
    writeFileSync(path.join(repo, '.dsh', 'git-dev-kb.yml'), `# ${'x'.repeat(300 * 1024)}\n`, 'utf8')
    const res = loadRepoConfig(repo)
    assert.ok(res.error)
    assert.match(res.error.message, /256/)
    assert.deepEqual(res.config, {})
  })
})

test('Profile 写坏只跳过该项，不影响其它 profile', () => {
  sandbox((home) => {
    const yaml = `profiles:
  - name: bad
    match:
      remote: a
    config:
      flow: svn
  - name: good
    match:
      remote: b
    config:
      flow: trunk
`
    writeFileSync(path.join(home, '.dsh', 'git-dev-kb.yml'), yaml, 'utf8')
    const res = loadUserProfiles({ home })
    assert.deepEqual(res.profiles.map((p) => p.name), ['good'])
    assert.ok(res.warnings.some((w) => w.includes('profiles[0] 已跳过')))
  })
})

test('Profile 路径必须是绝对路径，相对路径只跳过该项', () => {
  sandbox((home) => {
    writeFileSync(path.join(home, '.dsh', 'git-dev-kb.yml'), 'profiles:\n  - name: rel\n    match:\n      path: work/team\n    config:\n      flow: trunk\n', 'utf8')
    const res = loadUserProfiles({ home })
    assert.equal(res.profiles.length, 0)
    assert.ok(res.warnings.some((w) => w.includes('绝对路径')))
  })
})

test('worktree 的 .git 文件：沿 commondir 读取 origin', () => {
  sandbox((home, repo) => {
    const gitDir = path.join(repo, '.git', 'worktrees', 'wt')
    mkdirSync(gitDir, { recursive: true })
    writeFileSync(path.join(gitDir, 'commondir'), '../..\n', 'utf8')
    writeFileSync(path.join(repo, '.git', 'config'), '[remote "origin"]\n\turl = git@github.com:team-a/repo.git\n', 'utf8')
    writeFileSync(path.join(repo, '.git', 'worktrees', 'wt', 'HEAD'), 'ref: refs/heads/feature/x\n', 'utf8')
    // .git 目录 + worktree gitdir 不成立；用独立仓库模拟 .git 文件形态
    const wtRepo = path.join(repo, 'wt-repo')
    mkdirSync(wtRepo, { recursive: true })
    writeFileSync(path.join(wtRepo, '.git'), 'gitdir: ' + path.relative(wtRepo, gitDir).replace(/\\/g, '/') + '\n', 'utf8')
    writeFileSync(path.join(wtRepo, '.git'), 'gitdir: ' + path.relative(wtRepo, gitDir) + '\n', 'utf8')
    const url = readOriginUrl(wtRepo)
    assert.match(url, /team-a\/repo\.git/)
  })
})
