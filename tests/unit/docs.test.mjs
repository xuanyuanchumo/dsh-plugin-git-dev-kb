import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { validateDocs } from '../../scripts/check-docs.mjs'
import { tools } from '../../lib/tools.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8')

test('docs：仓库文档链、版本与链接全部一致', () => {
  const { errors, count } = validateDocs()
  assert.deepEqual(errors, [])
  assert.ok(count >= 10, `登记文档数应 ≥10，实际 ${count}`)
})

test('边界声明：宿主范围与工具数不漂移', () => {
  const pkg = JSON.parse(read('package.json'))
  assert.ok(!pkg.engines.dsh.includes('<'), 'engines.dsh 不允许出现上界')
  for (const [name, range] of Object.entries(pkg.peerDependencies ?? {})) {
    assert.ok(!String(range).includes('<'), `peer ${name} 不允许出现上界`)
  }

  const zh = read('README.md')
  const en = read('README.en.md')
  const boundary = read('docs/01-需求/附录-边界与合规.md')
  for (const [label, text] of [['README.md', zh], ['README.en.md', en], ['附录-边界与合规.md', boundary]]) {
    assert.doesNotMatch(text, /有限上界|<0\.4\.0/, `${label} 不得再声明有限上界`)
  }
  assert.match(zh, /无上界/, 'README.md 应明确无上界')
  assert.match(en, /no upper bound/i, 'README.en.md 应明确 no upper bound')
  assert.match(boundary, /不设上界|无上界/, '边界附录应明确不设上界')

  assert.equal(tools.length, 8, '运行时工具数应为 8')
  assert.match(boundary, /8 个 `gitkb_\*` 工具/, '边界附录工具数应与运行时一致')
  assert.doesNotMatch(boundary, /7 个 `gitkb_\*` 工具/, '边界附录不得残留 7 个工具')
})
