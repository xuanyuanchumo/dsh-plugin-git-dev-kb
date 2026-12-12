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

// 回归（真实端到端实测）：元词「规范」曾把无关条目抬到第一，标题复数形态也拿不到标题分。
test('排序：主题词压过元词「规范」', () => {
  const r = search('commit message 规范', {}, { topK: 3 })
  assert.equal(r.hits[0].id, 'commits/message-format')
})

test('排序：标题复数（Commits）仍算标题命中', () => {
  const r = search('如何写 commit', {}, { topK: 3 })
  assert.equal(r.hits[0].id, 'commits/message-format')
})

test('异形词归一：泄露命中「泄漏」条目', () => {
  const r = search('密钥泄露', {}, { topK: 3 })
  assert.equal(r.hits[0].id, 'security/secret-scanning')
})

test('纯元词查询仍返回结果（过滤有兜底）', () => {
  const r = search('规范', {}, { topK: 3 })
  assert.ok(r.hits.length > 0)
})
