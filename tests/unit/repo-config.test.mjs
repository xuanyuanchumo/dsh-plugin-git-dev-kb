import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { loadRepoConfig, mergeRules, applyCheckConfig } from '../../lib/repo-config.js'
import { check } from '../../lib/check/index.js'

function withRepo(yaml, fn) {
  const dir = mkdtempSync(path.join(tmpdir(), 'gitkb-config-'))
  try {
    mkdirSync(path.join(dir, '.dsh'))
    writeFileSync(path.join(dir, '.dsh', 'git-dev-kb.yml'), yaml, 'utf8')
    return fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('仓库配置：读取并归一化白名单键', () => {
  withRepo('flow: trunk\ncommit:\n  types: [feat, fix]\n  subjectMax: 60\nsearch:\n  topK: 3\ngate:\n  enabled: true\n  minSeverity: warn\n', (dir) => {
    const { config, error, source } = loadRepoConfig(dir)
    assert.equal(error, null)
    assert.ok(source.endsWith('git-dev-kb.yml'))
    assert.equal(config.flow, 'trunk')
    assert.deepEqual(config.commit.types, ['feat', 'fix'])
    assert.equal(config.commit.subjectMax, 60)
    assert.equal(config.search.topK, 3)
    assert.equal(config.gate.enabled, true)
  })
})

test('仓库配置：非法 severity 降级为空配置并给出错误', () => {
  withRepo('check:\n  severity:\n    CC-003: fatal\n', (dir) => {
    const { config, error } = loadRepoConfig(dir)
    assert.ok(error)
    assert.match(error.message, /CC-003/)
    assert.deepEqual(config, {})
  })
})

test('仓库配置：未知键只告警不阻塞', () => {
  withRepo('unknownKey: 1\nflow: trunk\n', (dir) => {
    const { config, error, warnings } = loadRepoConfig(dir)
    assert.equal(error, null)
    assert.equal(config.flow, 'trunk')
    assert.ok(warnings.some((w) => w.includes('unknownKey')))
  })
})

test('规则覆盖：disabled 过滤 + severity 改写并重算 ok', () => {
  const config = { check: { disabled: ['CC-002'], severity: { 'CC-003': 'info' } } }
  const content = `feat: 标题\n没有空行\n${'a'.repeat(120)}`
  const res = check('commit', content, { config })
  assert.ok(!res.violations.some((v) => v.rule_id === 'CC-002'))
  assert.equal(res.violations.find((v) => v.rule_id === 'CC-003')?.severity, 'info')
  assert.equal(res.ok, true)
})

test('规则覆盖：commit.types 白名单生效', () => {
  const config = { commit: { types: ['feat'] } }
  const res = check('commit', 'fix: 修复问题', { config })
  assert.equal(res.ok, false)
  assert.ok(res.violations.some((v) => v.rule_id === 'CC-001'))
})

test('mergeRules 不修改原规则对象', () => {
  const rules = { commit: { types: ['feat'], subjectMax: 72 } }
  const merged = mergeRules(rules, { commit: { subjectMax: 50 } })
  assert.equal(merged.commit.subjectMax, 50)
  assert.deepEqual(merged.commit.types, ['feat'])
  assert.equal(rules.commit.subjectMax, 72)
})

test('custom 配置：合法规则归一化，坏规则只告警、不整体失败（FR-EDGE-06）', () => {
  withRepo([
    'custom:',
    '  rules:',
    '    - id: X-001',
    '      target: commit',
    '      pattern: 增加',
    '      message: 改用动词开头',
    '    - id: X-002',
    '      target: diff',
    '      pattern: x',
    '      message: 坏目标',
    '',
  ].join('\n'), (dir) => {
    const { config, error, warnings } = loadRepoConfig(dir)
    assert.equal(error, null)
    assert.equal(config.custom.rules.length, 1)
    assert.equal(config.custom.rules[0].id, 'X-001')
    assert.ok(warnings.some((w) => w.includes('custom.rules[1]') && w.includes('已跳过')))
  })
})

test('custom 配置：非映射被忽略并告警，仓库配置仍可用', () => {
  withRepo('custom: 42\nflow: trunk\n', (dir) => {
    const { config, error, warnings } = loadRepoConfig(dir)
    assert.equal(error, null)
    assert.equal(config.flow, 'trunk')
    assert.ok(warnings.some((w) => w.includes('custom 必须是映射')))
  })
})
