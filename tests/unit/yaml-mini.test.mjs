import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseYaml, parseFrontmatter } from '../../lib/yaml-mini.js'

test('双引号转义按 YAML 语义还原', () => {
  const doc = parseYaml('pattern: "^feature/([A-Z]+-\\\\d+)$"')
  assert.equal(doc.pattern, '^feature/([A-Z]+-\\d+)$')
  assert.equal(new RegExp(doc.pattern).test('feature/ABC-123'), true)
})

test('内联列表 / 数字 / 布尔 / null', () => {
  const doc = parseYaml('a: [x, y]\nn: 3\nb: true\nz: null')
  assert.deepEqual(doc.a, ['x', 'y'])
  assert.equal(doc.n, 3)
  assert.equal(doc.b, true)
  assert.equal(doc.z, null)
})

test('块列表 + 两层映射', () => {
  const doc = parseYaml('rules:\n  - id: A-1\n    severity: error\n  - id: A-2\n    severity: warn')
  assert.equal(doc.rules.length, 2)
  assert.equal(doc.rules[1].severity, 'warn')
})

test('行内注释被剥离（引号内 # 保留）', () => {
  const doc = parseYaml('a: 1 # note\nb: "x#y"')
  assert.equal(doc.a, 1)
  assert.equal(doc.b, 'x#y')
})

test('frontmatter 提取正文与字段', () => {
  const md = '---\nid: a/b\nversion: 1.0.0\n---\n\n## 规则\nx\n'
  const { data, body } = parseFrontmatter(md)
  assert.equal(data.id, 'a/b')
  assert.match(body, /## 规则/)
})
