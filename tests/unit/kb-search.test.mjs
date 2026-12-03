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

test('结果带适用条件与置信度', () => {
  const r = search('commit 格式')
  const h = r.hits[0]
  assert.ok(Array.isArray(h.applicability.flow))
  assert.ok(h.confidence >= 0 && h.confidence <= 1)
  assert.ok(h.applicability.stage.includes('commit'))
})

test('同主题折叠并列出 related', () => {
  const r = search('commit 提交信息', {}, { topK: 5 })
  const ids = r.hits.map((h) => h.id)
  const commitHits = ids.filter((id) => id.startsWith('commits/'))
  assert.ok(commitHits.length <= 1)
  assert.ok(r.hits.some((h) => Array.isArray(h.related) && h.related.length > 0))
})

test('tool 过滤生效', () => {
  const r = search('权限', { ci_platform: 'github-actions' })
  assert.ok(r.hits.every((h) => h.applicability.ci_platform.includes('any') || h.applicability.ci_platform.includes('github-actions')))
})
