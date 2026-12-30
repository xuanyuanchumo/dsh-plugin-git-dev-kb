import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildHttpsUrl,
  classifyGitError,
  extractRepoSlug,
  matchRewrite,
  parseGitUrlRewrites,
  sanitizeDetail,
  sanitizeUrl,
  summarizeSshG,
} from '../../lib/github-source-install.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('extractRepoSlug / buildHttpsUrl：常见 GitHub URL 与 owner/repo 简写', () => {
  assert.deepEqual(extractRepoSlug('git+https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb.git'), {
    owner: 'xuanyuanchumo', repo: 'dsh-plugin-git-dev-kb', slug: 'xuanyuanchumo/dsh-plugin-git-dev-kb',
  })
  assert.equal(extractRepoSlug('git@github.com:owner/repo.git')?.slug, 'owner/repo')
  assert.equal(extractRepoSlug('owner/repo')?.slug, 'owner/repo')
  assert.equal(extractRepoSlug('not a repo'), null)
  assert.equal(buildHttpsUrl('owner/repo'), 'https://github.com/owner/repo.git')
  assert.equal(buildHttpsUrl('', 'git+https://github.com/owner/repo.git'), 'https://github.com/owner/repo.git')
})

test('parseGitUrlRewrites / matchRewrite：最长前缀优先且未命中保留原 URL', () => {
  const rules = parseGitUrlRewrites([
    'url.ssh://git@ssh.github.com:443/owner/repo.git.insteadOf https://github.com/owner/repo.git',
    'url.ssh://git@ssh.github.com:443/.insteadOf https://github.com/',
    'bad-line-without-key',
  ].join('\n'))
  assert.equal(rules.length, 2)
  const specific = matchRewrite('https://github.com/owner/repo.git', rules)
  assert.equal(specific.url, 'ssh://git@ssh.github.com:443/owner/repo.git')
  assert.equal(specific.rule.prefix, 'https://github.com/owner/repo.git')
  const generic = matchRewrite('https://github.com/other/repo.git', rules)
  assert.equal(generic.url, 'ssh://git@ssh.github.com:443/other/repo.git')
  const none = matchRewrite('https://gitlab.com/owner/repo.git', rules)
  assert.equal(none.url, 'https://gitlab.com/owner/repo.git')
  assert.equal(none.rule, null)
})

test('sanitizeUrl / sanitizeDetail：隐藏凭证并去掉 query/hash', () => {
  assert.equal(
    sanitizeUrl('git+https://user:secret@github.com/o/r.git?token=x#frag'),
    'https://user:***@github.com/o/r.git',
  )
  assert.equal(sanitizeUrl('ssh://git@ssh.github.com:443/o/r.git'), 'ssh://git@ssh.github.com:443/o/r.git')
  assert.ok(!sanitizeDetail('fatal: https://user:pass@example.com/a?x=1 ' + 'x'.repeat(300)).includes('pass'))
  assert.ok(sanitizeDetail('x'.repeat(300)).length <= 240)
})

test('summarizeSshG：读取有效 hostname/port/user 与公钥文件计数', () => {
  const cfg = summarizeSshG('host github.com\nhostname ssh.github.com\nport 443\nuser git\nidentityfile ~/.ssh/id_ed25519\nidentityfile ~/.ssh/id_rsa\n')
  assert.equal(cfg.hostname, 'ssh.github.com')
  assert.equal(cfg.port, '443')
  assert.equal(cfg.user, 'git')
  assert.equal(cfg.identityFiles.length, 2)
})

test('classifyGitError：网络超时、主机密钥、认证与仓库不存在分类', () => {
  assert.equal(classifyGitError('', true), 'timeout')
  assert.equal(classifyGitError('Connection reset by peer (RPC failed)'), 'network_reset')
  assert.equal(classifyGitError('Host key verification failed.'), 'host_key')
  assert.equal(classifyGitError('git@github.com: Permission denied (publickey).'), 'auth')
  assert.equal(classifyGitError('fatal: repository not found'), 'not_found')
  assert.equal(classifyGitError('something odd'), 'unknown')
})

test('check-github-source-install CLI：--json 只读诊断输出稳定结构', (t) => {
  const git = spawnSync('git', ['--version'], { encoding: 'utf8' })
  if (git.status !== 0) return t.skip('git 不可用，跳过 CLI 诊断测试')
  const res = spawnSync(process.execPath, [path.join(ROOT, 'scripts/check-github-source-install.mjs'), '--json'], {
    cwd: ROOT, encoding: 'utf8', timeout: 10000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  })
  assert.equal(res.status, 0, res.stderr)
  const data = JSON.parse(res.stdout)
  assert.equal(data.ok, true)
  assert.equal(data.repo, 'xuanyuanchumo/dsh-plugin-git-dev-kb')
  assert.equal(data.httpsUrl, 'https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb.git')
  assert.ok(['https', 'ssh'].includes(data.transport))
  assert.equal(data.probe, null)
})
