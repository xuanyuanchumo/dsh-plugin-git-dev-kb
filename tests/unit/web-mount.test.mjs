import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { mountWebApi } from '../../lib/web/mount.js'

function fakeWebServer() {
  const calls = []
  let off = 0
  return {
    calls,
    register(route) {
      calls.push(route)
      let disposed = false
      return () => { if (!disposed) { disposed = true; off++ } }
    },
    get off() { return off },
  }
}

test('mountWebApi：webServer 未就绪时经 ctx.inject 可选子 fiber 等待，并在服务出现时挂载', () => {
  const webServer = fakeWebServer()
  let injectedDeps = null
  let injectedCb = null
  let cleanups = []
  const rootCtx = {
    get() { return undefined },
    inject(deps, cb) { injectedDeps = deps; injectedCb = cb; return {} },
    effect() {},
  }
  const ok = mountWebApi(rootCtx, { ui: { enabled: true } }, { version: 'host-9.9.9', logger: { info() {}, warn() {} } })
  assert.equal(ok, true)
  assert.deepEqual(injectedDeps, ['webServer'])
  assert.equal(typeof injectedCb, 'function')
  assert.equal(webServer.calls.length, 0, '服务未出现前不应注册路由')

  const childCtx = {
    get(name) { return name === 'webServer' ? webServer : undefined },
    effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') cleanups.push(cleanup) },
  }
  injectedCb(childCtx)
  assert.equal(webServer.calls.length, 1)
  const route = webServer.calls[0]
  assert.equal(route.kind, 'prefix')
  assert.equal(route.path, '/api/git-dev-kb')
  assert.equal(route.auth, 'anonymous')
  assert.equal(typeof route.handler, 'function')
  assert.equal(cleanups.length, 1)
  cleanups[0]()
  assert.equal(webServer.off, 1, '子 fiber 清理应注销路由')
})

test('mountWebApi：webServer 已就绪时立即注册，版本取插件 package.json 而非宿主版本', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'gitkb-web-mount-'))
  try {
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
      version: '1.2.3',
      repository: { url: 'https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb' },
    }))
    const webServer = fakeWebServer()
    let cleanups = []
    const ctx = {
      get(name) { return name === 'webServer' ? webServer : undefined },
      effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') cleanups.push(cleanup) },
    }
    const ok = mountWebApi(ctx, { ui: { enabled: true } }, {
      version: '0.0.0-host',
      repoRoot: dir,
      logger: { info() {}, warn() {} },
    })
    assert.equal(ok, true)
    assert.equal(webServer.calls.length, 1)
    assert.equal(webServer.calls[0].auth, 'anonymous')
    const res = await new Promise((resolve) => {
      const state = { status: 0, body: null }
      const req = { method: 'GET', url: '/api/git-dev-kb/overview', headers: { host: '127.0.0.1:3197' }, socket: { remoteAddress: '127.0.0.1' } }
      const out = {
        statusCode: 200,
        headers: {},
        setHeader(k, v) { this.headers[k.toLowerCase()] = v },
        writeHead(status, headers) { this.statusCode = status; Object.assign(this.headers, headers ?? {}) },
        end(buf) { state.status = this.statusCode; state.body = JSON.parse(Buffer.from(buf).toString('utf8')); resolve(state) },
      }
      webServer.calls[0].handler(req, out)
    })
    assert.equal(res.status, 200)
    assert.equal(res.body.data.version, '1.2.3')
    assert.equal(res.body.data.github.repo, 'xuanyuanchumo/dsh-plugin-git-dev-kb')
    for (const cleanup of cleanups) cleanup()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('mountWebApi：缺失 webServer 且无 ctx.inject 时安全降级返回 false', () => {
  let logged = ''
  const ctx = { get() { return undefined }, effect(fn) { return fn() } }
  const ok = mountWebApi(ctx, {}, { logger: { info(m) { logged = m }, warn() {} } })
  assert.equal(ok, false)
  assert.match(logged, /webServer/)
})
