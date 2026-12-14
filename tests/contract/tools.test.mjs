import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { tools } from '../../lib/tools.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
// 测试隔离：不读开发者真实 ~/.dsh/git-dev-kb.yml
process.env.GITKB_HOME = path.join(ROOT, '.tmp-no-home')
const byName = Object.fromEntries(tools.map((t) => [t.name, t]))

test('八个工具齐备且命名前缀正确', () => {
  assert.equal(tools.length, 8)
  for (const t of tools) {
    assert.match(t.name, /^gitkb_/)
    assert.equal(t.parameters.type, 'object')
    assert.ok(t.output.schema)
    assert.equal(typeof t.output.render, 'function')
  }
})

// 回归（真实宿主激活实测）：DSH 工具注册校验 JSON Schema，type 必须是单一类型字符串，
// 类型数组（如 ['string','null']）会被拒：JsonSchemaError ... type arrays are not supported，
// 导致 "1 entry did not activate"。递归断言所有 parameters / output.schema 的 type 均为字符串。
test('工具 schema 的 type 均为单一字符串（宿主不支持类型数组）', () => {
  const bad = []
  const walk = (node, where) => {
    if (!node || typeof node !== 'object') return
    if ('type' in node && typeof node.type !== 'string') bad.push(`${where}.type=${JSON.stringify(node.type)}`)
    for (const [k, v] of Object.entries(node)) {
      if (k === 'properties' && v && typeof v === 'object') {
        for (const [pk, pv] of Object.entries(v)) walk(pv, `${where}.properties.${pk}`)
      } else if (k === 'items') {
        walk(v, `${where}.items`)
      }
    }
  }
  for (const t of tools) {
    walk(t.parameters, `${t.name}.parameters`)
    walk(t.output.schema, `${t.name}.output.schema`)
  }
  assert.deepEqual(bad, [], `存在非单一类型 type：\n${bad.join('\n')}`)
})

test('gitkb_search 输出 note 不为 null（符合单一类型 output.schema）', async () => {
  const r = await byName.gitkb_search.execute({ query: 'PR 模板' })
  assert.ok(!('note' in r) || typeof r.note === 'string', 'note 必须是字符串或缺省，不能为 null')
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

test('gitkb_template 支持四类 workflow 骨架且占位符已替换', async () => {
  for (const kind of ['ci', 'release-ci', 'pr-labeler', 'dependency-ci']) {
    const r = await byName.gitkb_template.execute({ kind })
    assert.ok(r.content.includes('permissions'), `${kind} 缺 permissions`)
    assert.ok(!/\{\{[A-Z0-9_]+\}\}/.test(r.content), `${kind} 残留占位符`)
  }
})

test('gitkb_generate workflow 四类骨架均过校验', async () => {
  for (const variant of ['ci', 'release', 'pr-labeler', 'dependency-ci']) {
    const r = await byName.gitkb_generate.execute({ kind: 'workflow', variant })
    assert.equal(r.ok, true, `${variant}: ${r.text}`)
    assert.ok(r.text.includes('校验：workflow ok=true'))
  }
})

test('gitkb_generate 非 git 目录返回统一错误码', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gitkb-nogit-'))
  try {
    const r = await byName.gitkb_generate.execute({ kind: 'commit', repo_path: dir })
    assert.equal(r.ok, false)
    assert.ok(String(r.code).startsWith('GITKB_'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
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
