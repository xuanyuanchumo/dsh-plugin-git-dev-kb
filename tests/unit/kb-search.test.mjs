import { test } from 'node:test'
import assert from 'node:assert/strict'
import { search } from '../../lib/kb-search.js'

test('检索 commit 命中并带 id@version', () => {
  const r = search('commit 格式')
  assert.ok(r.hits.length > 0)
  const h = r.hits[0]
  assert.ok(h.id && h.version)
  assert.match(`[kb:${h.id}@${h.version}]`, /^\[kb:.+@.+\]$/)
})

test('stage 过滤命中 commit 条目', () => {
  const r = search('commit', { stage: 'commit' })
  assert.ok(r.hits.some((h) => h.id === 'commits/message-format'))
})

test('空查询走兜底（≤topK）', () => {
  const r = search('', {}, { topK: 3 })
  assert.ok(r.hits.length <= 3)
})

test('topK 生效', () => {
  const r = search('分支', {}, { topK: 2 })
  assert.ok(r.hits.length <= 2)
})
