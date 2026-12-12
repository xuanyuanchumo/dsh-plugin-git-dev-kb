import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseYaml } from '../../lib/yaml-mini.js'
import { loadRepoConfig } from '../../lib/repo-config.js'

function withConfig(yaml, fn) {
  const dir = mkdtempSync(path.join(tmpdir(), 'gitkb-line-'))
  try {
    mkdirSync(path.join(dir, '.dsh'))
    writeFileSync(path.join(dir, '.dsh', 'git-dev-kb.yml'), yaml, 'utf8')
    return fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('yaml-mini：默认返回仍是数据对象，withLines 才带行号', () => {
  const plain = parseYaml('flow: trunk\n')
  assert.deepEqual(plain, { flow: 'trunk' })
  const { data, lineOf } = parseYaml('flow: trunk\n', { withLines: true })
  assert.deepEqual(data, { flow: 'trunk' })
  assert.equal(lineOf('flow'), 1)
  assert.equal(lineOf('missing'), null)
})

test('yaml-mini：行号忽略注释与空行，指向声明键的那一行', () => {
  const src = ['# 头部注释', '', 'commit:', '  types: [feat, fix]', '  subjectMax: 72', ''].join('\n')
  const { lineOf } = parseYaml(src, { withLines: true })
  assert.equal(lineOf('commit'), 3)
  assert.equal(lineOf('commit.types'), 4)
  assert.equal(lineOf('commit.subjectMax'), 5)
})

test('yaml-mini：行号按深度回退，深层路径找不到时退到最近的父键', () => {
  const src = 'check:\n  severity:\n    CC-003: fatal\n'
  const { lineOf } = parseYaml(src, { withLines: true })
  assert.equal(lineOf('check.severity.CC-003'), 3)
  assert.equal(lineOf('check.severity.missing'), 2)
  assert.equal(lineOf('check.unknown.deep'), 1)
})

test('仓库配置：值域错误带行号，且仍降级为空配置', () => {
  withConfig('commit:\n  types: [feat]\n  subjectMax: 500\n', (dir) => {
    const { config, error } = loadRepoConfig(dir)
    assert.ok(error)
    assert.equal(error.line, 3)
    assert.match(error.message, /第 3 行/)
    assert.match(error.message, /subjectMax/)
    assert.deepEqual(config, {})
  })
})

test('仓库配置：severity 非法值定位到条目行', () => {
  withConfig('check:\n  severity:\n    CC-003: fatal\n', (dir) => {
    const { error } = loadRepoConfig(dir)
    assert.equal(error.line, 3)
    assert.match(error.message, /CC-003/)
  })
})

test('仓库配置：未知键告警不受行号改动影响', () => {
  withConfig('unknownKey: 1\nflow: trunk\n', (dir) => {
    const { config, error, warnings } = loadRepoConfig(dir)
    assert.equal(error, null)
    assert.equal(config.flow, 'trunk')
    assert.ok(warnings.some((w) => w.includes('unknownKey')))
  })
})
