#!/usr/bin/env node
/**
 * 真实宿主挂载冒烟（FR-DSH-09 的脚本化部分）。
 *
 * 做法：在**临时 profile** 里从本仓本地路径安装插件 → `--dump-config` 断言配置里恰好出现
 * 一个 `# == dsh-plugin-git-dev-kb` 挂载层 → 读安装副本的 package.json 版本 → 删除临时 profile。
 * 整个过程不触碰默认 profile 与桌面安装副本。
 *
 * 退出码：
 *   0  PASS 或 SKIP（本机没有 dsh CLI）
 *   1  FAIL（安装了但没挂上 / 版本不符 / 命令失败）
 *
 * 环境变量：
 *   DSH_BIN         指定 dsh 可执行文件（默认按常见安装路径探测）
 *   DSH_SMOKE_KEEP  设为 1 时保留临时 profile，便于排查
 *
 * 说明：真正「激活后调工具」的 headless 段需要模型凭据，缺省不做（见 docs/05-测试/测试与验收.md）。
 */

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PROFILE = `sb-gitkb-smoke-${process.pid}`
const PROFILE_DIR = path.join(process.env.DSH_HOME ?? path.join(homedir(), '.dsh'), 'profiles', PROFILE)

function candidates() {
  const list = []
  if (process.env.DSH_BIN) list.push(process.env.DSH_BIN)
  if (process.platform === 'win32') list.push(path.join('D:', 'DSH', 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'))
  list.push('dsh')
  return list
}

/** 找到可用的 dsh；找不到返回 null（脚本按 SKIP 处理，不让 CI/新机器误报失败）。 */
function findDsh() {
  for (const bin of candidates()) {
    if (bin.includes(path.sep) && !existsSync(bin)) continue
    const probe = run(bin, ['--version'], { quiet: true })
    if (probe.status === 0) return bin
  }
  return null
}

function run(cmd, args, { quiet = false } = {}) {
  // Windows 上 dsh 是 .cmd，shell:false 无法直接执行；统一走 shell 并对含空格参数加引号。
  const quoted = args.map((a) => (/\s/.test(a) ? `"${a}"` : a))
  const res = spawnSync(cmd, quoted, {
    cwd: ROOT,
    encoding: 'utf8',
    shell: true,
    windowsHide: true,
    timeout: 180_000,
    env: process.env,
  })
  if (!quiet) {
    const tail = (str) => String(str ?? '').trim().split(/\r?\n/).slice(-6).join('\n')
    if (res.stdout) console.log(tail(res.stdout))
    if (res.stderr) console.error(tail(res.stderr))
  }
  return res
}

function cleanup() {
  if (process.env.DSH_SMOKE_KEEP === '1') {
    console.log(`[KEEP] 临时 profile 保留在 ${PROFILE_DIR}`)
    return
  }
  try {
    rmSync(PROFILE_DIR, { recursive: true, force: true })
  } catch (err) {
    console.warn(`[WARN] 临时 profile 清理失败：${err.message}`)
  }
}

function fail(msg) {
  console.error(`[FAIL] ${msg}`)
  cleanup()
  process.exit(1)
}

const dsh = findDsh()
if (!dsh) {
  console.log('[SKIP] 未找到 dsh CLI（可用 DSH_BIN 指定）；真实宿主挂载冒烟跳过。')
  process.exit(0)
}
console.log(`[1/4] 使用 ${dsh}，临时 profile=${PROFILE}`)

const added = run(dsh, ['plugin', '--profile', PROFILE, 'add', ROOT])
if (added.status !== 0) fail(`本地安装失败（exit ${added.status}）`)

console.log('[2/4] --dump-config 检查挂载层')
const dumped = run(dsh, ['--profile', PROFILE, '--dump-config'])
if (dumped.status !== 0) fail(`--dump-config 失败（exit ${dumped.status}）`)
const layers = String(dumped.stdout ?? '').split(/\r?\n/).filter((l) => l.includes('# == dsh-plugin-git-dev-kb')).length
if (layers !== 1) fail(`期望恰好 1 个 git-dev-kb 挂载层，实际 ${layers}`)

console.log('[3/4] 校验安装副本版本')
const installedPkg = path.join(PROFILE_DIR, 'node_modules', 'dsh-plugin-git-dev-kb', 'package.json')
if (!existsSync(installedPkg)) fail('安装副本缺少 package.json')
const want = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version
const got = JSON.parse(readFileSync(installedPkg, 'utf8')).version
if (want !== got) fail(`安装副本版本 ${got} ≠ 仓库版本 ${want}`)

console.log('[4/4] 清理')
cleanup()
console.log(`[PASS] 宿主挂载冒烟通过：1 个挂载层，版本 ${got}（headless 激活段需模型凭据，未执行）`)
