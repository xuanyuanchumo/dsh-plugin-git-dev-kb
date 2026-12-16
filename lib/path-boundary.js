/**
 * 路径边界：解析符号链接后仍必须落在根目录内。
 *
 * 只做词法 `startsWith` 不足以阻止 `kb/team/link.md -> /etc/passwd`：
 * 路径字符串在根内，但真实文件在根外。这里用 realpath 做一次最终判定；
 * 目标不存在、断链或权限不足一律返回 false（调用方按不可读处理）。
 * @module lib/path-boundary
 */

import { realpathSync } from 'node:fs'
import path from 'node:path'

/**
 * @param {string} root 允许的根目录（真实路径）
 * @param {string} candidate 待检查路径
 * @returns {boolean} candidate 的真实路径是否等于/位于 root 内
 */
export function isInsideRoot(root, candidate) {
  try {
    const realRoot = realpathSync(path.resolve(root))
    const realCandidate = realpathSync(path.resolve(candidate))
    const rel = path.relative(realRoot, realCandidate)
    return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel))
  } catch {
    return false
  }
}
