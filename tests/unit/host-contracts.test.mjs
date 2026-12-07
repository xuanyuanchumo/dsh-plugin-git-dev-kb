import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { live } from '../../lib/live.js'
import { EVENT_TYPES, contentHash, recordGateDecision, recordCheckResult, recordFeedback } from '../../lib/events/index.js'
import { createGate } from '../../lib/gate/index.js'
import { scanRepo } from '../../lib/scan/repo.js'
import { loadRepoConfig } from '../../lib/repo-config.js'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

// dsh-session 可选 peer：离线桩接 appendPluginRecord，模拟宿主写 ignorable:true 的 plugin: 记录。
const DSH_SESSION_STUB = `
export function appendPluginRecord(session, type, data) {
  if (!session || typeof session.append !== 'function') throw new Error('no session')
  session.append(type, data, { ignorable: true })
  return 1
}
`
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@deepseek-ai/dsh-session') {
      return { url: 'data:text/javascript,' + encodeURIComponent(DSH_SESSION_STUB), shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})

const shell = (command) => ({ name: 'shell', arguments: { command } })

test('live()：volatile 引用取当前值，普通值原样', () => {
  let v = 1
  assert.equal(live({ get: () => v }), 1)
  v = 2
  assert.equal(live({ get: () => v }), 2)
  assert.equal(live(false), false)
  assert.equal(live(undefined), undefined)
  assert.equal(live('x'), 'x')
})

test('事件：appendPluginRecord 官方接缝（plugin: 类型 + ignorable + JSON data）', async () => {
  const seen = []
  const agent = { session: { append: (type, data, opts) => seen.push({ type, data, ignorable: opts?.ignorable === true }) } }
  await recordGateDecision({}, { target: 'commit', decision: 'ask', ruleIds: ['CC-001'], severityMax: 'error', contentHash: 'abcd' }, agent)
  await recordCheckResult(agent, { target: 'commit', ok: false, ruleIds: ['CC-001'], content: 'secret-text' })
  await recordFeedback(agent, { kind: 'outdated', entryId: 'builtin/flows/gitflow', note: 'n'.repeat(600) })
  assert.deepEqual(seen.map((s) => s.type), [EVENT_TYPES.gateDecision, EVENT_TYPES.checkResult, EVENT_TYPES.feedback])
  for (const s of seen) {
    assert.ok(s.type.startsWith('plugin:git-dev-kb/'), '记录类型必须在 plugin: 命名空间')
    assert.equal(s.ignorable, true, '记录必须 ignorable，否则破坏会话历史加载')
    assert.doesNotThrow(() => JSON.stringify(s.data))
  }
  assert.ok(!JSON.stringify(seen).includes('secret-text'))
  assert.equal(seen[1].data.contentHash, contentHash('secret-text'))
  assert.equal(seen[2].data.note.length, 500)
})

test('事件：agent 缺失/已 dispose 时降级不抛异常', async () => {
  await assert.doesNotReject(() => recordGateDecision({}, { decision: 'pass', ruleIds: [] }))
  await assert.doesNotReject(() => recordCheckResult(undefined, { target: 'commit', ok: true }))
  const disposed = { session: { append: () => { throw new Error('disposed') } } }
  assert.equal(await recordFeedback(disposed, { kind: 'other' }), false)
})

test('门禁：targets 白名单外的命令类型直接放行（FR-HOST-04）', async () => {
  const gate = createGate({ enabled: true, targets: ['pr'] })
  let called = 0
  await gate(shell('git commit -m "更新了代码。"'), async () => { called++; return { kind: 'allow' } })
  assert.equal(called, 1)
})

test('门禁：volatile enabled 经 live() 每次判定取值（FR-HOST-11）', async () => {
  let flag = false
  const gate = createGate({ enabled: { get: () => flag } })
  let called = 0
  const next = async () => { called++; return { kind: 'allow' } }
  await gate(shell('git commit -m "bad"'), next)
  flag = true
  const d = await gate(shell('git commit -m "更新了代码。"'), next)
  assert.equal(d.kind, 'ask')
})

test('门禁：决策回调收到 agent（会话事件接缝）', async () => {
  const seen = []
  const agent = { id: 's1' }
  const gate = createGate({ enabled: true }, { onDecision: (d, a) => seen.push({ d, a }) })
  await gate({ ...shell('git commit -m "fix(a): ok"'), agent }, async () => ({ kind: 'allow' }))
  assert.equal(seen.length, 1)
  assert.equal(seen[0].a, agent)
})

test('scan：优先 ctx.subprocess，显式 argv 不经 shell（FR-HOST-08）', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gitkb-sub-'))
  try {
    mkdirSync(path.join(dir, '.git'))
    writeFileSync(path.join(dir, '.git', 'HEAD'), 'ref: refs/heads/main\n')
    mkdirSync(path.join(dir, '.git', 'refs', 'heads'), { recursive: true })
    writeFileSync(path.join(dir, '.git', 'refs', 'heads', 'main'), 'x\n')
    let spec = null
    const subprocess = {
      spawn: (s) => {
        spec = s
        return { done: Promise.resolve({ exitCode: 0 }), collected: { stdout: { readFrom: () => ({ text: 'feat: a\n' }) } } }
      },
    }
    const res = await scanRepo({ cwd: dir, subprocess })
    assert.deepEqual(spec.argv, ['git', 'log', '-n', '50', '--pretty=%s'])
    assert.equal(spec.stdio.stdin, 'ignore')
    assert.deepEqual(res.recentCommits, ['feat: a'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('scan：subprocess 缺失降级 child_process 并 WARN（FR-HOST-08）', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gitkb-fb-'))
  try {
    mkdirSync(path.join(dir, '.git'))
    writeFileSync(path.join(dir, '.git', 'HEAD'), 'ref: refs/heads/main\n')
    const warns = []
    const res = await scanRepo({ cwd: dir, logger: { warn: (m) => warns.push(m) } })
    assert.ok(res.ok)
    assert.ok(warns.some((w) => w.includes('subprocess')))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('repo-config：gate.targets 白名单校验', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gitkb-cfg-'))
  try {
    mkdirSync(path.join(dir, '.dsh'))
    writeFileSync(path.join(dir, '.dsh', 'git-dev-kb.yml'), 'gate:\n  targets:\n    - commit\n    - pr\n')
    const { config, error } = loadRepoConfig(dir)
    assert.ok(!error)
    assert.deepEqual(config.gate.targets, ['commit', 'pr'])
    writeFileSync(path.join(dir, '.dsh', 'git-dev-kb.yml'), 'gate:\n  targets:\n    - deploy\n')
    const bad = loadRepoConfig(dir)
    assert.ok(bad.error || bad.warnings.length)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
