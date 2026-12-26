import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { tools } from '../../lib/tools.js'
import { MAX_CHECK_CONTENT_BYTES, MAX_FEEDBACK_NOTE_CHARS, MAX_QUERY_CHARS } from '../../lib/input-limits.js'
import { createObservability } from '../../lib/observability/index.js'
import { mountCommands } from '../../lib/commands/index.js'

const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]))

function withObs(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'gitkb-limits-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return { dir, obs: createObservability({ dir, now: () => Date.UTC(2026, 11, 26, 10, 0, 0) }) }
}

test('输入边界：gitkb_search 拒绝超长 query 并记录 GITKB_4003', async (t) => {
  const { obs } = withObs(t)
  const res = await byName.gitkb_search.execute({ query: 'a'.repeat(MAX_QUERY_CHARS + 1) }, {}, { observability: obs })
  assert.equal(res.code, 'GITKB_4003')
  const stats = obs.readStats()
  assert.equal(stats.invalidArgs, 1)
  assert.equal(stats.searches, 0)
  assert.equal(stats.exceptions, 1)
})

test('输入边界：gitkb_check 拒绝超大正文与非法 target，空内容同样计入非法参数', async (t) => {
  const { obs } = withObs(t)
  const big = await byName.gitkb_check.execute({ target: 'commit', content: 'x'.repeat(MAX_CHECK_CONTENT_BYTES + 1) }, {}, { observability: obs })
  assert.equal(big.code, 'GITKB_4003')
  const badTarget = await byName.gitkb_check.execute({ target: 'unknown', content: 'abc' }, {}, { observability: obs })
  assert.equal(badTarget.code, 'GITKB_4002')
  const empty = await byName.gitkb_check.execute({ target: 'commit', content: '   ' }, {}, { observability: obs })
  assert.equal(empty.code, 'GITKB_4002')
  const stats = obs.readStats()
  assert.equal(stats.invalidArgs, 3)
  assert.equal(stats.checks, 0)
})

test('输入边界：gitkb_feedback 校验 entry_id/note 类型与说明长度', async (t) => {
  const { obs } = withObs(t)
  const badId = await byName.gitkb_feedback.execute({ kind: 'other', entry_id: 123 }, {}, { observability: obs })
  assert.equal(badId.code, 'GITKB_4002')
  const badNote = await byName.gitkb_feedback.execute({ kind: 'other', note: 42 }, {}, { observability: obs })
  assert.equal(badNote.code, 'GITKB_4002')
  const longNote = await byName.gitkb_feedback.execute({ kind: 'other', note: 'x'.repeat(MAX_FEEDBACK_NOTE_CHARS + 1) }, {}, { observability: obs })
  assert.equal(longNote.code, 'GITKB_4003')
  const stats = obs.readStats()
  assert.equal(stats.invalidArgs, 3)
  const ok = await byName.gitkb_feedback.execute({ kind: 'other', note: 'ok' }, {}, { observability: obs })
  assert.equal(ok.ok, true)
})

test('输入边界：gitkb_generate 拒绝未知 kind/variant 并记录非法参数', async (t) => {
  const { obs } = withObs(t)
  const badKind = await byName.gitkb_generate.execute({ kind: 'unknown' }, {}, { observability: obs })
  assert.equal(badKind.code, 'GITKB_4002')
  const badVariant = await byName.gitkb_generate.execute({ kind: 'workflow', variant: 'nope' }, {}, { observability: obs })
  assert.equal(badVariant.code, 'GITKB_4002')
  const stats = obs.readStats()
  assert.equal(stats.invalidArgs, 2)
})

test('配置降级：gitkb_generate 遇到损坏配置时记录 exception(scope=config) 并在文本中告警', async (t) => {
  const { dir, obs } = withObs(t)
  const repo = mkdtempSync(path.join(tmpdir(), 'gitkb-cfgbad-'))
  t.after(() => rmSync(repo, { recursive: true, force: true }))
  mkdirSync(path.join(repo, '.git', 'refs', 'heads'), { recursive: true })
  writeFileSync(path.join(repo, '.git', 'HEAD'), 'ref: refs/heads/main\n', 'utf8')
  mkdirSync(path.join(repo, '.dsh'))
  writeFileSync(path.join(repo, '.dsh', 'git-dev-kb.yml'), 'flow: [bad\n', 'utf8')
  const res = await byName.gitkb_generate.execute({ kind: 'workflow', variant: 'ci', cwd: repo }, {}, { observability: obs })
  assert.equal(res.ok, true)
  assert.match(res.text, /配置无效，已降级可用层/)
  const stats = obs.readStats()
  assert.equal(stats.exceptions, 1)
  assert.equal(stats.degraded, 1)
  const logFile = readdirSync(dir).find((n) => n.startsWith('events-'))
  const events = readFileSync(path.join(dir, logFile), 'utf8').trim().split('\n').map((line) => JSON.parse(line))
  assert.ok(events.some((e) => e.type === 'exception' && e.scope === 'config' && e.code === 'GITKB_2001'))
})

test('命令输入边界：空/非法/超长参数计入 invalidArgs，未知子命令报错且不改文件', async (t) => {
  const { obs } = withObs(t)
  const defs = []
  const ctx = {
    logger: { info: () => {}, warn: () => {} },
    commands: { register: (d) => { defs.push(d); return () => {} } },
    subprocess: undefined,
  }
  mountCommands(ctx, {}, obs)
  const cmd = (name) => defs.find((d) => d.name === name)
  assert.equal((await cmd('gitkb-check').handler({ rawInput: 'bogus x' })).kind, 'error')
  assert.equal((await cmd('gitkb-check').handler({ rawInput: `commit ${'x'.repeat(MAX_CHECK_CONTENT_BYTES + 1)}` })).kind, 'error')
  assert.equal((await cmd('gitkb-search').handler({ rawInput: 'q'.repeat(MAX_QUERY_CHARS + 1) })).kind, 'error')
  assert.equal((await cmd('gitkb-read').handler({ rawInput: '' })).kind, 'error')
  assert.equal((await cmd('gitkb-branch').handler({ rawInput: 'feature' })).kind, 'error')
  assert.equal((await cmd('gitkb-observability').handler({ rawInput: 'bogus' })).kind, 'error')
  const stats = obs.readStats()
  assert.equal(stats.invalidArgs, 6)
})

test('命令注册日志：配置关闭走 info，宿主命令不可用走 warn', () => {
  const mk = (config, hasCommands) => {
    const logs = { info: [], warn: [] }
    const ctx = {
      logger: { info: (m) => logs.info.push(m), warn: (m) => logs.warn.push(m) },
      commands: hasCommands ? { register: () => () => {} } : undefined,
    }
    mountCommands(ctx, config)
    return logs
  }
  const off = mk({ commands: { enabled: false } }, true)
  assert.equal(off.warn.length, 0)
  assert.ok(off.info.some((m) => m.includes('已按配置关闭')))
  const missing = mk({}, false)
  assert.ok(missing.warn.some((m) => m.includes('ctx.commands 不可用')))
})
