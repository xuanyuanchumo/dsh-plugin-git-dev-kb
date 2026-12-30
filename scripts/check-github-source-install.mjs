#!/usr/bin/env node
/**
 * GitHub 源码安装诊断（FR-DSH-01 / GitHub source install）。
 * 默认完全只读、零外网：读取本机 Git URL 重写与 ssh -G 有效配置，给出是否需要 SSH over 443 的提示。
 * --probe 额外执行一次真实的 `git ls-remote --heads <HTTPS URL>`（Git 会自行应用 insteadOf），
 * 验证 pnpm 实际使用的 Git 传输链路，而不是只做 HTTP HEAD 预检。
 *
 * 用法：
 *   node scripts/check-github-source-install.mjs [--probe] [--json] [--timeout 15000] [--repo https://github.com/owner/repo.git]
 */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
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
} from '../lib/github-source-install.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)

function argValue(name) {
  const i = argv.indexOf(name)
  return i === -1 ? null : argv[i + 1] ?? null
}

if (argv.includes('--help') || argv.includes('-h')) {
  console.log('用法: npm run install:github:check -- [--probe] [--json] [--timeout 15000] [--repo <GitHub URL 或 owner/repo>]')
  console.log('  默认只读、零外网；--probe 用 git ls-remote 验证实际 Git 传输路径（应用 insteadOf）。')
  process.exit(0)
}

const timeoutArg = Number(argValue('--timeout') ?? 15000)
const probeTimeout = Number.isFinite(timeoutArg) ? Math.min(60000, Math.max(3000, timeoutArg)) : 15000
const jsonMode = argv.includes('--json')
const runProbe = argv.includes('--probe')

function run(cmd, args, opts = {}) {
  const started = Date.now()
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: opts.timeout ?? 5000,
    windowsHide: true,
    env: { ...process.env, ...(opts.env ?? {}) },
  })
  return {
    missing: res.error?.code === 'ENOENT',
    timedOut: res.error?.code === 'ETIMEDOUT' || /timed out/i.test(res.error?.message ?? ''),
    status: res.status,
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
    elapsedMs: Date.now() - started,
  }
}

const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const slug = extractRepoSlug(argValue('--repo') || pkg.repository?.url)
const httpsUrl = buildHttpsUrl(argValue('--repo') || '', pkg.repository?.url || '')
const hints = []
if (!httpsUrl) hints.push('未从参数或 package.json.repository 识别出 GitHub 仓库 URL（需要 owner/repo 或完整 GitHub URL）。')
let gitVersion = null
let rewrites = []
let transport = 'unknown'
let effectiveHost = null
let effectivePort = null
let effectiveUser = null
let sshResolved = null
let matchedRule = null
let effectiveUrl = httpsUrl
let fatal = !httpsUrl ? '未识别目标 GitHub 仓库。' : null

const gitVer = run('git', ['--version'])
if (gitVer.missing) {
  fatal = '未找到 git 命令：请先安装 Git 并加入 PATH。'
  hints.push(fatal)
} else if (gitVer.status === 0) {
  gitVersion = gitVer.stdout.trim()
  const cfg = run('git', ['config', '--get-regexp', '^url\\..*\\.insteadof$'])
  rewrites = cfg.status === 0 ? parseGitUrlRewrites(cfg.stdout) : []
  if (cfg.status !== 0 && cfg.status !== 1 && cfg.stderr.trim()) {
    hints.push(`读取 git config 失败（已按无重写继续）：${sanitizeDetail(cfg.stderr)}`)
  }
} else {
  fatal = `git 不可用：${sanitizeDetail(gitVer.stderr) || `exit ${gitVer.status}`}`
  hints.push(fatal)
}

if (!fatal && httpsUrl) {
  const rewritten = matchRewrite(httpsUrl, rewrites)
  effectiveUrl = rewritten.url
  matchedRule = rewritten.rule
  const clean = effectiveUrl.replace(/^git\+/i, '')
  if (/^ssh:\/\//i.test(clean)) {
    transport = 'ssh'
    const u = new URL(clean)
    const ssh = run('ssh', ['-G', u.hostname], { timeout: 3000 })
    if (!ssh.missing && ssh.status === 0) {
      const cfg = summarizeSshG(ssh.stdout)
      sshResolved = { configuredHost: u.hostname, hostname: cfg.hostname, defaultPort: cfg.port, defaultUser: cfg.user, identityFileCount: cfg.identityFiles.length }
      effectiveHost = cfg.hostname || u.hostname
      effectiveUser = u.username || cfg.user || 'git'
      effectivePort = u.port || cfg.port || '22'
    } else {
      effectiveHost = u.hostname
      effectiveUser = u.username || 'git'
      effectivePort = u.port || '22'
      hints.push('未能执行 `ssh -G` 读取 SSH 配置（ssh 不在 PATH？）；仅按 URL 字段判断。')
    }
  } else if (/^https:\/\//i.test(clean)) {
    transport = 'https'
    const u = new URL(clean)
    effectiveHost = u.hostname
    effectivePort = u.port || '443'
    effectiveUser = null
  }
  if (!matchedRule) hints.push('未发现匹配本仓库的 url.*.insteadOf 重写；当前沿用 Git URL 原始传输。')
}

if (!fatal && transport === 'ssh' && String(effectivePort) === '443') {
  hints.push(`Git 传输已走 SSH over 443：${sanitizeUrl(effectiveUrl)}（host=${effectiveHost} port=${effectivePort} user=${effectiveUser}）。`)
} else if (!fatal && transport === 'ssh') {
  hints.push(`当前 SSH 端口为 ${effectivePort}；若 22 受限而 443 可用，建议配置 ssh.github.com:443（见知识库 release/github-source-install）。`)
} else if (!fatal && transport === 'https') {
  hints.push('当前生效传输仍为 HTTPS。若 github.com:443 出现 20s 级超时或连接重置，可仅在用户级 ~/.gitconfig 为本仓库配置 SSH over 443 重写（不要写进仓库配置或 CI）：')
  const name = slug?.slug ?? 'owner/repo'
  hints.push(`[url "ssh://git@ssh.github.com:443/${name}.git"]\n\tinsteadOf = https://github.com/${name}.git\n\tinsteadOf = https://github.com/${name}`)
  hints.push('SSH over 443 需要 GitHub 账号已登记 SSH 公钥；首次连接须对照 GitHub 官方 SSH 指纹确认主机密钥，禁止关闭 StrictHostKeyChecking。')
}

let probe = null
if (runProbe && !fatal && httpsUrl) {
  const env = { GIT_TERMINAL_PROMPT: '0' }
  if (!process.env.GIT_SSH_COMMAND) env.GIT_SSH_COMMAND = 'ssh -o BatchMode=yes -o ConnectTimeout=8'
  const res = run('git', ['ls-remote', '--heads', httpsUrl], { timeout: probeTimeout, env })
  const category = res.status === 0 ? null : classifyGitError(res.stderr, res.timedOut)
  probe = {
    ran: true,
    ok: res.status === 0,
    elapsedMs: res.elapsedMs,
    heads: res.status === 0 ? res.stdout.split(/\r?\n/).filter(Boolean).length : 0,
    category,
    detail: res.status === 0 ? null : sanitizeDetail(res.stderr || (res.timedOut ? 'git ls-remote timed out' : `exit ${res.status}`)),
  }
  if (probe.ok) {
    hints.push(`实际 Git 传输探测成功（${probe.elapsedMs}ms，${probe.heads} 个分支引用）：pnpm 的 Git 拉取链路可用；若包含 prepare 等构建脚本，仍需 profile 的 allowBuilds 按精确 Git 来源授权。`)
  } else {
    hints.push(`实际 Git 传输探测失败（${category}，${probe.elapsedMs}ms）：${probe.detail}`)
    if (category === 'timeout' || category === 'network_reset') {
      hints.push('超时/连接重置：改用 SSH over 443 重写或直接从 npm 安装；不要把 HTTP HEAD 预检通过当成 pnpm 拉取成功。')
    } else if (category === 'host_key') {
      hints.push('主机密钥未受信或已变化：对照 GitHub 官方 SSH 指纹核对 known_hosts，不得使用 StrictHostKeyChecking=no。')
    } else if (category === 'auth') {
      hints.push('SSH 认证失败：确认 GitHub 账号已登记对应公钥/agent；公开仓库的 SSH 拉取仍需要账号认证。')
    } else if (category === 'dns' || category === 'refused') {
      hints.push('检查 DNS/防火墙/代理；确认 Git 与 ssh 是否继承了所需代理配置。')
    } else if (category === 'not_found') {
      hints.push('仓库路径不存在或当前凭证无权访问该仓库。')
    }
  }
} else if (!runProbe && !fatal) {
  hints.push('未执行网络探测：加 --probe 运行真实的 git ls-remote（会应用 insteadOf），验证与 pnpm Git fetch 相同的传输路径。')
}

hints.push('生产/CI 优先使用 npm tarball 或固定到 tag/commit 的源码包；临时 profile 验证后清理，不把主机特定的 insteadOf 写进仓库配置。')

const result = {
  ok: !fatal && (!probe || probe.ok),
  repo: slug?.slug ?? null,
  httpsUrl: sanitizeUrl(httpsUrl),
  effectiveUrl: sanitizeUrl(effectiveUrl),
  transport,
  rewrite: matchedRule ? { base: sanitizeUrl(matchedRule.base), prefix: sanitizeUrl(matchedRule.prefix) } : null,
  ssh: sshResolved,
  effectiveHost,
  effectivePort,
  effectiveUser,
  gitVersion,
  probe,
  hints,
}

if (jsonMode) {
  console.log(JSON.stringify(result, null, 2))
} else {
  console.log('GitHub 源码安装诊断（只读；默认零外网，不修改 Git/SSH 配置）')
  console.log(`- 仓库: ${result.repo ?? '未识别'}`)
  console.log(`- HTTPS URL: ${result.httpsUrl || '未识别'}`)
  console.log(`- Git: ${result.gitVersion ?? '未找到'}`)
  console.log(`- 生效重写: ${result.rewrite ? `url.${result.rewrite.base}.insteadOf=${result.rewrite.prefix}` : '无'}`)
  console.log(`- 生效传输: ${result.transport}${result.transport === 'ssh' ? ` (${result.effectiveUser}@${result.effectiveHost}:${result.effectivePort})` : ''}`)
  console.log(`- 实际探测: ${result.probe ? (result.probe.ok ? `成功 ${result.probe.elapsedMs}ms` : `失败 ${result.probe.category} ${result.probe.elapsedMs}ms`) : '未执行（--probe 可验证 git ls-remote）'}`)
  console.log('- 提示:')
  for (const hint of hints) console.log(`  - ${hint.replace(/\n/g, '\n    ')}`)
}

process.exitCode = result.ok ? 0 : 1
