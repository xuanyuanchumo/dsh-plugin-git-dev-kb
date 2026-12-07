import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs'
import { constants, zstdCompressSync, zstdDecompressSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { needsRepair, repairText, repairLogBuffer, repairFile, splitZstdFrames } from '../../scripts/repair-session-log.mjs'

/** 与宿主写入口径一致：单帧 + checksum。 */
const CHECKSUM = { params: { [constants.ZSTD_c_checksumFlag]: 1 } }

function frame(text) {
  return zstdCompressSync(Buffer.from(text, 'utf8'), CHECKSUM)
}

function logText(types) {
  const lines = ['{"type":"session","version":4,"id":"session-test","createdAt":1,"cwd":"C:\\\\tmp"}']
  types.forEach((type, index) => {
    lines.push(JSON.stringify({ type, seq: index, time: 1000 + index, data: { v: 1, target: 'commit', ok: true } }))
  })
  return lines.join('\n') + '\n'
}

function decodeLog(buf) {
  const { frames } = splitZstdFrames(buf)
  return frames.map((f) => zstdDecompressSync(buf.subarray(f.start, f.end)).toString('utf8')).join('')
}

function tempDir() {
  return mkdtempSync(path.join(tmpdir(), 'gitkb-repair-'))
}

test('needsRepair：只认旧命名空间且未标 ignorable 的事件', () => {
  assert.equal(needsRepair({ type: 'git-dev-kb/check-result' }), true)
  assert.equal(needsRepair({ type: 'git-dev-kb/feedback', ignorable: false }), true)
  assert.equal(needsRepair({ type: 'git-dev-kb/check-result', ignorable: true }), false)
  assert.equal(needsRepair({ type: 'plugin:git-dev-kb/check-result' }), false)
  assert.equal(needsRepair({ type: 'user/message' }), false)
  assert.equal(needsRepair(null), false)
})

test('repairLogBuffer：旧事件迁入 plugin: 命名空间并补 ignorable，帧数与行数不变', () => {
  const header = '{"type":"session","version":4,"id":"session-test"}\n'
  const body = logText(['user/message', 'git-dev-kb/check-result', 'plugin:timeline/tree', 'git-dev-kb/feedback']).split('\n').slice(1).join('\n')
  const before = Buffer.concat([frame(header), frame(body)])
  const { buffer, changed, frames } = repairLogBuffer(before)
  assert.equal(frames, 2)
  assert.equal(changed, 2)

  const outText = decodeLog(buffer)
  const lines = outText.split('\n').filter(Boolean)
  assert.equal(lines.length, (header + body).split('\n').filter(Boolean).length)

  const repaired = lines.map((l) => JSON.parse(l)).filter((e) => e.type.startsWith('plugin:git-dev-kb/'))
  assert.equal(repaired.length, 2)
  for (const event of repaired) assert.equal(event.ignorable, true)
  // seq / time / data 原样保留，只改 type 与 ignorable
  assert.deepEqual(repaired.map((e) => e.seq), [1, 3])
  assert.deepEqual(repaired[0].data, { v: 1, target: 'commit', ok: true })
  // 未涉及的帧字节完全一致
  const beforeFrames = splitZstdFrames(before).frames
  const afterFrames = splitZstdFrames(buffer).frames
  assert.deepEqual(buffer.subarray(afterFrames[0].start, afterFrames[0].end), before.subarray(beforeFrames[0].start, beforeFrames[0].end))
})

test('repairLogBuffer：幂等，二次运行零改动且字节不变', () => {
  const buf = frame(logText(['git-dev-kb/check-result']))
  const first = repairLogBuffer(buf)
  assert.equal(first.changed, 1)
  const second = repairLogBuffer(first.buffer)
  assert.equal(second.changed, 0)
  assert.deepEqual(second.buffer, first.buffer)
})

test('repairText：含不可解析行时拒绝改写，不吞掉损坏', () => {
  assert.throws(() => repairText('{"type":"user/message"}\n{ broken\n'), /不可解析/)
})

test('repairFile：默认备份原文，dry-run 不写盘，--no-backup 可关闭备份', () => {
  const dir = tempDir()
  try {
    const file = path.join(dir, 'session.v4.jsonl.zstd')
    const original = frame(logText(['git-dev-kb/check-result']))
    writeFileSync(file, original)

    const dry = repairFile(file, { dryRun: true, now: new Date('2026-12-07T10:00:00Z') })
    assert.equal(dry.changed, 1)
    assert.deepEqual(readFileSync(file), original, 'dry-run 不应写盘')
    assert.equal(readdirSync(dir).length, 1, 'dry-run 不应生成备份')

    const real = repairFile(file, { now: new Date('2026-12-07T10:00:00Z') })
    assert.equal(real.changed, 1)
    assert.equal(real.backup, `${file}.bak-20261207-100000`)
    assert.deepEqual(readFileSync(real.backup), original, '备份必须是原文')
    assert.match(decodeLog(readFileSync(file)), /"type":"plugin:git-dev-kb\/check-result".*"ignorable":true/)

    const noBackup = path.join(dir, 'plain.jsonl')
    writeFileSync(noBackup, logText(['git-dev-kb/feedback']))
    const result = repairFile(noBackup, { backup: false })
    assert.equal(result.changed, 1)
    assert.equal(result.backup, undefined)
    assert.equal(readdirSync(dir).filter((n) => n.startsWith('plain.jsonl.bak')).length, 0)
    assert.match(readFileSync(noBackup, 'utf8'), /plugin:git-dev-kb\/feedback/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('repairLogBuffer：撕裂尾帧原样保留，非 zstd 输入明确报错', () => {
  const whole = frame(logText(['git-dev-kb/check-result']))
  const torn = Buffer.concat([whole, Buffer.from([0x28, 0xb5, 0x2f])])
  const { buffer, changed } = repairLogBuffer(torn)
  assert.equal(changed, 1)
  assert.ok(buffer.subarray(buffer.length - 3).equals(Buffer.from([0x28, 0xb5, 0x2f])), '残帧尾部不得被改写')

  assert.throws(() => repairLogBuffer(Buffer.from('not a zstd log')), /不是有效的 zstd 会话日志/)
})
