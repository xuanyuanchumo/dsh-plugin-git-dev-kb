/**
 * 配置文件读取边界与仓库级配置加载：只接受常规文件、拒绝符号链接与越界真实路径、
 * 限制体积；解析/校验失败降级为空配置并返回带行号的错误（FR-CF-01 / FR-EDGE-03）。
 * @module lib/repo-config/load
 */

import { existsSync, lstatSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { parseYaml } from '../yaml-mini.js'
import { isInsideRoot } from '../path-boundary.js'
import { CONFIG_CANDIDATES, MAX_CONFIG_BYTES, normalizeConfig } from './schema.js'

/**
 * 读取前资源与路径边界检查：常规文件、非符号链接、≤256 KiB、真实路径位于 root 内。
 * 仓库配置属于不可信输入：`.dsh/git-dev-kb.yml` 若为符号链接或 `.dsh` 指向仓库外，
 * 不能读取宿主任意文件。用户 Profile 传入 home，同样限制在用户目录内。
 * @param {string} file
 * @param {string} [root]
 */
export function assertConfigFile(file, root) {
  const lst = lstatSync(file)
  if (lst.isSymbolicLink()) throw new Error('配置路径不能是符号链接')
  const st = statSync(file)
  if (!st.isFile()) throw new Error('配置路径不是常规文件')
  if (st.size > MAX_CONFIG_BYTES) throw new Error(`配置文件超过 256 KiB（${MAX_CONFIG_BYTES} 字节）上限`)
  if (root && !isInsideRoot(root, file)) throw new Error('配置路径超出允许目录（疑似符号链接指向目录外）')
}

/**
 * 读取仓库级配置。
 * 解析失败时返回 `error.message` 含「第 N 行」定位（能定位到键时），并降级为空配置，
 * 保证检索与校验继续可用（P0：配置坏了也不能把插件拖死）。
 * @param {string} [cwd]
 * @param {{ logger?: any }} [deps]
 * @returns {{ config: object, source: string|null, error: { path: string, message: string, line: number|null }|null, warnings: string[] }}
 */
export function loadRepoConfig(cwd = process.cwd(), deps = {}) {
  for (const rel of CONFIG_CANDIDATES) {
    const file = path.join(cwd, rel)
    if (!existsSync(file)) continue
    let parsed = null
    try {
      assertConfigFile(file, cwd)
      parsed = parseYaml(readFileSync(file, 'utf8'), { withLines: true })
      const { config, warnings } = normalizeConfig(parsed.data)
      for (const w of warnings) deps.logger?.warn?.(`git-dev-kb: ${rel} ${w}`)
      return { config, source: file, error: null, warnings }
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err)
      const line = parsed && err?.key ? parsed.lineOf(err.key) : null
      const message = line ? `第 ${line} 行：${raw}` : raw
      deps.logger?.warn?.(`git-dev-kb: ${rel} 配置无效，降级为内置默认：${message}`)
      return { config: {}, source: file, error: { path: file, message, line }, warnings: [] }
    }
  }
  return { config: {}, source: null, error: null, warnings: [] }
}
