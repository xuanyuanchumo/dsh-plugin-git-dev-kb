/**
 * 宿主下限诊断：低于支持 floor 的宿主得到一条具名诊断，而非半挂载后 TypeError。
 *
 * 版本探测（全部失败安全，拿不到就当未知 → 放行，因为无法证明低于 floor）：
 *   1. 显式注入：ctx.hostVersion / ctx.dshVersion；
 *   2. CLI 形态：process.argv[1] 落在 @deepseek-ai/dsh 包内时读其 package.json；
 *   3. 祖先目录：插件安装副本向上 6 层找 node_modules/@deepseek-ai/dsh。
 * @module lib/host-floor
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getService } from './ctx-get.js'

export const FLOOR = '0.2.2-rc.1'

const STAGE_RANK = { alpha: 0, beta: 1, rc: 2 }

/** 解析 x.y.z[-stage.N]；无法解析返回 null。 */
function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([a-z]+)\.?(\d+))?$/i.exec(String(v ?? '').trim())
  if (!m) return null
  return {
    nums: [Number(m[1]), Number(m[2]), Number(m[3])],
    stage: m[4] ? (STAGE_RANK[m[4].toLowerCase()] ?? -1) : 3,
    stageNum: m[5] ? Number(m[5]) : 0,
  }
}

/** 语义化比较：返回 -1 / 0 / 1；任一无法解析返回 null（未知）。 */
export function compareVersions(a, b) {
  const pa = parseVersion(a)
  const pb = parseVersion(b)
  if (!pa || !pb) return null
  for (let i = 0; i < 3; i++) {
    if (pa.nums[i] !== pb.nums[i]) return pa.nums[i] < pb.nums[i] ? -1 : 1
  }
  if (pa.stage !== pb.stage) return pa.stage < pb.stage ? -1 : 1
  if (pa.stageNum !== pb.stageNum) return pa.stageNum < pb.stageNum ? -1 : 1
  return 0
}

/** 读 package.json 的 version。 */
function readPkgVersion(p) {
  try {
    const v = JSON.parse(readFileSync(p, 'utf8'))?.version
    return typeof v === 'string' ? v : null
  } catch {
    return null
  }
}

/** CLI 形态：宿主入口位于 @deepseek-ai/dsh 包内。 */
function detectFromArgv() {
  try {
    if (!process.argv[1]) return null
    let dir = dirname(resolve(process.argv[1]))
    for (let i = 0; i < 3; i++) {
      const pkgPath = join(dir, 'package.json')
      if (existsSync(pkgPath)) {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
        return pkg?.name === '@deepseek-ai/dsh' ? (pkg.version ?? null) : null
      }
      const parent = dirname(dir)
      if (parent === dir) return null
      dir = parent
    }
  } catch { /* argv 不可得 */ }
  return null
}

/** 祖先目录中的宿主副本。 */
function detectFromAncestors() {
  let dir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  for (let i = 0; i <= 6; i++) {
    const p = join(dir, 'node_modules', '@deepseek-ai', 'dsh', 'package.json')
    if (existsSync(p)) return readPkgVersion(p)
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return null
}

/** 探测宿主版本；探测不到返回 null（不视为低于下限）。 */
export function detectHostVersion(ctx) {
  // 官方教训：hostVersion/dshVersion 未在 inject 声明，必须经 ctx.get 读取，
  // 直接 ctx.hostVersion 会触发 Cordis inject 守卫（cannot get property ... without inject）。
  const injected = getService(ctx, 'hostVersion') ?? getService(ctx, 'dshVersion')
  if (typeof injected === 'string' && injected) return injected
  return detectFromArgv() ?? detectFromAncestors()
}

/**
 * 断言宿主下限。
 * @param {any} ctx Cordis 上下文（可带 hostVersion 注入）
 * @returns {Promise<{version: string|null, below: boolean}>}
 */
export async function assertHostFloor(ctx) {
  const version = detectHostVersion(ctx)
  if (!version) return { version: null, below: false } // 未知无法证明越界，按原样加载
  const cmp = compareVersions(version, FLOOR)
  if (cmp === null) return { version, below: false }
  if (cmp < 0) {
    const err = new Error(`git-dev-kb: 宿主 DSH ${version} 低于支持下限 ${FLOOR}，请升级宿主后再启用本插件。`)
    err.code = 'GITKB_HOST_FLOOR'
    err.info = { name: 'GitDevKbHostFloorError', code: 'GITKB_HOST_FLOOR' }
    throw err
  }
  return { version, below: false }
}
