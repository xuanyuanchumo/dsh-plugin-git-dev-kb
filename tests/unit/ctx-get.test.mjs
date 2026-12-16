import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { getService } from '../../lib/ctx-get.js'

// 可观测性测试隔离（NFR-OBS）：apply 的裁剪/清理只作用于临时 home。
process.env.GITKB_HOME = path.join(tmpdir(), `gitkb-ctx-get-home-${process.pid}`)

// schemastery 是可选 peer：离线桩接，使 lib/index.js 可导入（与 smoke 同范式）。
const SCHEMA_STUB = `
const chain = () => { const f = () => f; f.default = () => f; f.volatile = () => f; f.description = () => f; return f }
const Schema = { object: chain, boolean: chain, number: chain, string: chain, union: chain, array: chain }
export default Schema
`
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@deepseek-ai/schemastery') {
      return { url: 'data:text/javascript,' + encodeURIComponent(SCHEMA_STUB), shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})

test('getService：优先 ctx.get，缺失/非活跃安全返回 undefined', () => {
  const svc = { register: () => {} }
  assert.equal(getService({ get: (n) => (n === 'tools' ? svc : undefined) }, 'tools'), svc)
  assert.equal(getService({ get: () => undefined }, 'jobs'), undefined)
  assert.equal(getService({ get: () => { throw new Error('inactive') } }, 'jobs'), undefined)
  assert.equal(getService(null, 'tools'), undefined)
  assert.equal(getService({}, 'tools'), undefined)
})

test('getService：无 get 的假 harness 回退直接属性读取', () => {
  const logger = { warn: () => {} }
  assert.equal(getService({ logger }, 'logger'), logger)
})

test('getService：直接属性访问触发守卫时不抛（try/catch 兜底）', () => {
  const guarded = new Proxy({}, { get() { throw new Error('cannot get property "x" without inject') } })
  assert.equal(getService(guarded, 'x'), undefined)
})

// 回归（官方 postmortem 0001）：模拟真实 Cordis inject 守卫——
// 未在 inject 声明的服务直接属性访问抛错，但 ctx.get 拓扑无关查找可用。
// 修复前 apply 第一行 assertHostFloor→ctx.hostVersion 即崩溃；修复后全程经 ctx.get。
function guardCtx(services, injected) {
  const base = {
    ...services,
    get: (name) => services[name],
    effect: (fn) => fn(),
    on: () => () => {},
  }
  return new Proxy(base, {
    get(t, prop) {
      if (typeof prop !== 'string') return t[prop]
      if (prop === 'get' || prop === 'effect' || prop === 'on') return t[prop]
      if (injected.includes(prop)) return t[prop]
      if (prop in services) throw new Error(`cannot get property "${prop}" without inject`)
      return t[prop]
    },
  })
}

test('apply 在 inject 守卫宿主下经 ctx.get 完成挂载（hostVersion 不再崩溃）', async () => {
  const { apply } = await import('../../lib/index.js')
  const reg = { tools: {}, skills: [], commands: [], sections: [], settings: 0 }
  const services = {
    hostVersion: '0.2.3-alpha.2',
    logger: { info: () => {}, warn: () => {} },
    tools: { register: (d) => { reg.tools[d.name] = d; return () => {} } },
    skills: { register: (d) => { reg.skills.push(d); return () => {} } },
    commands: { register: (d) => { reg.commands.push(d); return () => {} } },
    systemPrompt: { section: (s) => { reg.sections.push(s); return () => {} } },
    settings: { configure: () => { reg.settings++; return () => {} } },
  }
  const ctx = guardCtx(services, ['tools', 'skills'])
  await apply(ctx, {})
  assert.ok(reg.tools.gitkb_search, '工具经 ctx.get 注册成功')
  assert.equal(Object.keys(reg.tools).length, 8)
  assert.equal(reg.skills.length, 1)
  assert.equal(reg.commands.length, 10)
  assert.equal(reg.settings, 1)
})
