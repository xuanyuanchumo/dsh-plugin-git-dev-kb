import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildCoverage, renderCoverageMd, LAYERS, MIN_PER_LAYER } from '../../scripts/kb-coverage.mjs'

/** 造一条最小条目元信息。 */
function entry(id, layer, topic) {
  return { id, layer, topic, relPath: `${layer}/${topic}/${id.split('/')[1]}.md`, version: '1.0.0' }
}

test('覆盖报告：同 id 的 team 条目覆盖 builtin 并计入覆盖表', () => {
  const entries = [
    entry('flows/gitflow', 'builtin', 'flows'),
    entry('flows/github-flow', 'builtin', 'flows'),
    entry('flows/trunk-based', 'builtin', 'flows'),
    entry('flows/gitflow', 'team', 'flows'),
    entry('team/extra-rule', 'team', 'team'),
  ]
  const coverage = buildCoverage(entries, '2026-12-13T00:00:00.000Z')
  assert.equal(coverage.entryCount, 5)
  assert.equal(coverage.effective, 4)
  assert.deepEqual(coverage.overrides, [{ id: 'flows/gitflow', builtin: 'builtin/flows/gitflow.md', team: 'team/flows/gitflow.md' }])
  assert.deepEqual(coverage.teamOnly, ['team/extra-rule'])
})

test('覆盖报告：L1–L5 不足 3 条时列为短层，L6 不断言', () => {
  const entries = [
    entry('flows/gitflow', 'builtin', 'flows'),
    entry('anti-patterns/only-one', 'builtin', 'anti-patterns'),
    entry('team/x', 'team', 'team'),
  ]
  const coverage = buildCoverage(entries)
  assert.deepEqual(coverage.shortLayers, ['L1', 'L2', 'L3', 'L4', 'L5'])
  assert.equal(coverage.contentLayers.find((l) => l.id === 'L5').count, 1)
  assert.equal(coverage.contentLayers.find((l) => l.id === 'L6').ok, true)
})

test('覆盖报告：达到下限时无短层，Markdown 含覆盖表与判定口径', () => {
  const entries = []
  for (const layer of LAYERS.filter((l) => !l.teamOnly)) {
    for (let i = 0; i < MIN_PER_LAYER; i++) entries.push(entry(`${layer.dirs[0]}/e${i}`, 'builtin', layer.dirs[0]))
  }
  const coverage = buildCoverage(entries)
  assert.deepEqual(coverage.shortLayers, [])
  const md = renderCoverageMd(coverage)
  assert.match(md, /六层达标/)
  assert.match(md, /builtin ← team 覆盖关系/)
  assert.match(md, /L6/)
})
