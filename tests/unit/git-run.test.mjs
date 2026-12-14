import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runGit, resetGitWarnState, GIT_TIMEOUT_MS, GIT_MAX_BYTES } from '../../lib/git-run.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

test('runGit 无宿主服务时降级 child_process 且只读成功', async () => {
  resetGitWarnState()
  const warns = []
  const r = await runGit(['git', 'rev-parse', '--is-inside-work-tree'], { cwd: ROOT, host: { logger: { warn: (m) => warns.push(m) } } })
  assert.equal(r.ok, true)
  assert.equal(r.via, 'child_process')
  assert.equal(r.text.trim(), 'true')
  assert.equal(warns.length, 1, '降级 WARN 只打一次')
  assert.match(warns[0], /FR-HOST-08/)
})

test('runGit 经宿主 subprocess：exitCode 只在 done 结算值里也认', async () => {
  const spec = []
  const host = {
    subprocess: {
      spawn: (s) => {
        spec.push(s)
        return { done: Promise.resolve({ exitCode: 0 }), collected: { stdout: { readFrom: () => ({ text: 'ok\n' }) } } }
      },
    },
  }
  const r = await runGit(['git', 'status'], { cwd: ROOT, host, maxBytes: 1024 })
  assert.equal(r.ok, true)
  assert.equal(r.text, 'ok\n')
  assert.equal(r.via, 'subprocess')
  assert.deepEqual(spec[0].argv, ['git', 'status'])
  assert.equal(spec[0].stdio.stdin, 'ignore')
  assert.equal(typeof spec[0].graceMs, 'number')
})

test('runGit 非零退出码判失败，且不二次降级', async () => {
  let calls = 0
  const host = {
    subprocess: {
      spawn: () => {
        calls += 1
        return {
          done: Promise.resolve({ exitCode: 128 }),
          collected: {
            stdout: { readFrom: () => ({ text: '' }) },
            stderr: { readFrom: () => ({ text: 'fatal: not a repo' }) },
          },
        }
      },
    },
  }
  const r = await runGit(['git', 'rev-parse', 'HEAD'], { cwd: ROOT, host })
  assert.equal(r.ok, false)
  assert.equal(r.code, 128)
  assert.match(r.error, /not a repo/)
  assert.equal(calls, 1)
})

test('runGit 宿主 spawn 抛错时返回结构化失败而不抛异常', async () => {
  const host = { subprocess: { spawn: () => { throw new Error('boom') } } }
  const r = await runGit(['git', 'status'], { cwd: ROOT, host })
  assert.equal(r.ok, false)
  assert.equal(r.via, 'subprocess')
  assert.match(r.error, /boom/)
})

test('runGit 空 argv 直接失败；常量可用', async () => {
  const r = await runGit([], { cwd: ROOT })
  assert.equal(r.ok, false)
  assert.equal(r.via, 'none')
  assert.ok(GIT_TIMEOUT_MS > 0 && GIT_MAX_BYTES > 0)
})
