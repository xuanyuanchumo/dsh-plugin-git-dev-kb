import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inferFlow } from '../../lib/scan/repo.js'

test('GitFlow：develop + release + hotfix 命中', () => {
  const r = inferFlow({ branches: ['main', 'develop', 'release/1.4', 'hotfix/ABC-1-x'] })
  assert.equal(r.flow, 'gitflow')
  assert.equal(r.targetBranch, 'develop')
  assert.ok(r.confidence >= 0.9)
})

test('trunk：只有 main', () => {
  const r = inferFlow({ branches: ['main'], defaultBranch: 'main' })
  assert.equal(r.flow, 'trunk')
  assert.equal(r.targetBranch, 'main')
})

test('GitHub Flow：feature + main 且无 develop', () => {
  const r = inferFlow({ branches: ['main', 'feature/ABC-1-x'], defaultBranch: 'main' })
  assert.equal(r.flow, 'github-flow')
})

test('证据不足 → unknown 且要求确认', () => {
  const r = inferFlow({ branches: ['random-branch'] })
  assert.equal(r.flow, 'unknown')
  assert.equal(r.fallback, true)
  assert.equal(r.confidence, 0)
})
