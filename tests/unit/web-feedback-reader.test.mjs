// 反馈读取器与有界扫描：默认 sessions 根、文件/字节预算、忽略目录、符号链接/超大文件跳过、TTL 缓存与刷新节流。
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, utimesSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { FEEDBACK_TYPE, scanLogs, aggregate, sessionsDir } from '../../lib/feedback/aggregate.js'
import { createFeedbackReader } from '../../lib/feedback/reader.js'

const cleanups = []
test.after(() => { for (const fn of cleanups.reverse()) { try { fn() } catch {} } })

function tempDir(prefix) {
  const dir = mkdtempSync(path.join(tmpdir(), prefix))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function feedbackLine(kind, entryId, note, at) {
  return JSON.stringify({ type: FEEDBACK_TYPE, data: { kind, entryId, note, at } })
}

test('sessionsDir：优先级 GITKB_SESSIONS_DIR > GITKB_HOME > DSH_HOME > ~/.dsh/sessions', () => {
  const saved = { GITKB_SESSIONS_DIR: process.env.GITKB_SESSIONS_DIR, GITKB_HOME: process.env.GITKB_HOME, DSH_HOME: process.env.DSH_HOME }
  try {
    delete process.env.GITKB_SESSIONS_DIR
    delete process.env.GITKB_HOME
    delete process.env.DSH_HOME
    assert.ok(sessionsDir().endsWith(path.join('.dsh', 'sessions')))
    process.env.DSH_HOME = '/tmp/dsh-home'
    assert.equal(sessionsDir(), path.resolve('/tmp/dsh-home', 'sessions'))
    process.env.GITKB_HOME = '/tmp/gitkb-home'
    assert.equal(sessionsDir(), path.resolve('/tmp/gitkb-home', '.dsh', 'sessions'))
    process.env.GITKB_SESSIONS_DIR = '/tmp/custom-sessions'
    assert.equal(sessionsDir(), path.resolve('/tmp/custom-sessions'))
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  }
})

test('scanLogs：只扫描最新预算内日志，忽略 profiles/node_modules/.bak-，跳过超大文件与符号链接', (t) => {
  const root = tempDir('gitkb-fb-scan-')
  const ws = path.join(root, 'ws-a', 'sess-1')
  mkdirSync(ws, { recursive: true })
  mkdirSync(path.join(root, 'node_modules'), { recursive: true })
  mkdirSync(path.join(root, 'profiles'), { recursive: true })
  const oldFile = path.join(ws, 'old.jsonl')
  const newFile = path.join(ws, 'new.jsonl')
  writeFileSync(oldFile, feedbackLine('outdated', 'a', 'old', '2026-01-01T00:00:00Z') + '\n', 'utf8')
  writeFileSync(newFile, feedbackLine('recall-miss', 'b', 'new', '2026-12-26T00:00:00Z') + '\n', 'utf8')
  const oldTime = new Date('2026-01-01T00:00:00Z')
  const newTime = new Date('2026-12-26T00:00:00Z')
  utimesSync(oldFile, oldTime, oldTime)
  utimesSync(newFile, newTime, newTime)
  writeFileSync(path.join(root, 'node_modules', 'ignored.jsonl'), feedbackLine('other', 'x', 'n', null) + '\n', 'utf8')
  writeFileSync(path.join(root, 'profiles', 'ignored2.jsonl'), feedbackLine('other', 'x', 'n', null) + '\n', 'utf8')
  writeFileSync(path.join(ws, 'session.jsonl.bak-123'), feedbackLine('other', 'x', 'n', null) + '\n', 'utf8')
  writeFileSync(path.join(ws, 'huge.jsonl'), 'x'.repeat(2048) + '\n', 'utf8')

  const res = scanLogs([root], { maxFiles: 1, maxFileBytes: 1024, maxTotalBytes: 4096, maxDepth: 5 })
  assert.deepEqual(res.files, [newFile], '按 mtime 取最新 1 份，忽略目录与备份不进入候选')
  assert.equal(res.truncated, true)
  assert.ok(res.candidates >= 2)
  assert.equal(res.skippedLarge, 1)

  let symlinkCreated = false
  try {
    symlinkSync(newFile, path.join(ws, 'link.jsonl'))
    symlinkCreated = true
  } catch {
    symlinkCreated = false // Windows 无权限时跳过该断言
  }
  if (symlinkCreated) {
    const withLink = scanLogs([root], { maxFiles: 10, maxFileBytes: 1024 })
    assert.equal(withLink.skippedSymlink, 1)
    assert.ok(!withLink.files.some((f) => f.endsWith('link.jsonl')))
  }
})

test('aggregate：按 (kind, entryId) 聚合、去重备注上限、清洗非法 kind、坏行计入 unreadable', () => {
  const dir = tempDir('gitkb-fb-agg-')
  const file = path.join(dir, 's.jsonl')
  const lines = [
    feedbackLine('outdated', 'engineering/x', 'note-1', '2026-12-01T00:00:00Z'),
    feedbackLine('outdated', 'engineering/x', 'note-1', '2026-12-02T00:00:00Z'),
    feedbackLine('outdated', 'engineering/x', 'note-2', '2026-12-03T00:00:00Z'),
    feedbackLine('OUTDATED ', 'engineering/x', 'note-3', '2026-12-04T00:00:00Z'),
    feedbackLine('weird kind!', '', 'note-4', null),
    'not json but mentions ' + FEEDBACK_TYPE,
    JSON.stringify({ type: FEEDBACK_TYPE, data: { kind: 'recall-miss', entryId: 'b', note: 'x'.repeat(200), at: 'bad-at' } }),
  ]
  writeFileSync(file, lines.join('\n') + '\n', 'utf8')
  const res = aggregate([file])
  assert.equal(res.scanned, 1)
  assert.equal(res.unreadable, 1)
  const main = res.groups.find((g) => g.entryId === 'engineering/x')
  assert.ok(main)
  assert.equal(main.count, 4)
  assert.equal(main.lastAt, '2026-12-04T00:00:00Z')
  assert.deepEqual(main.notes, ['note-1', 'note-2', 'note-3'])
  assert.deepEqual(main.files, ['s.jsonl'])
  const other = res.groups.find((g) => g.kind === 'other')
  assert.ok(other, '非法 kind 归为 other')
  assert.equal(other.entryId, '-')
})

test('aggregate：zstd 多帧日志可解出反馈事件，损坏帧不拖垮整份', () => {
  const dir = tempDir('gitkb-fb-zstd-')
  const file = path.join(dir, 'session.jsonl.zstd')
  const frame1 = zstdCompressSync(Buffer.from(feedbackLine('recall-miss', 'entry-a', 'z1', '2026-12-10T00:00:00Z') + '\n', 'utf8'))
  const frame2 = zstdCompressSync(Buffer.from(feedbackLine('wrong-rule', 'entry-b', 'z2', '2026-12-11T00:00:00Z') + '\n', 'utf8'))
  writeFileSync(file, Buffer.concat([frame1, frame2]))
  const res = aggregate([file])
  assert.equal(res.events, 2)
  assert.equal(res.unreadable, 0)
  assert.equal(res.groups.length, 2)
  assert.ok(res.groups.some((g) => g.entryId === 'entry-b' && g.kind === 'wrong-rule'))
})

test('createFeedbackReader：TTL 缓存、显式刷新节流、TTL 过期后重扫、dispose 清缓存', () => {
  const root = tempDir('gitkb-fb-reader-')
  const dir = path.join(root, 'ws')
  mkdirSync(dir, { recursive: true })
  const log = path.join(dir, 's.jsonl')
  writeFileSync(log, feedbackLine('outdated', 'a', 'n1', '2026-12-01T00:00:00Z') + '\n', 'utf8')
  let now = 1_000_000
  const reader = createFeedbackReader({ roots: [root], ttlMs: 1000, now: () => now })
  const first = reader.read()
  assert.equal(first.events, 1)
  assert.equal(first.cached, false)
  assert.equal(first.top[0].entryId, 'a')

  const cached = reader.read()
  assert.equal(cached.cached, true)
  assert.equal(cached.events, 1)

  writeFileSync(log, feedbackLine('outdated', 'a', 'n1', '2026-12-01T00:00:00Z') + '\n' + feedbackLine('wrong-rule', 'b', 'n2', '2026-12-02T00:00:00Z') + '\n', 'utf8')
  const throttled = reader.read({ refresh: true })
  assert.equal(throttled.cached, true, '刷新节流窗口内返回缓存')
  assert.equal(throttled.events, 1)

  now += 2001
  const refreshed = reader.read({ refresh: true })
  assert.equal(refreshed.cached, false)
  assert.equal(refreshed.events, 2)
  assert.equal(refreshed.groups, 2)

  reader.dispose()
  const afterDispose = reader.read()
  assert.equal(afterDispose.cached, false)
  assert.equal(afterDispose.events, 2)
})

test('createFeedbackReader：空目录返回零摘要，不抛异常', () => {
  const root = tempDir('gitkb-fb-empty-')
  const reader = createFeedbackReader({ roots: [root], now: () => 123 })
  const res = reader.read()
  assert.equal(res.events, 0)
  assert.equal(res.groups, 0)
  assert.deepEqual(res.top, [])
  assert.equal(res.scannedFiles, 0)
  assert.equal(res.degraded, false)
  assert.equal(res.generatedAt, new Date(123).toISOString())
  reader.dispose()
})
