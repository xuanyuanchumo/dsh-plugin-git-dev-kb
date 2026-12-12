import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { constants, zstdCompressSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { aggregate, renderReport, readLogText, collectLogs } from '../../scripts/feedback-report.mjs'

const CHECKSUM = { params: { [constants.ZSTD_c_checksumFlag]: 1 } }
const TYPE = 'plugin:git-dev-kb/feedback'

function event(kind, entryId, note, at) {
  return JSON.stringify({ v: 1, type: TYPE, ignorable: true, seq: 1, time: at, data: { v: 1, kind, entryId, note, at } })
}

function writeLog(dir, name, frames) {
  const file = path.join(dir, name)
  writeFileSync(file, Buffer.concat(frames.map((text) => zstdCompressSync(Buffer.from(text, 'utf8'), CHECKSUM))))
  return file
}

test('反馈聚合：按 (kind, entryId) 计数并按次数排序', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gitkb-fb-'))
  try {
    const frames = [
      [event('outdated', 'flows/gitflow', 'develop 说法过时', '2026-12-01T00:00:00Z'), event('outdated', 'flows/gitflow', '', '2026-12-02T00:00:00Z')].join('\n'),
      [event('recall-miss', 'pr/review-checklist', '搜不到评审模板', '2026-12-03T00:00:00Z')].join('\n'),
    ]
    const file = writeLog(dir, 'session.v4.jsonl.zstd', frames)
    assert.match(readLogText(file), /recall-miss/)
    const result = aggregate([file])
    assert.equal(result.scanned, 1)
    assert.equal(result.events, 3)
    assert.equal(result.groups.length, 2)
    assert.equal(result.groups[0].kind, 'outdated')
    assert.equal(result.groups[0].entryId, 'flows/gitflow')
    assert.equal(result.groups[0].count, 2)
    assert.equal(result.groups[0].lastAt, '2026-12-02T00:00:00Z')
    assert.deepEqual(result.groups[0].notes, ['develop 说法过时'])
    assert.equal(result.groups[1].kind, 'recall-miss')
    assert.match(renderReport(result), /outdated/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('反馈聚合：忽略其他类型事件与坏行，不抛异常', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gitkb-fb-'))
  try {
    const text = [
      JSON.stringify({ type: 'plugin:git-dev-kb/check-result', data: { ok: true } }),
      '{坏行',
      event('wrong-rule', null, 'CC-004 误判', '2026-12-04T00:00:00Z'),
    ].join('\n')
    const file = writeLog(dir, 'a.jsonl.zstd', [text])
    const result = aggregate([file])
    assert.equal(result.events, 1)
    assert.equal(result.groups[0].entryId, '-')
    // 只有含反馈类型的行才会被尝试解析；其他坏行不计入 unreadable（避免巨型日志噪声）。
    assert.equal(result.unreadable, 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('反馈聚合：无记录时给出可操作提示', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gitkb-fb-'))
  try {
    const file = writeLog(dir, 'empty.jsonl.zstd', [JSON.stringify({ type: 'session' })])
    const result = aggregate([file])
    assert.equal(result.events, 0)
    assert.match(renderReport(result), /gitkb_feedback/)
    assert.deepEqual(collectLogs(dir), [file])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
