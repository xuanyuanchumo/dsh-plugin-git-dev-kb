import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createGate } from '../../lib/gate/index.js'
import { detectWriteIntent } from '../../lib/gate/intent.js'

/** 构造一个 shell 工具调用。 */
const shell = (command) => ({ name: 'shell', arguments: { command } })

test('默认关闭：只委托 next，不做任何判定', async () => {
  let called = 0
  const gate = createGate({})
  const decision = await gate(shell('git commit -m "x"'), async () => { called++; return { kind: 'allow' } })
  assert.equal(called, 1)
  assert.deepEqual(decision, { kind: 'allow' })
})

test('开启后非写命令直接放行', async () => {
  let called = 0
  const gate = createGate({ enabled: true })
  await gate(shell('git status'), async () => { called++; return { kind: 'allow' } })
  assert.equal(called, 1)
})

test('合规 commit 委托默认决策', async () => {
  let called = 0
  const gate = createGate({ enabled: true })
  await gate(shell('git commit -m "fix(auth): 修复刷新"'), async () => { called++; return { kind: 'allow' } })
  assert.equal(called, 1)
})

test('违规 commit 返回 ask（交给宿主审批，不自行 deny）', async () => {
  let called = 0
  const gate = createGate({ enabled: true })
  const decision = await gate(shell('git commit -m "更新了代码。"'), async () => { called++; return { kind: 'allow' } })
  assert.equal(called, 0)
  assert.equal(decision.kind, 'ask')
  assert.match(decision.reason, /CC-001/)
  assert.ok(decision.displayReason.en && decision.displayReason.zh)
})

test('git push origin main 命中受保护分支 → ask', async () => {
  const gate = createGate({ enabled: true })
  const decision = await gate(shell('git push origin main'), async () => ({ kind: 'allow' }))
  assert.equal(decision.kind, 'ask')
  assert.match(decision.reason, /BR-004/)
})

test('校验抛异常：fail-open 默认放行', async () => {
  let called = 0
  const gate = createGate({ enabled: true }, { check: () => { throw new Error('boom') } })
  await gate(shell('git commit -m "x: y"'), async () => { called++; return { kind: 'allow' } })
  assert.equal(called, 1)
})

test('校验抛异常 + fail-closed → deny 且带结构化错误身份', async () => {
  const gate = createGate({ enabled: true, failMode: 'closed' }, { check: () => { throw new Error('boom') } })
  const decision = await gate(shell('git commit -m "x: y"'), async () => ({ kind: 'allow' }))
  assert.equal(decision.kind, 'deny')
  assert.equal(decision.info.name, 'GitDevKbGateError')
  assert.equal(decision.info.code, 'GITKB_6001')
})

test('校验超时按 failMode 处理', async () => {
  const slow = () => new Promise((r) => setTimeout(() => r({ ok: true, violations: [] }), 50))
  const gate = createGate({ enabled: true, failMode: 'closed', timeoutMs: 5 }, { check: slow })
  const decision = await gate(shell('git commit -m "x: y"'), async () => ({ kind: 'allow' }))
  assert.equal(decision.kind, 'deny')
})

test('minSeverity=warn 时 warn 级也进入审批', async () => {
  const gate = createGate({ enabled: true, minSeverity: 'warn' }, {
    check: () => ({ ok: true, violations: [{ rule_id: 'CC-005', severity: 'warn', message: 'm', fix_hint: 'f' }] }),
  })
  const decision = await gate(shell('git commit -m "x: y"'), async () => ({ kind: 'allow' }))
  assert.equal(decision.kind, 'ask')
})

test('决策回调只收到哈希，不含提交原文', async () => {
  const seen = []
  const gate = createGate({ enabled: true }, { onDecision: (d) => seen.push(d) })
  await gate(shell('git commit -m "fix(a): ok"'), async () => ({ kind: 'allow' }))
  assert.equal(seen.length, 1)
  assert.equal(seen[0].decision, 'pass')
  assert.equal(seen[0].contentHash.length, 16)
  assert.ok(!JSON.stringify(seen).includes('fix(a): ok'))
})

test('意图识别：拿不到待校验文本时返回 null', () => {
  assert.equal(detectWriteIntent(shell('git commit')), null)
  assert.equal(detectWriteIntent(shell('git push')), null)
  assert.equal(detectWriteIntent(shell('ls -la')), null)
})

test('意图识别：支持 -m= 与 --message 形态', () => {
  assert.equal(detectWriteIntent(shell('git commit -m"fix: a"')).content, 'fix: a')
  assert.equal(detectWriteIntent(shell('git commit --message="fix: b"')).content, 'fix: b')
})

test('意图识别：gh pr create 取 title + body', () => {
  const intent = detectWriteIntent(shell('gh pr create --title "feat(a): b" --body "## 测试说明"'))
  assert.equal(intent.target, 'pr')
  assert.match(intent.content, /feat\(a\): b/)
})

test('意图识别：git commit -F/--file 读取消息文件（只读）', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gitkb-intent-'))
  try {
    writeFileSync(path.join(dir, 'msg.txt'), 'fix(auth): 从文件读取的消息\n')
    const short = detectWriteIntent({ name: 'shell', arguments: { command: 'git commit -F msg.txt', cwd: dir } })
    assert.equal(short.target, 'commit')
    assert.match(short.content, /从文件读取的消息/)
    const long = detectWriteIntent({ name: 'shell', arguments: { command: 'git commit --file=msg.txt', cwd: dir } })
    assert.match(long.content, /从文件读取的消息/)
    // 桌面端 ToolExecutionInput 没有 cwd；从 SessionHeader.cwd 解析（与 resolveCwd 同一口径）。
    const viaSession = detectWriteIntent({
      name: 'shell',
      arguments: { command: 'git commit -F msg.txt' },
      agent: { session: { header: { cwd: dir } } },
    })
    assert.match(viaSession.content, /从文件读取的消息/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('门禁：git commit -F 的违规消息同样进入审批', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gitkb-intent-'))
  try {
    writeFileSync(path.join(dir, 'msg.txt'), '更新了代码。\n')
    const gate = createGate({ enabled: true })
    const decision = await gate({ name: 'shell', arguments: { command: 'git commit -F msg.txt', cwd: dir } }, async () => ({ kind: 'allow' }))
    assert.equal(decision.kind, 'ask')
    assert.match(decision.reason, /CC-001/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
