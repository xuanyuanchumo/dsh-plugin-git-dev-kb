// 宿主兼容矩阵（FR-DSH-11）：engines.dsh 不设上界之后，
// 「宿主升级后还能不能跑」必须由能力探测与逐面降级回答，而不是由版本号预言。
// 本用例在假 harness 上系统性拆掉每一个宿主能力，断言 apply() 不抛、可用的面照常注册、
// 缺失的面只降级并告警 —— 这是「未来宿主更新后不需要马上发版本」的证据链。
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { registerHooks } from 'node:module'

const SCHEMA_STUB = `
const chain = () => { const f = () => f; f.default = () => f; f.volatile = () => f; f.description = () => f; return f }
const Schema = { object: chain, boolean: chain, number: chain, string: chain, union: chain, array: chain }
export default Schema
`
const DSH_SESSION_STUB = `
export function appendPluginRecord(session, type, data) {
  if (!session || typeof session.append !== 'function') throw new Error('no session')
  session.append(type, data, { ignorable: true })
  return 1
}
export function pluginRecordOf(e) { return e && e.ignorable === true ? e : undefined }
`
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@deepseek-ai/schemastery') {
      return { url: 'data:text/javascript,' + encodeURIComponent(SCHEMA_STUB), shortCircuit: true }
    }
    if (specifier === '@deepseek-ai/dsh-session') {
      return { url: 'data:text/javascript,' + encodeURIComponent(DSH_SESSION_STUB), shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
// 测试隔离：可观测数据只写系统临时目录，不触碰真实用户目录（NFR-OBS-03）。
process.env.GITKB_HOME = mkdtempSync(join(tmpdir(), 'gitkb-host-matrix-home-'))

const { apply } = await import('../../lib/index.js')
const { probeHost, readHostProbe } = await import('../../lib/host-probe.js')
const { schemaState } = await import('../../lib/config.js')

const TOOL_NAMES = ['gitkb_search', 'gitkb_read', 'gitkb_check', 'gitkb_repo_scan', 'gitkb_audit', 'gitkb_template', 'gitkb_generate', 'gitkb_feedback']

/** 假 harness：默认提供全部能力；overrides 用来逐项拆除。 */
function makeCtx(overrides = {}) {
  const reg = { tools: {}, skills: [], commands: [], sections: [], listeners: {}, settings: 0, warns: [], webRoutes: [], webUnregistered: 0 }
  const ctx = {
    hostVersion: '0.2.2-rc.1',
    logger: { info: () => {}, warn: (m) => reg.warns.push(String(m)) },
    tools: { register: (def) => { reg.tools[def.name] = def; return () => {} } },
    skills: { register: (def) => { reg.skills.push(def); return () => {} } },
    commands: { register: (def) => { reg.commands.push(def); return () => {} } },
    systemPrompt: { section: (s) => { reg.sections.push(s); return () => {} } },
    settings: { configure: () => { reg.settings++; return () => {} } },
    on: (event, fn) => { reg.listeners[event] = fn; return () => {} },
    effect: (fn) => fn(),
    subprocess: { spawn: () => ({}) },
    jobs: { schedule: () => ({}) },
    webServer: {
      register: (def) => {
        reg.webRoutes.push(def)
        return () => { reg.webUnregistered++ }
      },
    },
    ...overrides,
  }
  ctx.get = overrides.get ?? ((name) => ctx[name])
  return { ctx, reg }
}

test('能力探测：完整宿主 → 11/11 无缺失', () => {
  const { ctx } = makeCtx()
  const probe = probeHost(ctx)
  assert.deepEqual(probe.missing, [])
  assert.equal(probe.available, 11)
  assert.equal(probe.total, 11)
  assert.equal(probe.text, 'caps=11/11')
  assert.equal(schemaState().degraded, false)
})

test('完整宿主：apply 注册八工具/十命令/技能/提示段/设置页/门禁/面板路由，并把探测写进状态', async () => {
  const { ctx, reg } = makeCtx()
  await apply(ctx, {})
  assert.ok(TOOL_NAMES.every((n) => reg.tools[n]), '八工具注册齐全')
  assert.equal(reg.commands.length, 10)
  assert.equal(reg.skills.length, 1)
  assert.ok(reg.sections.some((s) => s.name === 'git-dev-kb:hard-rules'))
  assert.equal(reg.settings, 1)
  assert.equal(typeof reg.listeners['tools/pre-execute'], 'function')
  assert.equal(reg.webRoutes.length, 1, '注册一个客户端面板只读路由前缀')
  assert.equal(reg.webRoutes[0].kind, 'prefix')
  assert.equal(reg.webRoutes[0].path, '/api/git-dev-kb')
  assert.equal(reg.webRoutes[0].auth, 'anonymous')
  assert.equal(typeof reg.webRoutes[0].handler, 'function')
  const probe = readHostProbe()
  assert.ok(probe && probe.version === '0.2.2-rc.1' && probe.missing.length === 0)
})

test('/gitkb-status 暴露宿主与能力：host=… caps=…', async () => {
  const { ctx, reg } = makeCtx()
  await apply(ctx, {})
  const status = reg.commands.find((c) => c.name === 'gitkb-status')
  assert.ok(status, '存在 gitkb-status 命令')
  const out = await status.handler({ rawInput: '', cwd: root })
  assert.match(out.text, /host=0\.2\.2-rc\.1 caps=11\/11/)
})

test('webServer 缺失：仅降级面板路由，工具/命令照常挂载且不抛', async () => {
  const { ctx, reg } = makeCtx({ webServer: undefined })
  await apply(ctx, {})
  assert.ok(TOOL_NAMES.every((n) => reg.tools[n]))
  assert.equal(reg.commands.length, 10)
  assert.equal(reg.webRoutes.length, 0)
  const probe = readHostProbe()
  assert.ok(probe.missing.includes('webServer'))
  assert.equal(probe.available, 10)
})

test('webServer.register 改签名抛错：单点 WARN，其余面不受影响', async () => {
  const { ctx, reg } = makeCtx({
    webServer: { register: () => { throw new TypeError('register is not a function') } },
  })
  await apply(ctx, {})
  assert.ok(TOOL_NAMES.every((n) => reg.tools[n]))
  assert.equal(reg.commands.length, 10)
  assert.ok(reg.warns.some((w) => w.includes('客户端面板数据接口') && w.includes('注册失败')))
})

test('最小宿主（只有 get/effect）：apply 不抛，只降级，不注册任何面', async () => {
  const ctx = { get: () => undefined, effect: (fn) => fn() }
  await apply(ctx, {})
  const probe = readHostProbe()
  assert.ok(probe.missing.includes('tools'))
  assert.ok(probe.missing.includes('skills'))
  assert.ok(probe.missing.includes('commands'))
  assert.ok(probe.missing.includes('systemPrompt'))
  assert.ok(probe.missing.includes('settings'))
  assert.ok(probe.missing.includes('logger'))
  assert.equal(probe.available, 1) // 只剩 ctx.effect
})

test('没有 ctx.effect：兜底立即注册一次，工具仍可用', async () => {
  const { ctx, reg } = makeCtx({ effect: undefined })
  await apply(ctx, {})
  assert.ok(TOOL_NAMES.every((n) => reg.tools[n]), '无生命周期仍完成注册')
  assert.equal(reg.commands.length, 10)
  assert.ok(readHostProbe().missing.includes('effect'))
})

test('ctx.get 对某个服务抛错：按缺失处理，不拖垮挂载', async () => {
  const { ctx, reg } = makeCtx({
    get: (name) => {
      if (name === 'tools') throw new Error('boom')
      return ctx[name]
    },
  })
  await apply(ctx, {})
  assert.equal(Object.keys(reg.tools).length, 0)
  assert.equal(reg.commands.length, 10, '其余面照常挂载')
  assert.ok(reg.warns.some((w) => w.includes('ctx.tools 不可用')))
  assert.ok(readHostProbe().missing.includes('tools'))
})

test('注册点改签名（register 抛错）：单点 WARN，命令与技能不受影响', async () => {
  const { ctx, reg } = makeCtx({
    tools: { register: () => { throw new TypeError('register is not a function') } },
  })
  await apply(ctx, {})
  assert.equal(Object.keys(reg.tools).length, 0)
  assert.equal(reg.commands.length, 10)
  assert.equal(reg.skills.length, 1)
  const failed = reg.warns.filter((w) => w.includes('注册失败（宿主 API 可能已变更）'))
  assert.equal(failed.length, 8, `八次工具注册失败都应单独告警，实际 ${failed.length}`)
})

test('低于宿主下限：apply 拒绝激活（GITKB_HOST_FLOOR）', async () => {
  const { ctx } = makeCtx({ hostVersion: '0.2.1' })
  await assert.rejects(apply(ctx, {}), (err) => /GITKB_HOST_FLOOR/.test(String(err?.code ?? err)))
})

test('未知宿主版本：放行（不把「测不到」当成「不兼容」）', async () => {
  const { ctx, reg } = makeCtx({ hostVersion: undefined })
  delete ctx.hostVersion
  await apply(ctx, {})
  assert.equal(reg.commands.length, 10)
  assert.equal(readHostProbe().version, null)
})
