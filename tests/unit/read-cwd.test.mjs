import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sessionCwd, resolveCwd } from '../../lib/cwd.js'
import { truncateByBytes } from '../../lib/tools.js'
import { containsTerm, readEntry } from '../../lib/kb-search.js'
import { tools } from '../../lib/tools.js'

const byName = Object.fromEntries(tools.map((t) => [t.name, t]))

test('cwd：会话 header.cwd 优先于进程 cwd', () => {
  const exec = { agent: { session: { header: { cwd: 'D:/work/repo' } } } }
  assert.equal(sessionCwd(exec), 'D:/work/repo')
  assert.equal(resolveCwd(exec, {}), 'D:/work/repo')
})

test('cwd：显式参数优先于会话', () => {
  const exec = { agent: { session: { header: { cwd: 'D:/work/repo' } } } }
  assert.equal(resolveCwd(exec, { cwd: 'D:/other' }), 'D:/other')
  assert.equal(resolveCwd(exec, { repo_path: 'D:/repo2' }), 'D:/repo2')
})

test('cwd：无会话上下文回落 process.cwd()', () => {
  assert.equal(resolveCwd(undefined, undefined), process.cwd())
  assert.equal(sessionCwd({}), null)
})

test('truncateByBytes：CJK 按字节截断，不超上限且不切坏字符', () => {
  const text = '汉'.repeat(1000) // 3000 字节
  const cut = truncateByBytes(text, 600)
  assert.equal(cut.truncated, true)
  assert.ok(Buffer.byteLength(cut.text, 'utf8') <= 600)
  assert.ok(!cut.text.includes('\uFFFD'))
  assert.ok(cut.text.endsWith('\n…[truncated]'))
})

test('truncateByBytes：未超限原样返回', () => {
  const cut = truncateByBytes('abc', 10)
  assert.deepEqual(cut, { text: 'abc', truncated: false })
})

test('containsTerm：ASCII 按词边界，ci 不命中 decision', () => {
  assert.equal(containsTerm('we made a decision', 'ci'), false)
  assert.equal(containsTerm('run ci now', 'ci'), true)
  assert.equal(containsTerm('pull request 模板', 'pull request'), true)
})

test('readEntry：按 id 读取带行号，窗口可续读', () => {
  const full = readEntry({ id: 'flows/gitflow' })
  assert.ok(full, '应能读到内置条目')
  assert.ok(full.totalLines > 1)
  assert.match(full.body, /^\s+1\| /)
  const win = readEntry({ id: 'flows/gitflow', startLine: 2, maxLines: 3 })
  assert.equal(win.startLine, 2)
  assert.ok(win.endLine <= win.startLine + 2)
  assert.match(win.body, /^\s+2\| /)
})

test('readEntry：未知 id 与越界 relPath 均返回 null', () => {
  assert.equal(readEntry({ id: 'nope/does-not-exist' }), null)
  assert.equal(readEntry({ relPath: '../../package.json' }), null)
})

test('gitkb_read：返回 id/relPath/totalLines 且 text 带引用头', async () => {
  const res = await byName.gitkb_read.execute({ id: 'flows/gitflow' }, {}, {})
  assert.equal(res.id, 'flows/gitflow')
  assert.ok(res.totalLines > 0)
  assert.match(res.text, /\[kb:flows\/gitflow@/)
})

test('gitkb_read：缺参返回结构化错误码', async () => {
  const res = await byName.gitkb_read.execute({}, {}, {})
  assert.equal(res.code, 'GITKB_4002')
})

test('gitkb_read：条目不存在返回 GITKB_3002', async () => {
  const res = await byName.gitkb_read.execute({ id: 'nope/x' }, {}, {})
  assert.equal(res.code, 'GITKB_3002')
})
