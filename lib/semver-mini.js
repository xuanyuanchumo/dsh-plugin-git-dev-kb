/**
 * 零依赖 SemVer 子集：parse / compare / satisfies（宽松）/ satisfiesStrict（node-semver 默认）。
 * 仅支持完整 `x.y.z[-pre][+build]` 与操作符 `>= <= > < = ^ ~`、空格 AND、`||` OR。
 *
 * 两种语义并存，避免把宿主闸门与 npm/pnpm peer 解析混为一谈：
 * - `satisfies` 采用 includePrerelease 语义（预发布版本按正常序参与比较，不做同元组限制）——
 *   与 DSH `engines.dsh` 闸门的实测行为一致（官方 dsh-plugin-starter：预发布宿主 0.2.2-rc.5 上
 *   `>=0.2.0 <0.3.0` 通过、`^0.2.2` 被拒）。
 * - `satisfiesStrict` 采用 node-semver 默认语义：预发布版本只有在该 OR 分支中存在
 *   “同一 major.minor.patch 元组且带预发布标签”的比较符时才满足范围。npm/pnpm 解析
 *   peerDependencies 时使用这一语义（参见 awesome-dsh-plugin contributing.md 的预发布警告），
 *   因此 peer 范围必须为每个已知预发布列车写显式 `||` 分支。
 * 不支持 x-range/部分版本/连字符范围。
 * @module lib/semver-mini
 */

const RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-.]+))?(?:\+([0-9A-Za-z-.]+))?$/

/** @param {string} v */
export function parse(v) {
  const m = RE.exec(String(v ?? '').trim())
  if (!m) return null
  return {
    major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]),
    prerelease: m[4] ? m[4].split('.') : [],
    version: `${Number(m[1])}.${Number(m[2])}.${Number(m[3])}${m[4] ? '-' + m[4] : ''}`,
  }
}

const isNum = (s) => /^\d+$/.test(s)

function cmpIdent(a, b) {
  const an = isNum(a), bn = isNum(b)
  if (an && bn) return Number(a) - Number(b)
  if (an) return -1 // 数字标识符 precedence 低于字母数字
  if (bn) return 1
  return a < b ? -1 : a > b ? 1 : 0
}

function cmpPre(a, b) {
  if (a.length === 0 && b.length === 0) return 0
  if (a.length === 0) return 1 // 无预发布 > 有预发布
  if (b.length === 0) return -1
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) {
    const c = cmpIdent(a[i], b[i])
    if (c !== 0) return c
  }
  return a.length - b.length
}

/** 语义化比较：-1 / 0 / 1。任一方非法返回 null。 */
export function compare(a, b) {
  const pa = parse(a), pb = parse(b)
  if (!pa || !pb) return null
  for (const k of ['major', 'minor', 'patch']) {
    if (pa[k] !== pb[k]) return pa[k] < pb[k] ? -1 : 1
  }
  const c = cmpPre(pa.prerelease, pb.prerelease)
  return c < 0 ? -1 : c > 0 ? 1 : 0
}

/** 把单个比较符展开为 {op, ver} 列表（^/~ 展开成 >= 与 < 两个边界）。 */
function expandComparator(token) {
  const m = /^(>=|<=|>|<|=|\^|~)?(.+)$/.exec(token.trim())
  if (!m) return null
  const op = m[1] || '='
  const p = parse(m[2])
  if (!p) return null
  const base = `${p.major}.${p.minor}.${p.patch}${p.prerelease.length ? '-' + p.prerelease.join('.') : ''}`
  if (op === '^') {
    let upper
    if (p.major > 0) upper = `${p.major + 1}.0.0-0`
    else if (p.minor > 0) upper = `0.${p.minor + 1}.0-0`
    else upper = `0.0.${p.patch + 1}-0`
    return [{ op: '>=', ver: base }, { op: '<', ver: upper }]
  }
  if (op === '~') {
    return [{ op: '>=', ver: base }, { op: '<', ver: `${p.major}.${p.minor + 1}.0-0` }]
  }
  return [{ op, ver: base }]
}

function testOne(v, c) {
  const r = compare(v, c.ver)
  if (r === null) return false
  switch (c.op) {
    case '>': return r > 0
    case '>=': return r >= 0
    case '<': return r < 0
    case '<=': return r <= 0
    default: return r === 0
  }
}

function matchRange(version, range, { strict = false } = {}) {
  const pv = parse(version)
  if (!pv) return false
  const sets = String(range ?? '').split('||').map((s) => s.trim()).filter(Boolean)
  if (sets.length === 0) return false
  return sets.some((set) => {
    const expanded = set.split(/\s+/).filter(Boolean).map(expandComparator)
    if (expanded.length === 0 || expanded.some((c) => c === null)) return false
    const comparators = expanded.flat()
    if (!comparators.every((c) => testOne(version, c))) return false
    if (!strict || pv.prerelease.length === 0) return true
    // node-semver 默认规则：预发布版本必须在同一 OR 分支里有同元组、带预发布标签的比较符。
    return comparators.some((c) => {
      const cv = parse(c.ver)
      return cv && cv.prerelease.length > 0
        && cv.major === pv.major && cv.minor === pv.minor && cv.patch === pv.patch
    })
  })
}

/**
 * includePrerelease 语义的范围满足判定（用于 DSH engines 兼容闸门）。
 * @param {string} version
 * @param {string} range
 * @returns {boolean}
 */
export function satisfies(version, range) {
  return matchRange(version, range, { strict: false })
}

/**
 * node-semver 默认语义的范围满足判定（用于 npm/pnpm peerDependencies）。
 * @param {string} version
 * @param {string} range
 * @returns {boolean}
 */
export function satisfiesStrict(version, range) {
  return matchRange(version, range, { strict: true })
}
