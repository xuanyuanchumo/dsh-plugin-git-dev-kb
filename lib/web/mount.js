/**
 * 把只读数据接口挂到宿主 webServer（可选能力）：缺失时跳过并保持其余功能不受影响。
 *
 * 关键兼容性（DSH/Cordis 生命周期）：插件入口不把 webServer 列为硬依赖（CLI/TUI/桌面非 Web
 * 配置没有该服务，硬依赖会让整插件不激活），也不在 apply 时只探测一次——`ctx.get` 对尚未
 * 激活的提供者返回 undefined。改用 `ctx.inject(['webServer'], cb)` 创建可选子 fiber：服务
 * 出现/重建时自动挂载，服务消失或插件卸载时自动注销路由并中止在途请求。
 * 路由注册失败（宿主 API 变更）只 WARN，不阻断插件激活。
 * @module lib/web/mount
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getService } from '../ctx-get.js'
import { safeEffect, safeRegister } from '../host-probe.js'
import { API_BASE } from './guard.js'
import { resolveGithubRepo } from './github.js'
import { createWebApi } from './routes.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..', '..')

function readPackageInfo(repoRoot) {
  try {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
    return {
      version: typeof pkg.version === 'string' ? pkg.version : '',
      repoUrl: typeof pkg.repository?.url === 'string' ? pkg.repository.url : '',
    }
  } catch {
    return { version: '', repoUrl: '' }
  }
}

/**
 * @param {any} ctx Cordis 上下文
 * @param {any} config 插件配置（取 config.ui）
 * @param {{ version: string, obs?: any, logger?: any, kbRoot?: string, repoRoot?: string,
 *   fetchImpl?: Function, sessionsRoot?: string, now?: () => number }} deps
 * @returns {boolean} 是否已挂载（或已登记等待 webServer 的可选子 fiber）
 */
export function mountWebApi(ctx, config, deps = {}) {
  const logger = deps.logger
  const repoRoot = deps.repoRoot ?? ROOT
  const uiConfig = config?.ui && typeof config.ui === 'object' ? config.ui : {}
  const pkg = readPackageInfo(repoRoot)
  const repo = resolveGithubRepo(pkg.repoUrl, uiConfig.repo)
  const pluginVersion = pkg.version || deps.version || '0.0.0'

  function attach(webServer, effectCtx) {
    const api = createWebApi({
      version: pluginVersion,
      repo,
      kbRoot: deps.kbRoot,
      repoRoot,
      uiConfig,
      obs: deps.obs,
      logger,
      fetchImpl: deps.fetchImpl,
      sessionsRoot: deps.sessionsRoot,
      now: deps.now,
    })
    const effect = safeEffect(effectCtx)
    effect(() => {
      const offRoute = safeRegister(() => webServer.register({
        kind: 'prefix',
        path: API_BASE,
        auth: 'anonymous',
        handler: api.handle,
      }), '客户端面板数据接口', logger)
      return () => {
        try { if (typeof offRoute === 'function') offRoute() } catch { /* 宿主已清理 */ }
        try { api.dispose() } catch { /* 幂等 */ }
      }
    }, 'git-dev-kb: web api')
  }

  // 1) 已激活（离线假 harness 或服务先于插件就绪）：直接挂载。
  const ready = getService(ctx, 'webServer')
  if (ready && typeof ready.register === 'function') {
    attach(ready, ctx)
    return true
  }
  // 2) 真实 Cordis：webServer 尚未激活或稍后才出现，用可选子 fiber 等待/跟随生命周期。
  if (typeof ctx?.inject === 'function') {
    try {
      ctx.inject(['webServer'], (webCtx) => {
        const webServer = getService(webCtx, 'webServer')
        if (!webServer || typeof webServer.register !== 'function') return
        attach(webServer, webCtx)
      })
      return true
    } catch (err) {
      logger?.warn?.(`git-dev-kb: 客户端面板数据接口挂载失败（宿主 inject API 变更）：${err instanceof Error ? err.message : String(err)}`)
      return false
    }
  }
  logger?.info?.('git-dev-kb: ctx.webServer 不可用，客户端面板数据接口未挂载（工具/命令不受影响）')
  return false
}
