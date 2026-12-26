/**
 * 插件入口：单行组合。导出 name / inject / Config / apply。
 * 所有注册经 ctx.effect，卸载自动撤销；服务缺失显式降级并写 WARN。
 *
 * 前向兼容（FR-DSH-11）：`engines.dsh` 不设版本上界，可运行性由 `host-probe` 的能力探测兜底——
 * 宿主升级后某个服务改签名或挪走时，只降级对应的一两个面，不整体崩掉。
 * @module lib/index
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { tools } from './tools.js'
import { createGate } from './gate/index.js'
import { mountCommands } from './commands/index.js'
import { mountPrompt } from './prompt/index.js'
import { recordGateDecision } from './events/index.js'
import { createObservability } from './observability/index.js'
import { assertHostFloor } from './host-floor.js'
import { KB_ROOT } from './kb-search.js'
import { setHostVersion } from './kb-version.js'
import { parseFrontmatter } from './yaml-mini.js'
import { loadEffectiveConfig } from './repo-config.js'
import { check } from './check/index.js'
import { live } from './live.js'
import { getService } from './ctx-get.js'
import { sessionCwd } from './cwd.js'
import { probeHost, setHostProbe, safeEffect, safeRegister } from './host-probe.js'
import { schemaState } from './config.js'
import { mountWebApi } from './web/mount.js'

export { Config } from './config.js'
export const name = 'dsh-plugin-git-dev-kb'
export const inject = ['tools', 'skills']

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SKILL_PATH = path.resolve(HERE, '..', 'skills', 'git-dev-kb.md')
/** Markdown 正文里注入的路径必须用正斜杠，Windows 反斜杠会破坏转义。 */
const KB_ROOT_POSIX = KB_ROOT.replaceAll('\\', '/')

/**
 * @param {any} ctx Cordis 上下文
 * @param {object} config 经 Config 校验后的配置
 */
export async function apply(ctx, config = {}) {
  const { version } = await assertHostFloor(ctx)
  setHostVersion(version)

  // 服务一律经 ctx.get 安全读取：未在 inject 声明的机会性服务（subprocess/jobs/settings/logger 等）
  // 直接属性访问会触发 Cordis inject 守卫（官方 postmortem 0001）。tools/skills 虽在 inject，统一走助手。
  const logger = getService(ctx, 'logger')
  const toolsSvc = getService(ctx, 'tools')
  const skillsSvc = getService(ctx, 'skills')
  const settingsSvc = getService(ctx, 'settings')
  // 本地可观测性（NFR-OBS-01/02/03）：只写用户目录自有数据；关闭时立即清理已有数据，零本地持久化。
  const obs = createObservability({ config: config.observability ?? {}, logger })
  obs.start()
  const host = { subprocess: getService(ctx, 'subprocess'), jobs: getService(ctx, 'jobs'), logger, config, observability: obs }

  // 能力探测（FR-DSH-11）：结果进 /gitkb-status，缺失面只降级、不阻断。
  const probe = probeHost(ctx)
  const schema = schemaState()
  setHostProbe({ ...probe, version, configSchema: schema })
  if (probe.missing.length) {
    logger?.info?.(`git-dev-kb: ${probe.text}；缺失面已降级，其余功能照常`)
    obs.recordException({ scope: 'host-probe', code: 'host-missing', message: probe.text })
  }
  if (schema.degraded) {
    obs.recordException({ scope: 'config-schema', code: 'GITKB_2001', message: 'schemastery 不可用或 API 变更，配置 Schema 已降级为空 schema' })
  }

  const effect = safeEffect(ctx)

  // 工具注册（零依赖原始 JSON Schema 形态）。
  // 注册期开关沿用挂载时值；挂载后经设置停用的，execute 包装层按 live() 即时拒绝（重新启用需重挂载）。
  if (toolsSvc?.register) {
    for (const tool of tools) {
      if (tool.name === 'gitkb_search' && live(config.search?.enabled) === false) continue
      if (tool.name === 'gitkb_check' && live(config.check?.enabled) === false) continue
      if (tool.name === 'gitkb_audit' && live(config.audit?.enabled) === false) continue
      const toggle = tool.name === 'gitkb_search' ? config.search?.enabled
        : tool.name === 'gitkb_check' ? config.check?.enabled
        : tool.name === 'gitkb_audit' ? config.audit?.enabled : undefined
      const wrapped = {
        ...tool,
        execute: (args, exec) => {
          if (toggle !== undefined && live(toggle) === false) {
            return { text: `git-dev-kb: ${tool.name} 已在设置中停用（重新启用需重挂载插件）。`, code: 'GITKB_6003', degraded: false }
          }
          return tool.execute(args, exec, host)
        },
      }
      effect(() => safeRegister(() => toolsSvc.register(wrapped), `工具 ${tool.name}`, logger), `git-dev-kb: tool ${tool.name}`)
    }
  } else {
    logger?.warn?.('git-dev-kb: ctx.tools 不可用，工具未注册；技能仍可引导文件检索兜底')
  }

  // 设置页策略（官方 settings 子系统）：volatile 字段自动投影成表单；
  // revision 乐观锁由设置服务自身执行，本插件不绕过。服务缺失时降级（CLI 无设置页）。
  if (typeof settingsSvc?.configure === 'function') {
    effect(() => safeRegister(() => settingsSvc.configure({ auto: true }), '设置页', logger), 'git-dev-kb: settings page')
  } else {
    logger?.info?.('git-dev-kb: ctx.settings 不可用，跳过设置页注册（配置仍可经 cordis.patch.yml 调整）')
  }

  // 技能注册：正文占位符替换为真实绝对路径。
  if (skillsSvc?.register) {
    try {
      const { data, body } = parseFrontmatter(readFileSync(SKILL_PATH, 'utf8'))
      effect(() => safeRegister(() => skillsSvc.register({
        name: data.name ?? 'git-dev-kb',
        description: data.description ?? 'Git/CI 规范检索与前置校验',
        whenToUse: data.whenToUse ?? '写 commit、开 PR、配 workflow 时',
        source: 'runtime',
        content: body.replaceAll('{{KB_ROOT}}', KB_ROOT_POSIX),
        resourceBase: { kind: 'directory', path: KB_ROOT },
      }), '技能注册', logger), 'git-dev-kb: register skill')
    } catch {
      logger?.warn?.('git-dev-kb: 技能文件缺失，技能未注册')
    }
  } else {
    logger?.warn?.('git-dev-kb: ctx.skills 不可用，技能未注册')
  }

  // 提交门禁（默认关闭）。waterfall 监听器在所有分支都必须调用 next() 委托。
  // 生效配置（用户 Profile + 仓库）按**本次调用的会话 cwd** 解析并做 5s 短缓存（桌面端 process.cwd() 是应用目录，
  // 且用户会改 .dsh/git-dev-kb.yml，不能只在 apply 时读一次）。
  if (typeof ctx.on === 'function') {
    const repoCache = new Map()
    const repoContext = (cwd) => {
      const hit = repoCache.get(cwd)
      if (hit && Date.now() - hit.at < 5000) return hit.value
      const value = loadEffectiveConfig(cwd, { logger })
      repoCache.set(cwd, { at: Date.now(), value })
      return value
    }
    const cwdOf = (exec) => sessionCwd(exec) ?? process.cwd()
    const gate = createGate(config.gate ?? {}, {
      logger,
      resolveConfig: (exec) => ({ ...(config.gate ?? {}), ...(repoContext(cwdOf(exec)).config.gate ?? {}) }),
      onDecision: (decision, agent) => {
        recordGateDecision(ctx, decision, agent).catch(() => {})
        try { obs.recordGate(decision) } catch { /* 可观测性失败不影响门禁 */ }
      },
      check: (target, content, exec) => check(target, content, { config: repoContext(cwdOf(exec)).config }),
    })
    effect(() => safeRegister(() => ctx.on('tools/pre-execute', gate), '提交门禁', logger), 'git-dev-kb: pre-execute gate')
  } else {
    logger?.warn?.('git-dev-kb: ctx.on 不可用，提交门禁未挂载')
  }

  mountCommands(ctx, config, obs)
  mountPrompt(ctx, config.prompt ?? {})
  // 客户端面板只读数据接口（可选 webServer 面）：缺失/签名变更时只降级，不影响工具、命令与门禁。
  // mountWebApi 自读 package.json 版本（宿主 version 仅用于下限诊断，不能充当插件版本）。
  mountWebApi(ctx, config, { obs, logger })
}
