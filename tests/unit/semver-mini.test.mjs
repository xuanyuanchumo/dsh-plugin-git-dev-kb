import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parse, compare, satisfies, satisfiesStrict } from '../../lib/semver-mini.js'

test('parse：完整版本与预发布/构建元数据', () => {
  assert.deepEqual(parse('0.2.3-alpha.2').prerelease, ['alpha', '2'])
  assert.equal(parse('v1.2.3').version, '1.2.3')
  assert.equal(parse('1.2'), null)
  assert.equal(parse('not-a-version'), null)
})

test('compare：预发布低于正式版，数字标识符低于字母数字', () => {
  assert.equal(compare('0.2.2-rc.5', '0.2.2'), -1)
  assert.equal(compare('1.0.0', '1.0.0-rc.1'), 1)
  assert.equal(compare('0.2.3-0', '0.2.3-alpha.2'), -1)
  assert.equal(compare('0.2.0-rc.2', '0.2.0-rc.10'), -1)
  assert.equal(compare('1.2.3', '1.2.3'), 0)
})

test('satisfies：官方 starter 实测口径（includePrerelease）', () => {
  // 预发布宿主 0.2.2-rc.5：宽范围通过、^0.2.2 被拒（rc 排在正式版之前）
  assert.equal(satisfies('0.2.2-rc.5', '>=0.2.0 <0.3.0'), true)
  assert.equal(satisfies('0.2.2-rc.5', '^0.2.2'), false)
})

test('satisfies：历史 engines.dsh 形态（有限上界 + 单点预发布）仍可解析', () => {
  const range = '>=0.2.2-rc.1 <0.2.3-0 || 0.2.3-alpha.2'
  assert.equal(satisfies('0.2.3-alpha.2', range), true)
  assert.equal(satisfies('0.2.2-rc.1', range), true)
  assert.equal(satisfies('0.2.2', range), true)
  assert.equal(satisfies('0.2.3-alpha.3', range), false) // 范围诚实：未验证的后续预发布不放行
  assert.equal(satisfies('0.3.0', range), false)
})

test('satisfies：无上界 engines.dsh 覆盖已验证与未来宿主（FR-DSH-11 策略）', () => {
  const range = '>=0.2.2-rc.1'
  for (const v of ['0.2.2-rc.1', '0.2.2-rc.5', '0.2.3-alpha.2', '0.2.4-rc.1', '0.3.9', '0.4.0', '1.0.0', '2.0.0']) {
    assert.equal(satisfies(v, range), true, `${v} 应被无上界范围覆盖`)
  }
  assert.equal(satisfies('0.2.1', range), false) // 下限以下仍拒绝
  assert.equal(satisfies('0.2.2-rc.0', range), false) // 预发布序低于 rc.1
})

test('satisfies：peer 范围覆盖桌面 cordis/schemastery 真实版本', () => {
  assert.equal(satisfies('4.2.0-alpha.1', '>=4.1.0'), true)
  assert.equal(satisfies('4.1.5', '>=4.1.0'), true)
  assert.equal(satisfies('5.0.0', '>=4.1.0'), true) // 无上界：未来大版本仍可安装
  assert.equal(satisfies('4.0.9', '>=4.1.0'), false)
  assert.equal(satisfies('3.20.0-alpha.1', '>=3.20.0-alpha.1'), true)
  assert.equal(satisfies('3.20.0-alpha.2', '>=3.20.0-alpha.1'), true)
  assert.equal(satisfies('4.0.0', '>=3.20.0-alpha.1'), true)
})

test('satisfies：|| 与空格 AND 组合', () => {
  assert.equal(satisfies('1.5.0', '>=1.0.0 <2.0.0 || >=3.0.0'), true)
  assert.equal(satisfies('2.5.0', '>=1.0.0 <2.0.0 || >=3.0.0'), false)
  assert.equal(satisfies('3.1.0', '>=1.0.0 <2.0.0 || >=3.0.0'), true)
})

test('satisfiesStrict：node-semver 默认预发布只认同元组带预发布标签的比较符', () => {
  // 与 awesome-dsh-plugin contributing.md 实测一致：宽松范围在 node-semver 下不匹配预发布宿主。
  assert.equal(satisfies('0.1.0-rc.6', '>=0.0.1-rc.1 <0.2.0'), true)
  assert.equal(satisfiesStrict('0.1.0-rc.6', '>=0.0.1-rc.1 <0.2.0'), false)
  assert.equal(satisfiesStrict('0.1.0-rc.6', '>=0.0.1-rc.1 <0.1.0 || >=0.1.0-rc.1 <0.2.0-0'), true)
  assert.equal(satisfiesStrict('0.2.2-rc.5', '>=0.2.2-rc.1'), true)
  assert.equal(satisfiesStrict('0.2.3-alpha.2', '>=0.2.2-rc.1'), false)
  const peerRange = '>=0.2.2-rc.1 || >=0.2.3-0 || >=0.3.0-0'
  for (const v of ['0.2.2-rc.1', '0.2.2-rc.5', '0.2.3-alpha.2', '0.3.0-rc.2', '0.3.9', '1.0.0', '2.0.0']) {
    assert.equal(satisfiesStrict(v, peerRange), true, `应覆盖 ${v}`)
  }
  assert.equal(satisfiesStrict('0.2.1', peerRange), false)
  assert.equal(satisfiesStrict('0.2.2-rc.0', peerRange), false)
  // 有限范围无法预言未知预发布元组；这是 node-semver 的语义边界，未来稳定版仍开放。
  assert.equal(satisfiesStrict('0.4.0-rc.1', peerRange), false)
})

test('satisfiesStrict：peer 范围显式 || 分支覆盖已验证预发布宿主与未来稳定版', () => {
  assert.equal(satisfiesStrict('4.2.0-alpha.1', '>=4.1.0'), false)
  const cordis = '>=4.1.0 || >=4.2.0-0'
  for (const v of ['4.1.5', '4.2.0-alpha.1', '4.2.0', '5.0.0']) assert.equal(satisfiesStrict(v, cordis), true, v)
  assert.equal(satisfiesStrict('4.0.9', cordis), false)
  assert.equal(satisfiesStrict('3.20.0-alpha.1', '>=3.20.0-alpha.1'), true)
  assert.equal(satisfiesStrict('3.20.0-alpha.2', '>=3.20.0-alpha.1'), true)
  assert.equal(satisfiesStrict('4.0.0', '>=3.20.0-alpha.1'), true)
})
