import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bumpVersion, checkVersions } from '../../scripts/sync-version.mjs'

test('version：仓库版本口径全部一致', () => {
  const { errors, expected } = checkVersions()
  assert.deepEqual(errors, [])
  assert.match(expected, /^\d+\.\d+\.\d+/)
})

test('version：semver 递增正确', () => {
  assert.equal(bumpVersion('0.2.0', 'patch'), '0.2.1')
  assert.equal(bumpVersion('0.2.0', 'minor'), '0.3.0')
  assert.equal(bumpVersion('0.2.0', 'major'), '1.0.0')
  assert.equal(bumpVersion('0.2.0-rc.1', 'patch'), '0.2.1')
})
