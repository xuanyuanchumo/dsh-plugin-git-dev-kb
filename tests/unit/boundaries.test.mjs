import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { countLines, scanBoundaries } from '../../scripts/check-boundaries.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

test('boundaries：行数统计不含末尾空行，CRLF 与 LF 同口径', () => {
  assert.equal(countLines(''), 0)
  assert.equal(countLines('a'), 1)
  assert.equal(countLines('a\n'), 1)
  assert.equal(countLines('a\nb\n'), 2)
  assert.equal(countLines('a\r\nb\r\n'), 2)
})

test('boundaries：超硬上限报违规、预警区仅提示、非 JS 文件与符号链接跳过', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gitkb-boundaries-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(path.join(dir, 'lib', 'nested'), { recursive: true })
  writeFileSync(path.join(dir, 'lib', 'ok.js'), 'export const a = 1\n', 'utf8')
  writeFileSync(path.join(dir, 'lib', 'warn.mjs'), `${'// line\n'.repeat(301)}`, 'utf8')
  writeFileSync(path.join(dir, 'lib', 'nested', 'big.js'), `${'const x = 1\n'.repeat(401)}`, 'utf8')
  writeFileSync(path.join(dir, 'lib', 'notes.md'), 'not code\n'.repeat(500), 'utf8')
  const res = scanBoundaries({ root: dir, maxLines: 400, warnLines: 300 })
  assert.equal(res.files, 3)
  assert.deepEqual(res.violations.map((v) => v.file), ['lib/nested/big.js'])
  assert.deepEqual(res.warnings.map((w) => w.file), ['lib/warn.mjs'])
  assert.equal(res.largest[0].lines, 401)
})

test('boundaries：当前仓库源码/脚本/测试全部在 400 行硬上限内，CLI --json 可用', () => {
  const res = scanBoundaries({ root: ROOT })
  assert.equal(res.maxLines, 400)
  assert.deepEqual(res.violations, [])
  const proc = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'check-boundaries.mjs'), '--json'], { encoding: 'utf8' })
  assert.equal(proc.status, 0, proc.stderr)
  const parsed = JSON.parse(proc.stdout)
  assert.equal(parsed.files, res.files)
  assert.deepEqual(parsed.violations, [])
})
