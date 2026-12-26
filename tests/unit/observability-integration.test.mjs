import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createObservability } from '../../lib/observability/index.js'
import { formatStatsLine, formatStatsReport } from '../../lib/observability/format.js'
import { tools } from '../../lib/tools.js'
import { mountCommands } from '../../lib/commands/index.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const NOW = Date.UTC(2026, 11, 16, 10, 0, 0)

function tempDir(t, prefix = 'gitkb-obs-') {
  const dir = mkdtempSync(path.join(tmpdir(), prefix))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function readLog(dir) {
  const files = readdirSync(dir).filter((n) => /^events-\d{4}-\d{2}-\d{2}\.jsonl$/.test(n)).sort()
  return files.map((f) => readFileSync(path.join(dir, f), 'utf8')).join('')
}

function jsonLines(text) {
  return text.split('\n').filter(Boolean).map((line) => JSON.parse(line))
}

test('工具接入：gitkb_search/gitkb_check 写入脱敏日志与统计，不含校验原文', async (t) => {
  const dir = tempDir(t)
  const obs = createObservability({ dir, now: () => NOW })
  const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]))
  const searchRes = await byName.gitkb_search.execute({ query: 'PR 模板 https://10.0.0.9/x' }, {}, { observability: obs })
  assert.ok(searchRes.hits.length > 0)
  const checkRes = await byName.gitkb_check.execute({ target: 'commit', content: '更新了代码。' }, {}, { observability: obs })
  assert.equal(checkRes.ok, false)
  const events = jsonLines(readLog(dir))
  assert.equal(events[0].type, 'search')
  assert.equal(events[0].query, 'PR 模板 [url]')
  assert.ok(events[0].hits.includes(searchRes.hits[0].id))
  assert.equal(events[1].type, 'check')
  assert.equal(events[1].ok, false)
  assert.ok(events[1].ruleIds.includes('CC-001'))
  const raw = readLog(dir)
  assert.ok(!raw.includes('更新了代码'))
  assert.ok(!raw.includes('10.0.0.9'))
  assert.ok(!('contentHash' in events[1]))
  const stats = obs.readStats()
  assert.equal(stats.searches, 1)
  assert.equal(stats.checks, 1)
  assert.equal(stats.checksPassed, 0)
  assert.ok(stats.violations.some((v) => v.ruleId === 'CC-001'))
})

test('工具接入：空命中与非法参数分别计入 emptySearches / invalidArgs，事件标记 empty 与 scope=args', async (t) => {
  const dir = tempDir(t)
  const obs = createObservability({ dir, now: () => NOW })
  const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]))
  const emptyRes = await byName.gitkb_search.execute({ query: '完全不存在的中文问题 火星基地 量子咖啡' }, {}, { observability: obs })
  assert.equal(emptyRes.hits.length, 0)
  const badFilter = await byName.gitkb_search.execute({ query: 'commit', filters: { stage: 'commits' } }, {}, { observability: obs })
  assert.equal(badFilter.code, 'GITKB_4002')
  const missing = await byName.gitkb_check.execute({}, {}, { observability: obs })
  assert.equal(missing.code, 'GITKB_4002')
  const readMissing = await byName.gitkb_read.execute({}, {}, { observability: obs })
  assert.equal(readMissing.code, 'GITKB_4002')
  const events = jsonLines(readLog(dir))
  const searchEvents = events.filter((e) => e.type === 'search')
  assert.equal(searchEvents.length, 1)
  assert.equal(searchEvents[0].empty, true)
  assert.deepEqual(searchEvents[0].hits, [])
  const argEvents = events.filter((e) => e.type === 'exception')
  assert.equal(argEvents.length, 3)
  assert.ok(argEvents.every((e) => e.scope === 'args' && e.code === 'GITKB_4002'))
  const stats = obs.readStats()
  assert.equal(stats.searches, 1)
  assert.equal(stats.emptySearches, 1)
  assert.equal(stats.exceptions, 3)
  assert.equal(stats.invalidArgs, 3)
  assert.equal(stats.degraded, 0)
  assert.match(formatStatsLine(stats), /空命中 1 次/)
  assert.match(formatStatsLine(stats), /非法参数 3 次/)
  const status = { enabled: true, stats, dir, retentionDays: 30, logFiles: 1, logBytes: 1 }
  assert.match(formatStatsReport(status), /空命中 1 次/)
  assert.match(formatStatsReport(status), /非法参数 3 次/)
})

test('统计向后兼容：旧 stats.json 缺少 emptySearches/invalidArgs 时按 0 聚合', (t) => {
  const dir = tempDir(t, 'gitkb-obs-legacy-')
  writeFileSync(path.join(dir, 'stats.json'), JSON.stringify({
    days: { '2026-12-16': { searches: 2, hits: 3, checks: 1, checksPassed: 1 } },
  }))
  const obs = createObservability({ dir, now: () => NOW })
  const stats = obs.readStats()
  assert.equal(stats.searches, 2)
  assert.equal(stats.emptySearches, 0)
  assert.equal(stats.invalidArgs, 0)
  assert.equal(stats.exceptions, 0)
  assert.equal(typeof formatStatsLine(stats), 'string')
})

test('命令接入：/gitkb-observability status|stats|clean 与 /gitkb-status 展示开关', async (t) => {
  const dir = tempDir(t)
  const obs = createObservability({ dir, now: () => NOW })
  const defs = []
  const ctx = {
    logger: { info: () => {}, warn: () => {} },
    commands: { register: (def) => { defs.push(def); return () => {} } },
    subprocess: undefined,
    get: (name) => ctx[name],
    effect: (fn) => fn(),
  }
  mountCommands(ctx, {}, obs)
  const cmd = (name) => defs.find((d) => d.name === name)
  const bad = await cmd('gitkb-observability').handler({ rawInput: 'oops' })
  assert.equal(bad.kind, 'error')
  await cmd('gitkb-check').handler({ rawInput: 'commit fix(a): ok', cwd: ROOT })
  await cmd('gitkb-search').handler({ rawInput: 'PR 模板', cwd: ROOT })
  const status = await cmd('gitkb-observability').handler({ rawInput: 'status' })
  assert.equal(status.kind, 'success')
  assert.match(status.text, /observability: on/)
  const stats = await cmd('gitkb-observability').handler({ rawInput: 'stats' })
  assert.match(stats.text, /检索: 1 次/)
  assert.match(stats.text, /校验: 1 次/)
  const kbStatus = await cmd('gitkb-status').handler({ rawInput: '', cwd: ROOT })
  assert.match(kbStatus.text, /observability=on retentionDays=30/)
  const clean = await cmd('gitkb-observability').handler({ rawInput: 'clean' })
  assert.equal(clean.kind, 'success')
  assert.match(clean.text, /已清理/)
  assert.equal(existsSync(dir), false)
  const clean2 = await cmd('gitkb-observability').handler({ rawInput: 'clean' })
  assert.match(clean2.text, /无可观测数据/)
})

test('CLI：observability-report.mjs 只读报表 --json 与 --clear 清理', (t) => {
  const dir = tempDir(t)
  const obs = createObservability({ dir, now: () => Date.now() })
  obs.recordSearch({ query: 'PR 模板', hits: [{ id: 'flows/gitflow', stale: true }] })
  const script = path.join(ROOT, 'scripts', 'observability-report.mjs')
  const report = spawnSync(process.execPath, [script, '--dir', dir, '--json'], { encoding: 'utf8' })
  assert.equal(report.status, 0, report.stderr)
  const parsed = JSON.parse(report.stdout)
  assert.equal(parsed.enabled, true)
  assert.equal(parsed.stats.searches, 1)
  assert.equal(parsed.stats.staleHits, 1)
  assert.equal(parsed.stats.staleHitRatio, 1)
  const text = spawnSync(process.execPath, [script, '--dir', dir], { encoding: 'utf8' })
  assert.equal(text.status, 0)
  assert.match(text.stdout, /检索: 1 次/)
  const cleared = spawnSync(process.execPath, [script, '--dir', dir, '--clear', '--json'], { encoding: 'utf8' })
  assert.equal(cleared.status, 0)
  assert.equal(JSON.parse(cleared.stdout).removed, true)
  assert.equal(existsSync(dir), false)
})

test('清单权限：白名单最小权限（只读 + 受限 observability 写入 + /api/git-dev-kb 本地只读路由 + 匿名只读 GitHub，可关闭）', () => {
  const manifest = JSON.parse(readFileSync(path.join(ROOT, 'dsh-plugin.json'), 'utf8'))
  const perms = manifest.permissions ?? []
  assert.ok(perms.some((p) => p.scope === 'filesystem-read' && p.reason))
  const writePerms = perms.filter((p) => /write/i.test(p.scope))
  assert.equal(writePerms.length, 1)
  assert.equal(writePerms[0].scope, 'plugin-data-write')
  assert.match(writePerms[0].reason, /observability/)
  const allowed = new Set(['filesystem-read', 'plugin-data-write', 'network-local', 'network-outbound'])
  for (const p of perms) {
    assert.ok(p.name && p.scope && p.reason)
    assert.ok(allowed.has(p.scope), `未在白名单内的权限 scope=${p.scope}`)
    assert.ok(!/credential/i.test(p.scope), '不得申请凭证权限')
  }
  const local = perms.find((p) => p.scope === 'network-local')
  assert.ok(local)
  assert.match(local.reason, /\/api\/git-dev-kb/)
  assert.match(local.reason, /回环|loopback/i)
  assert.match(local.reason, /同源|same-origin/i)
  assert.match(local.reason, /GET/)
  const outbound = perms.find((p) => p.scope === 'network-outbound')
  assert.ok(outbound)
  assert.match(outbound.reason, /api\.github\.com/)
  assert.match(outbound.reason, /GET/)
  assert.match(outbound.reason, /不携带任何凭证|无凭证/)
  assert.match(outbound.reason, /ui\.github=false|可关闭/)
})
