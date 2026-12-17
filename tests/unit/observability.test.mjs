import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  MAX_LOG_FILE_BYTES, aggregateStats, clampRetentionDays, createObservability, cutoffDayKey, dayKey,
  observabilityDir,
} from '../../lib/observability/index.js'
import { sanitizeQuery, sanitizeText } from '../../lib/observability/privacy.js'
import { formatStatsLine, formatStatsReport, formatStatus } from '../../lib/observability/format.js'
import { tools } from '../../lib/tools.js'
import { mountCommands } from '../../lib/commands/index.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const NOW = Date.UTC(2026, 11, 16, 10, 0, 0)
const DAY = 24 * 60 * 60 * 1000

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

test('privacy：检索关键词脱敏（凭证/URL/IP/邮箱/路径/长令牌）并截断', () => {
  const raw = 'token=ghp_abcdefghijklmnop1234 https://10.0.0.8/internal/user@corp.example gitlab.corp.local C:\\Users\\alice\\repo /home/alice/x 192.168.1.20 ' + 'x'.repeat(200)
  const clean = sanitizeQuery(raw)
  assert.ok(!clean.includes('ghp_'))
  assert.ok(!clean.includes('gitlab.corp.local'))
  assert.ok(!clean.includes('10.0.0.8'))
  assert.ok(!clean.includes('alice'))
  assert.ok(!clean.includes('192.168.1.20'))
  assert.ok(clean.length <= 120)
  assert.match(clean, /\[redacted-secret\]|\[redacted-token\]/)
  assert.match(clean, /\[url\]/)
  assert.match(clean, /\[ip\]/)
  assert.match(clean, /\[host\]/)
  assert.equal(sanitizeText('a\nb\tc', 20), 'a b c')
  assert.equal(sanitizeText('x'.repeat(50), 10), '[token]')
  assert.equal(sanitizeText('汉字测试'.repeat(10), 10).length, 10)
  assert.ok(!sanitizeText('Bearer abcdefghijklmnop').includes('abcdefghijklmnop'))
})

test('目录与日期工具：默认用户目录、GITKB_HOME/OBS_DIR 重定向、留存边界夹取', () => {
  const home = path.resolve('/tmp/example-home')
  assert.equal(observabilityDir({ home }), path.join(home, '.dsh', 'git-dev-kb', 'observability'))
  assert.equal(observabilityDir({ dir: '/tmp/custom-obs' }), path.resolve('/tmp/custom-obs'))
  assert.equal(clampRetentionDays(0), 1)
  assert.equal(clampRetentionDays(9999), 365)
  assert.equal(clampRetentionDays('abc'), 30)
  assert.equal(clampRetentionDays(undefined), 30)
  assert.equal(dayKey(NOW), '2026-12-16')
  assert.equal(cutoffDayKey(NOW, 30), '2026-11-17')
  assert.equal(cutoffDayKey(NOW, 1), '2026-12-16')
})

test('默认开启：search/check/gate/exception 写入本地日志与统计（不含原文）', (t) => {
  const dir = tempDir(t)
  const obs = createObservability({ dir, now: () => NOW })
  obs.recordSearch({
    query: 'PR 模板 内部 https://10.1.2.3/x',
    topK: 5,
    hits: [{ id: 'flows/gitflow', stale: true }, { id: 'pr/pr-template', deprecated: true }],
  })
  obs.recordCheck({ target: 'commit', ok: false, ruleIds: ['CC-001', 'CC-001', 'CC-002'], severityMax: 'error', degraded: true })
  obs.recordGate({ target: 'commit', decision: 'ask', ruleIds: ['CC-001'], severityMax: 'error' })
  obs.recordGate({ target: 'commit', decision: 'fail-open', ruleIds: [], severityMax: 'none' })
  obs.recordException({ scope: 'jobs', code: 'jobs-unavailable', message: 'jobs 未启用，路径 C:\\Users\\bob\\x token=abc' })
  obs.recordCheck({ target: 'commit', ok: true, ruleIds: [], severityMax: 'none' })

  const dirEntries = readdirSync(dir).sort()
  assert.deepEqual(dirEntries, ['events-2026-12-16.jsonl', 'stats.json'])
  const events = jsonLines(readLog(dir))
  assert.equal(events.length, 6)
  assert.deepEqual(events.map((e) => e.type), ['search', 'check', 'gate', 'gate', 'exception', 'check'])
  for (const e of events) {
    assert.equal(e.v, 1)
    assert.equal(typeof e.ts, 'string')
    assert.ok(!('tsMs' in e), '内部字段 tsMs 不得落盘')
  }
  const [search, check, gate, failGate, exception] = events
  assert.equal(search.query, 'PR 模板 内部 [url]')
  assert.deepEqual(search.hits, ['flows/gitflow', 'pr/pr-template'])
  assert.equal(search.staleHits, 1)
  assert.equal(search.deprecatedHits, 1)
  assert.equal(search.topK, 5)
  assert.equal(check.ok, false)
  assert.deepEqual(check.ruleIds, ['CC-001', 'CC-002'])
  assert.equal(check.degraded, true)
  assert.equal(gate.decision, 'ask')
  assert.equal(failGate.decision, 'fail-open')
  assert.equal(exception.scope, 'jobs')
  assert.ok(!exception.message.includes('bob') && !exception.message.includes('token=abc'))
  const rawLog = readLog(dir)
  assert.ok(!rawLog.includes('10.1.2.3'))

  const status = obs.status()
  assert.equal(status.enabled, true)
  assert.equal(status.retentionDays, 30)
  assert.equal(status.logFiles, 1)
  assert.ok(status.logBytes > 0)
  const s = status.stats
  assert.equal(s.searches, 1)
  assert.equal(s.hits, 2)
  assert.equal(s.staleHits, 1)
  assert.equal(s.staleHitRatio, 0.5)
  assert.equal(s.deprecatedHits, 1)
  assert.equal(s.checks, 2)
  assert.equal(s.checksPassed, 1)
  assert.equal(s.passRate, 0.5)
  assert.deepEqual(s.violations, [{ ruleId: 'CC-001', count: 1 }, { ruleId: 'CC-002', count: 1 }])
  assert.equal(s.degraded, 3) // check degraded + gate fail-open + exception
  assert.equal(s.exceptions, 1)
  assert.deepEqual(s.gates, { pass: 0, ask: 1, failOpen: 1, failClosed: 0 })
  assert.match(formatStatsLine(s), /检索 1 次/)
  assert.match(formatStatus(status), /observability: on/)
})

test('NFR-OBS-03：关闭后不写任何本地数据，并清理已有可观测数据；volatile 开关即时生效', (t) => {
  const dir = tempDir(t)
  const onObs = createObservability({ dir, now: () => NOW })
  onObs.recordSearch({ query: 'x', hits: [{ id: 'flows/gitflow' }] })
  assert.ok(existsSync(dir))

  const offObs = createObservability({ dir, config: { enabled: false }, now: () => NOW })
  const start = offObs.start()
  assert.equal(start.enabled, false)
  assert.equal(offObs.recordSearch({ query: 'x', hits: [] }), false)
  assert.equal(offObs.recordCheck({ target: 'commit', ok: true, ruleIds: [] }), false)
  assert.equal(offObs.recordGate({ target: 'commit', decision: 'pass', ruleIds: [] }), false)
  assert.equal(offObs.recordException({ scope: 'x', code: 'y', message: 'z' }), false)
  assert.equal(existsSync(dir), false, '关闭后不得存在任何本地持久化数据')
  const offStatus = offObs.status()
  assert.equal(offStatus.enabled, false)
  assert.equal(offStatus.stats.searches, 0)
  assert.match(formatStatus(offStatus), /observability: off/)
  assert.match(formatStatsLine(offStatus.stats), /检索 0 次/)

  // volatile 引用：打开→关闭→再打开，状态每次实时取值
  let on = true
  const liveObs = createObservability({ dir, config: { enabled: { get: () => on } }, now: () => NOW })
  liveObs.recordSearch({ query: 'k', hits: [] })
  assert.ok(existsSync(dir))
  on = false
  liveObs.recordSearch({ query: 'k', hits: [] })
  assert.equal(existsSync(dir), false, '运行期关闭后清理已有数据')
  on = true
  liveObs.recordSearch({ query: 'k', hits: [] })
  assert.ok(existsSync(dir), '重新开启后恢复采集')
  const s = liveObs.readStats()
  assert.equal(s.searches, 1, '关闭期间的检索未计入统计')
})

test('留存周期：默认 30 天，过期日志文件与统计日桶被裁剪，窗口内保留', (t) => {
  const dir = tempDir(t)
  const oldMs = NOW - 10 * DAY
  const oldObs = createObservability({ dir, now: () => oldMs, config: { retentionDays: 30 } })
  oldObs.recordSearch({ query: 'old', hits: [{ id: 'flows/gitflow' }] })
  oldObs.recordCheck({ target: 'commit', ok: false, ruleIds: ['CC-001'] })
  const oldDay = dayKey(oldMs)
  assert.ok(existsSync(path.join(dir, `events-${oldDay}.jsonl`)))

  const newObs = createObservability({ dir, now: () => NOW, config: { retentionDays: 5 } })
  newObs.recordSearch({ query: 'new', hits: [] })
  // 5 天留存窗口：10 天前的日志与统计桶都应被清掉
  assert.equal(existsSync(path.join(dir, `events-${oldDay}.jsonl`)), false)
  const statsRaw = JSON.parse(readFileSync(path.join(dir, 'stats.json'), 'utf8'))
  assert.deepEqual(Object.keys(statsRaw.days), [dayKey(NOW)])
  const s = newObs.readStats()
  assert.equal(s.searches, 1)
  assert.equal(s.checks, 0)
  assert.equal(s.windowDays, 5)
  assert.equal(s.since, dayKey(NOW))

  // 强制 prune 再跑一次幂等；窗口外的日桶在读取时也会被过滤
  const pruned = newObs.prune()
  assert.equal(pruned.removedFiles, 0)
  const synthetic = { updatedAt: null, days: { '2020-01-01': { searches: 9 }, [dayKey(NOW)]: { searches: 2 } } }
  const agg = aggregateStats(synthetic, { nowMs: NOW, retentionDays: 30 })
  assert.equal(agg.searches, 2)
})

test('手动清理：clear 幂等并返回删除的文件数与字节数；只读实例不写盘', (t) => {
  const dir = tempDir(t)
  const obs = createObservability({ dir, now: () => NOW })
  obs.recordSearch({ query: 'a', hits: [{ id: 'flows/gitflow' }] })
  obs.recordCheck({ target: 'commit', ok: true, ruleIds: [] })
  const r = obs.clear()
  assert.equal(r.removed, true)
  assert.equal(r.refused, false)
  assert.equal(r.files, 2)
  assert.ok(r.bytes > 0)
  assert.equal(existsSync(dir), false)
  const again = obs.clear()
  assert.deepEqual(again, { removed: false, files: 0, bytes: 0, refused: false })

  const ro = createObservability({ dir, now: () => NOW, write: false })
  assert.equal(ro.recordSearch({ query: 'x', hits: [] }), false)
  assert.equal(existsSync(dir), false, '只读实例不得创建目录')
  assert.equal(ro.status().logFiles, 0)
})

test('隐私/健壮性：损坏的 stats.json 按空统计重建，超限日志停写，阻塞路径不抛异常', (t) => {
  const dir = tempDir(t)
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'stats.json'), '{bad json', 'utf8')
  const obs = createObservability({ dir, now: () => NOW })
  assert.equal(obs.readStats().searches, 0)
  obs.recordSearch({ query: 'ok', hits: [] })
  const stats = JSON.parse(readFileSync(path.join(dir, 'stats.json'), 'utf8'))
  assert.equal(stats.days[dayKey(NOW)].searches, 1)

  // 单日日志达到上限后停写，但统计仍计数
  const logFile = path.join(dir, `events-${dayKey(NOW)}.jsonl`)
  writeFileSync(logFile, 'x'.repeat(MAX_LOG_FILE_BYTES), 'utf8')
  const before = statSync(logFile).size
  obs.recordSearch({ query: 'second', hits: [] })
  assert.equal(statSync(logFile).size, before)
  assert.equal(obs.readStats().searches, 2)

  // 目录位置被文件占用：任何方法都不抛
  const blocker = path.join(dir, 'not-a-dir')
  writeFileSync(blocker, 'occupied', 'utf8')
  const blockedDir = path.join(blocker, 'observability')
  const warns = []
  const blocked = createObservability({ dir: blockedDir, now: () => NOW, logger: { warn: (m) => warns.push(m) } })
  assert.doesNotThrow(() => blocked.recordSearch({ query: 'x', hits: [] }))
  assert.doesNotThrow(() => blocked.recordException({ scope: 'x', code: 'y', message: 'z' }))
  assert.equal(blocked.status().logFiles, 0)
  assert.ok(warns.length >= 1)
})

test('符号链接防护：目录为符号链接时拒绝写入与清理，不触碰链接目标', (t) => {
  const base = tempDir(t)
  const target = path.join(base, 'target')
  mkdirSync(target)
  writeFileSync(path.join(target, 'keep.txt'), 'keep', 'utf8')
  const link = path.join(base, 'obs-link')
  try {
    symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir')
  } catch {
    t.skip('当前环境无创建符号链接权限')
    return
  }
  const obs = createObservability({ dir: link, now: () => NOW })
  obs.recordSearch({ query: 'x', hits: [] })
  const r = obs.clear()
  assert.equal(r.refused, true)
  assert.equal(r.removed, false)
  assert.equal(readFileSync(path.join(target, 'keep.txt'), 'utf8'), 'keep')
  assert.equal(readdirSync(target).length, 1)
})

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

test('清单权限：新增受限 plugin-data-write（仅 observability 自有数据目录），无通用写/网络/凭证', () => {
  const manifest = JSON.parse(readFileSync(path.join(ROOT, 'dsh-plugin.json'), 'utf8'))
  const perms = manifest.permissions ?? []
  assert.ok(perms.some((p) => p.scope === 'filesystem-read' && p.reason))
  const writePerms = perms.filter((p) => /write/i.test(p.scope))
  assert.equal(writePerms.length, 1)
  assert.equal(writePerms[0].scope, 'plugin-data-write')
  assert.match(writePerms[0].reason, /observability/)
  for (const p of perms) {
    assert.ok(p.name && p.scope && p.reason)
    assert.ok(!/network|credential/i.test(p.scope))
  }
})
