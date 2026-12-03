import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { tools } from '../../lib/tools.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const byName = Object.fromEntries(tools.map((t) => [t.name, t]))

test('六个工具齐备且命名前缀正确', () => {
  assert.equal(tools.length, 6)
  for (const t of tools) {
    assert.match(t.name, /^gitkb_/)
    assert.equal(t.parameters.type, 'object')
    assert.ok(t.output.schema)
    assert.equal(typeof t.output.render, 'function')
  }
})

test('gitkb_check 合规返回 ok=true', async () => {
  const r = await byName.gitkb_check.execute({ target: 'commit', content: 'fix(auth): 修复刷新' })
  assert.equal(r.ok, true)
})

test('gitkb_check 空内容返回错误码而非抛异常', async () => {
  const r = await byName.gitkb_check.execute({ target: 'commit', content: '' })
  assert.ok(r.code.startsWith('GITKB_'))
})

test('gitkb_search 返回 hits 数组', async () => {
  const r = await byName.gitkb_search.execute({ query: 'PR 模板' })
  assert.ok(Array.isArray(r.hits))
})

test('gitkb_template 返回模板文本', async () => {
  const r = await byName.gitkb_template.execute({ kind: 'commit' })
  assert.ok(r.content.includes('type(scope)'))
})

test('gitkb_template 支持 release 与 dependency-update', async () => {
  const rel = await byName.gitkb_template.execute({ kind: 'release' })
  assert.ok(rel.content.includes('破坏性变更'))
  const dep = await byName.gitkb_template.execute({ kind: 'dependency-update' })
  assert.ok(dep.content.includes('锁文件'))
})

test('gitkb_feedback 无会话时降级且结构合法', async () => {
  const r = await byName.gitkb_feedback.execute({ kind: 'outdated', entry_id: 'builtin/flows/gitflow' })
  assert.equal(r.ok, true)
  assert.equal(r.persisted, false)
  assert.ok(typeof r.text === 'string')
})

test('gitkb_feedback 缺 kind 返回错误码', async () => {
  const r = await byName.gitkb_feedback.execute({})
  assert.ok(String(r.code).startsWith('GITKB_'))
})

test('gitkb_repo_scan 返回结构化结果（flow 或错误码）', async () => {
  const r = await byName.gitkb_repo_scan.execute({ cwd: ROOT })
  assert.ok(typeof r.flow === 'string' || (r.code && r.code.startsWith('GITKB_')))
})

test('gitkb_audit 返回评分与 findings 数组', async () => {
  const r = await byName.gitkb_audit.execute({ repo_path: ROOT })
  assert.equal(typeof r.score, 'number')
  assert.ok(Array.isArray(r.findings))
})

test('工具 description 不泄漏内部实现路径', () => {
  for (const t of tools) {
    assert.ok(!t.description.includes('lib/'))
    assert.ok(!t.description.includes('node_modules'))
  }
})
