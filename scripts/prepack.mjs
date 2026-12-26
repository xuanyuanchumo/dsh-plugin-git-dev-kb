#!/usr/bin/env node
/**
 * prepack 守卫（借鉴 dsh-ops）：仅当源仓检出（存在 rebuild-index 脚本）时才重建索引；
 * 安装态 tarball 无脚本则跳过，避免 npm install 触发构建失败。零第三方依赖。
 */
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const rebuild = path.join(ROOT, 'scripts', 'rebuild-index.mjs')
if (!existsSync(rebuild)) {
  console.log('prepack: 安装态（无 rebuild-index），跳过重建。')
  process.exit(0)
}
execFileSync(process.execPath, [rebuild], { stdio: 'inherit', cwd: ROOT })
const buildClient = path.join(ROOT, 'scripts', 'build-client.mjs')
if (existsSync(buildClient)) {
  execFileSync(process.execPath, [buildClient], { stdio: 'inherit', cwd: ROOT })
}
