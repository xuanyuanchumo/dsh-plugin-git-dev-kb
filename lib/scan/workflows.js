/**
 * 只读 workflow 元数据采集：列目录与提取 on.push / on.pull_request 触发分支。
 * 路径边界：`.github/workflows` 及其文件若为符号链接、真实路径越出仓库根或超过 512 KiB，
 * 一律跳过，避免仓库内容诱导插件读取仓库外文件（安全冗余）。
 * @module lib/scan/workflows
 */

import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { parseYaml } from '../yaml-mini.js'
import { isInsideRoot } from '../path-boundary.js'

const MAX_WORKFLOW_FILE_BYTES = 512 * 1024
const MAX_WORKFLOW_FILES = 20

/** 列出 `.github/workflows/*.ya?ml`；目录不存在/不可读/符号链接/越界时返回 []。 */
export function listWorkflowFiles(cwd) {
  const dir = path.join(cwd, '.github', 'workflows')
  let st
  try {
    st = lstatSync(dir)
  } catch {
    return []
  }
  if (st.isSymbolicLink() || !st.isDirectory()) return []
  if (!isInsideRoot(cwd, dir)) return []
  try {
    return readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort()
  } catch {
    return []
  }
}

/** 从 workflow 的 on.push / on.pull_request 提取触发分支（只读，最多 20 个文件）。 */
export function readWorkflowBranches(cwd, files) {
  const out = new Set()
  for (const file of files.slice(0, MAX_WORKFLOW_FILES)) {
    try {
      const full = path.join(cwd, '.github', 'workflows', file)
      if (!isInsideRoot(cwd, full)) continue
      const st = lstatSync(full)
      if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_WORKFLOW_FILE_BYTES) continue
      const doc = parseYaml(readFileSync(full, 'utf8'))
      const on = doc?.on
      if (!on || typeof on !== 'object') continue
      for (const event of ['push', 'pull_request', 'pull_request_target']) {
        const branches = on[event]?.branches
        if (Array.isArray(branches)) for (const b of branches) out.add(String(b))
      }
    } catch {
      // 单个 workflow 解析失败不影响整体扫描
    }
  }
  return [...out]
}
