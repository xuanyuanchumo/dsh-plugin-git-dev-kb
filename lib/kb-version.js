/**
 * 知识库快照 vs 宿主 DSH 版本横幅。
 *
 * 只在「知识库声明的已验证宿主机版本」与「实际宿主版本」不一致时提示；
 * 知识库自身版本（kbVersion）与宿主版本不同名空间，绝不直接比较。
 * 探测失败时降级为无横幅，不影响功能（需求 FR-DSH-08）。
 * @module lib/kb-version
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SOURCE_PATH = path.resolve(HERE, '..', 'kb', 'meta', 'source.json')

let HOST_VERSION = null

/** 由装配入口注入探测到的宿主版本。 */
export function setHostVersion(version) {
  HOST_VERSION = typeof version === 'string' && version ? version : null
}

/** 读取内容来源元数据；缺失返回 null。 */
export function readSource() {
  try {
    return JSON.parse(readFileSync(SOURCE_PATH, 'utf8'))
  } catch {
    return null
  }
}

/**
 * 生成版本横幅文本。
 * @param {{ hostVersion?: string|null }} [opts]
 * @returns {string} 横幅（可能为空字符串）
 */
export function versionBanner(opts = {}) {
  const source = readSource()
  if (!source) return ''
  const kb = source.kbVersion ?? 'unknown'
  const host = opts.hostVersion ?? HOST_VERSION
  if (!host) return '' // 宿主未知：不加噪音
  const verified = source.verifiedAgainst
  if (!verified) return `[git-dev-kb] 知识库 ${kb}（未声明已验证宿主版本，规则可能与当前宿主 ${host} 不一致）`
  if (verified === host) return ''
  return `[git-dev-kb] 知识库 ${kb} 按宿主 ${verified} 校验；当前宿主 ${host}，差异处请以宿主实际行为为准。`
}
