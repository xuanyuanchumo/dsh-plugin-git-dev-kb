#!/usr/bin/env node
/**
 * 桌面安装就绪门禁（FR-DSH-01/02/10、FR-ENG-12）。
 * 对照官方 dsh-plugin-starter 清单与 publish.md，把「能被 DSH 桌面端安装并激活」变成可复现校验：
 * 兼容闸门范围覆盖已验证宿主（含预发布）、bundle 单挂载、files 含入口+patch、导入宿主包必声明 peer、
 * 清单/版本/关键词/安装说明齐备。零第三方依赖，CI 离线可跑。
 * 用法：node scripts/check-install.mjs [--detect-host]
 *   --detect-host：额外从本机桌面 app.asar 探测真实宿主版本并断言覆盖（本地证明，缺失则跳过）。
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { satisfies, satisfiesStrict } from '../lib/semver-mini.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'dsh-plugin.json'), 'utf8'))
const errors = []
const ok = (cond, msg) => { if (!cond) errors.push(msg) }

// 已验证宿主（来源：本机桌面 app.asar 实测 + 官方 starter 实测口径）。
const VERIFIED_HOSTS = {
  dsh: ['0.2.2-rc.1', '0.2.2-rc.5', '0.2.3-alpha.2', '0.3.0-rc.2', '0.3.0-rc.3'],
  'dsh-session': ['0.2.3-alpha.2', '0.3.0-rc.2'],
  cordis: ['4.2.0-alpha.1', '4.2.0'],
  schemastery: ['3.20.0-alpha.1', '3.20.0-alpha.2', '3.20.0'],
}

// ── 1. 包结构 ──────────────────────────────────────────────────
ok(pkg.type === 'module', 'package.json type 必须为 module')
ok(typeof pkg.main === 'string' && existsSync(path.join(ROOT, pkg.main)), `入口 ${pkg.main} 不存在`)
ok(pkg.main === manifest.facets?.host?.entry, 'main 与 facets.host.entry 不一致')
ok(pkg.version === manifest.version, `版本不一致 package=${pkg.version} manifest=${manifest.version}`)
ok(typeof pkg.license === 'string' && pkg.license.length > 0, '缺 license')
ok(typeof pkg.homepage === 'string' && pkg.homepage.length > 0, '缺 homepage')
ok(typeof pkg.repository?.url === 'string' && pkg.repository.url.length > 0, '缺 repository.url')
for (const kw of ['dsh', 'dsh-plugin', 'deepseek-harness']) {
  ok((pkg.keywords ?? []).includes(kw), `keywords 缺 ${kw}`)
}
ok(typeof pkg.scripts?.selfcheck === 'string', '缺 scripts.selfcheck')

// ── 2. bundle 挂载层（单挂载，id==name==包名）──────────────────
const patchRel = pkg.dsh?.bundle?.patch
ok(typeof patchRel === 'string', '缺 dsh.bundle.patch（没有它的包能装但不挂载）')
const patchPath = path.join(ROOT, patchRel ?? '')
ok(existsSync(patchPath), `bundle patch 文件不存在: ${patchRel}`)
if (existsSync(patchPath)) {
  const text = readFileSync(patchPath, 'utf8')
  const ids = [...text.matchAll(/^\s*-\s*id:\s*([^\s#]+)/gm)].map((m) => m[1])
  const names = [...text.matchAll(/^\s*name:\s*([^\s#]+)/gm)].map((m) => m[1])
  ok(ids.length === 1, `cordis.patch.yml 应恰好 1 个 insert 层，实际 ${ids.length}（重复挂载风险）`)
  ok(ids[0] === pkg.name, `patch 层 id "${ids[0]}" 必须等于包名 "${pkg.name}"`)
  ok(names.every((n) => n === pkg.name), 'patch 行 name 必须等于包名（按包名解析模块）')
}

// ── 3. files 白名单含入口目录 + patch + locale ─────────────────
const files = pkg.files ?? []
const entryDir = pkg.main.split('/')[0]
ok(files.includes(entryDir), `files 必须含入口目录 ${entryDir}`)
ok(files.includes('cordis.patch.yml'), 'files 必须含 cordis.patch.yml')
ok(files.includes('locale'), 'files 必须含 locale（清单 x-display 引用）')
ok(files.includes('scripts'), 'files 建议含 scripts（安装后 selfcheck/smoke 可用）')
ok(files.includes('client'), 'files 必须含 client（面板源码与样式，便于审计与重建 lib/client.js）')
ok(pkg.dsh?.client?.platform === 'web', 'package.json 缺 dsh.client.platform=web（客户端面板不会被宿主加载）')
const clientEntryRel = manifest.facets?.client?.entry
ok(typeof clientEntryRel === 'string' && existsSync(path.join(ROOT, clientEntryRel)), `客户端入口不存在: ${clientEntryRel}`)
const clientExport = pkg.exports?.['./client']
const clientExportTarget = typeof clientExport === 'string' ? clientExport : clientExport?.default
ok(typeof clientExportTarget === 'string' && clientEntryRel && path.normalize(clientExportTarget) === path.normalize(`./${clientEntryRel}`), 'package.json exports["./client"] 必须指向 facets.client.entry')
ok((manifest.facets?.client?.platforms ?? []).includes('web'), 'facets.client.platforms 必须含 web')

// ── 4. 兼容闸门：engines.dsh 只设下限、不设上界（FR-DSH-11）────
// 官方口径（plugin-market.md）：engines.dsh 缺省表示任意版本；宿主安装时二次检查。
// 本项目的策略：**不用版本号预言未来**。上界是死开关——宿主一次小版本升级就会把「未验证」
// 误判成「不可运行」，强迫使本插件发版；可运行性改由 lib/host-probe.js 的能力探测 + 逐面降级保证。
const enginesDsh = pkg.engines?.dsh
ok(typeof enginesDsh === 'string' && enginesDsh.length > 0, '缺 engines.dsh（SemVer 范围字符串）')
ok(!String(enginesDsh).startsWith('workspace:'), 'engines.dsh 不能是 workspace: 协议')
if (typeof enginesDsh === 'string') {
  for (const v of VERIFIED_HOSTS.dsh) {
    ok(satisfies(v, enginesDsh), `engines.dsh "${enginesDsh}" 不覆盖已验证宿主 dsh ${v}`)
  }
  ok(!/[<]/.test(enginesDsh), `engines.dsh 不能有版本上界（"${enginesDsh}"）：宿主升级不应强制作废插件，前向兼容由能力探测保证`)
  ok(!/^\s*(\*|latest)\s*$/.test(enginesDsh), 'engines.dsh 不能是 * / latest（必须保留下限）')
  // 前向覆盖：0.3.x / 0.4.x / 1.x / 2.x 都必须落在范围内（宿主未来升级不迫使本项目发版）。
  for (const v of ['0.2.4-rc.1', '0.2.5', '0.3.0-rc.1', '0.3.9', '0.4.0', '0.5.0', '1.0.0', '2.0.0']) {
    ok(satisfies(v, enginesDsh), `engines.dsh "${enginesDsh}" 未前向覆盖宿主 ${v}（升级宿主即被迫发版）`)
  }
  // 安装期范围与运行时闸门必须同一口径：下界取 engines.dsh 的 `>=` 版本并与 host-floor 的 FLOOR 对齐。
  const floorSrc = readFileSync(path.join(ROOT, 'lib/host-floor.js'), 'utf8')
  const floor = /FLOOR\s*=\s*'([^']+)'/.exec(floorSrc)?.[1]
  ok(typeof floor === 'string' && floor.length > 0, 'lib/host-floor.js 未定义 FLOOR')
  const lowerBound = /^>=\s*([^\s]+)/.exec(String(enginesDsh).trim())?.[1]
  ok(lowerBound === floor, `engines.dsh 下界(${lowerBound}) 与运行时 FLOOR(${floor}) 必须一致`)
}

// ── 5. peer 范围只设下限，且必须声明 host-probe 依赖 ───────────
// peerDependencies 由 npm/pnpm 按 node-semver 默认语义解析：预发布宿主只有落在
// 同元组、带预发布标签的 || 分支里才算满足（awesome-dsh-plugin contributing.md 警告）。
const peers = pkg.peerDependencies ?? {}
for (const [name, versions] of Object.entries(VERIFIED_HOSTS)) {
  const key = `@deepseek-ai/${name}`
  const range = peers[key]
  ok(typeof range === 'string', `缺 peer ${key}`)
  if (typeof range === 'string') {
    for (const v of versions) ok(satisfiesStrict(v, range), `peer ${key} "${range}" 不覆盖桌面真实版本 ${v}（node-semver 预发布规则；需显式 || 同元组分支）`)
    ok(!/[<]/.test(range), `peer ${key} 不能有版本上界（"${range}"）：上界会让宿主升级后 npm 直接拒绝安装`)
  }
}
// 未验证过的未来稳定大版本也必须仍可安装（真实可运行性由探测报告回答，不由版本号拒绝）。
// 注意：node-semver 无法用有限范围表达“任意未来预发布元组”，因此 peer 覆盖已验证预发布列车
// + 所有未来稳定版本；宿主开启新预发布列车时再追加显式 || 分支（经验与规范边界）。
for (const [key, v] of [
  ['@deepseek-ai/dsh', '1.0.0'],
  ['@deepseek-ai/dsh-session', '1.0.0'],
  ['@deepseek-ai/cordis', '5.0.0'],
  ['@deepseek-ai/schemastery', '4.0.0'],
]) {
  const range = peers[key]
  if (typeof range === 'string') ok(satisfiesStrict(v, range), `peer ${key} "${range}" 未覆盖未来版本 ${v}（宿主升级即被迫发版）`)
}

// 能力探测模块必须存在，且覆盖全部挂载面；没有它，去掉上界就只是「静默赌运气」。
const probePath = path.join(ROOT, 'lib/host-probe.js')
ok(existsSync(probePath), '缺 lib/host-probe.js（无上界策略必须配能力探测）')
const probeSrc = existsSync(probePath) ? readFileSync(probePath, 'utf8') : ''
for (const cap of ['effect', 'on', 'tools', 'skills', 'commands', 'systemPrompt', 'settings', 'subprocess', 'jobs', 'logger', 'webServer']) {
  ok(probeSrc.includes(`${cap}:`), `host-probe 未探测能力 ${cap}`)
}
ok(existsSync(path.join(ROOT, 'tests', 'unit', 'host-matrix.test.mjs')), '缺 tests/unit/host-matrix.test.mjs（降级矩阵测试）')

// ── 6. 导入宿主包必须声明 peer（link: 安装解析红线）────────────
function walk(dir) {
  const out = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) out.push(...walk(full))
    else if (e.name.endsWith('.js')) out.push(full)
  }
  return out
}
const imported = new Set()
for (const f of walk(path.join(ROOT, 'lib'))) {
  const src = readFileSync(f, 'utf8')
  for (const m of src.matchAll(/from\s+['"](@deepseek-ai\/[^'"]+)['"]/g)) imported.add(m[1].split('/').slice(0, 2).join('/'))
  for (const m of src.matchAll(/import\s+['"](@deepseek-ai\/[^'"]+)['"]/g)) imported.add(m[1].split('/').slice(0, 2).join('/'))
  for (const m of src.matchAll(/import\s*\(\s*['"](@deepseek-ai\/[^'"]+)['"]\s*\)/g)) imported.add(m[1].split('/').slice(0, 2).join('/'))
}
for (const dep of imported) {
  ok(dep in peers, `lib 导入宿主包 ${dep} 但未声明 peerDependencies（link: 安装会 ERR_MODULE_NOT_FOUND）`)
}

// ── 7. 清单 display locales 文件存在 ───────────────────────────
for (const disp of manifest.contributes?.['x-display'] ?? []) {
  for (const loc of disp.locales ?? []) {
    ok(existsSync(path.join(ROOT, loc)), `清单引用的 locale 文件不存在: ${loc}`)
  }
}

// ── 8. README 安装说明（CLI + Desktop 两路径）──────────────────
const readme = readFileSync(path.join(ROOT, 'README.md'), 'utf8')
ok(/##\s*安装/.test(readme), 'README 缺 ## 安装 段')
ok(/dsh plugin/.test(readme), 'README 安装段缺 dsh plugin 命令')
ok(/[Dd]esktop|桌面/.test(readme), 'README 缺桌面端安装路径说明')
ok(typeof pkg.scripts?.['install:github:check'] === 'string', '缺 scripts.install:github:check（GitHub 源码安装诊断）')
ok(existsSync(path.join(ROOT, 'scripts', 'check-github-source-install.mjs')), '缺 scripts/check-github-source-install.mjs')
ok(existsSync(path.join(ROOT, 'lib', 'github-source-install.js')), '缺 lib/github-source-install.js')
ok(readme.includes('ssh.github.com') && /insteadOf/i.test(readme), 'README 缺 GitHub 源码安装受限网络（SSH over 443 + insteadOf）排障指引')
ok(existsSync(path.join(ROOT, 'lib', 'check', 'package.js')) && existsSync(path.join(ROOT, 'lib', 'check', 'npmrc.js')), '缺 package.json / .npmrc 校验模块')
ok(/gitkb_check/.test(readme) && /package\.json/.test(readme) && /\.npmrc/.test(readme), 'README 缺 package.json / .npmrc 校验能力说明')

// ── 9. 可选：本机桌面真实宿主探测 ──────────────────────────────
if (process.argv.includes('--detect-host')) {
  const asar = 'D:/DSH/DeepSeek Harness/resources/app.asar'
  if (existsSync(asar)) {
    const buf = readFileSync(asar)
    const headerSize = buf.readUInt32LE(4), jsonLen = buf.readUInt32LE(12)
    const header = JSON.parse(buf.slice(16, 16 + jsonLen).toString('utf8'))
    const base = 8 + headerSize
    const find = (parts) => { let c = header; for (const p of parts) { c = c?.files?.[p]; if (!c) return null } return c }
    const readPkg = (parts) => { const f = find(parts); if (f?.offset === undefined) return null; try { return JSON.parse(buf.slice(base + Number(f.offset), base + Number(f.offset) + f.size).toString('utf8')) } catch { return null } }
    // 桌面真实宿主的核心包都嵌在 app.asar；逐一核对并断言 peer 覆盖，避免只验 dsh 主包。
    const packages = {
      dsh: ['dsh', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'],
      'dsh-session': ['dsh', 'node_modules', '@deepseek-ai', 'dsh-session', 'package.json'],
      cordis: ['dsh', 'node_modules', '@deepseek-ai', 'cordis', 'package.json'],
      schemastery: ['dsh', 'node_modules', '@deepseek-ai', 'schemastery', 'package.json'],
    }
    for (const [name, parts] of Object.entries(packages)) {
      const pkg = readPkg(parts)
      if (!pkg?.version) {
        console.log(`--detect-host: 未找到桌面宿主 ${name}，跳过`)
        continue
      }
      if (name === 'dsh') ok(satisfies(pkg.version, enginesDsh), `本机桌面宿主 dsh ${pkg.version} 不被 engines.dsh 覆盖`)
      const peer = peers[`@deepseek-ai/${name}`]
      if (peer) ok(satisfiesStrict(pkg.version, peer), `本机桌面宿主 ${name} ${pkg.version} 不被 peer ${peer} 覆盖（node-semver 预发布规则）`)
      console.log(`--detect-host: 桌面宿主 ${name} ${pkg.version} ✓ 被 engines.dsh / peer 覆盖`)
    }
  } else {
    console.log('--detect-host: 未找到桌面 app.asar，跳过本机探测')
  }
}

if (errors.length) {
  console.error('check-install 失败:\n' + errors.map((e) => '  - ' + e).join('\n'))
  process.exit(1)
}
console.log(`check-install: 桌面安装就绪 OK（engines.dsh="${enginesDsh}"，无上界、下界=运行时 FLOOR；覆盖宿主 ${VERIFIED_HOSTS.dsh.join('/')}；前向兼容由 host-probe 能力探测保证；导入宿主包 ${[...imported].join(', ') || '无'} 均已声明 peer）。`)
