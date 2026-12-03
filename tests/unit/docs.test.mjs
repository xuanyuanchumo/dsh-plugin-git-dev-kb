import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateDocs } from '../../scripts/check-docs.mjs'

test('docs：仓库文档链、版本与链接全部一致', () => {
  const { errors, count } = validateDocs()
  assert.deepEqual(errors, [])
  assert.ok(count >= 10, `登记文档数应 ≥10，实际 ${count}`)
})
