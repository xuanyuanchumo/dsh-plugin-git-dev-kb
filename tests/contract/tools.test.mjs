import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { tools } from '../../lib/tools.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
// 测试隔离：不读开发者真实 ~/.dsh/git-dev-kb.yml，可观测数据也只写系统临时目录（NFR-OBS）。
process.env.GITKB_HOME = mkdtempSync(path.join(tmpdir(), 'gitkb-test-home-'))
after(() => rmSync(process.env.GITKB_HOME, { recursive: true, force: true }))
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

test('gitkb_search top_k 越界被夹到 1–20（宿主不校验参数时的兜底）', async () => {
  const many = await byName.gitkb_search.execute({ query: '规范', top_k: 999 })
  assert.ok(Array.isArray(many.hits))
  assert.ok(many.hits.length <= 20)
  const zero = await byName.gitkb_search.execute({ query: '规范', top_k: 0 })
  assert.ok(Array.isArray(zero.hits))
  assert.ok(zero.hits.length >= 1)
})

test('gitkb_search include_deprecated 参数被接受且不破坏输出契约', async () => {
  const r = await byName.gitkb_search.execute({ query: 'commit', include_deprecated: true })
  assert.ok(Array.isArray(r.hits))
  assert.equal(typeof r.text, 'string')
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

test('gitkb_feedback 非法 kind 返回错误码而不是持久化任意字符串', async () => {
  const r = await byName.gitkb_feedback.execute({ kind: 'made-up' })
  assert.equal(r.code, 'GITKB_4002')
  assert.match(r.text, /未知反馈类型/)
})

test('gitkb_audit background：job 完成后经 agent.inject 追加摘要（FR-HOST-07）', async () => {
  const injected = []
  const appended = []
  let runFn
  const host = {
    jobs: {
      start(opts) {
        runFn = opts.run
        return 'job-test-1'
      },
    },
    logger: { warn() {}, info() {} },
  }
  const exec = {
    agent: { id: 'agent-1', inject: (m) => injected.push(m) },
    callId: 'call-1',
    rootCallId: 'call-1',
  }
  const r = await byName.gitkb_audit.execute({ repo_path: ROOT, background: true }, exec, host)
  assert.equal(r.jobId, 'job-test-1')
  const handle = runFn({
    updateProgress() {},
    append(s) { appended.push(s) },
  })
  const done = await handle.done
  assert.equal(done.status, 'completed')
  assert.ok(appended.some((s) => /score=/.test(s)))
  assert.equal(injected.length, 1)
  assert.equal(injected[0].source.kind, 'git-dev-kb-job')
  assert.match(injected[0].content[0].text, /后台审计完成/)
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

/**
 * 与 DSH 0.3.0-rc.3 `dsh-util-values` 的 snapshotJsonValue 等价的无损 JSON 检查：
 * 拒绝 undefined 自有属性、非有限数、-0、函数/符号/bigint 与非普通对象。
 * 宿主发现非法值会抛 ToolOutputError / INVALID_TOOL_OUTPUT，模型侧表现为工具调用失败并重试。
 */
function assertLosslessJson(value, at = '$') {
  if (value === undefined) throw new assert.AssertionError({ message: `${at} 为 undefined` })
  if (typeof value === 'number' && (!Number.isFinite(value) || Object.is(value, -0))) {
    throw new assert.AssertionError({ message: `${at} 为非法数值 ${String(value)}` })
  }
  if (typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint') {
    throw new assert.AssertionError({ message: `${at} 为不可 JSON 化类型 ${typeof value}` })
  }
  if (value === null || typeof value !== 'object') return
  if (Array.isArray(value)) {
    value.forEach((item, i) => assertLosslessJson(item, `${at}[${i}]`))
    return
  }
  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) {
    throw new assert.AssertionError({ message: `${at} 不是普通对象` })
  }
  for (const [key, item] of Object.entries(value)) assertLosslessJson(item, `${at}.${key}`)
}

test('全部 8 个工具的成功/错误/空结果分支输出均为无损 JSON（P0 回归）', async () => {
  const noGitDir = mkdtempSync(path.join(tmpdir(), 'gitkb-nogit-json-'))
  const cases = [
    ['gitkb_search', { query: 'PR 模板' }],
    ['gitkb_search', { query: '完全不存在的中文问题 火星基地 量子咖啡' }],
    ['gitkb_search', {}],
    ['gitkb_search', { query: 'workflow 权限', filters: { ci_platform: 'github_actions' } }],
    ['gitkb_search', { query: 'workflow 权限', filters: { bogus: 'x' } }],
    ['gitkb_read', { id: 'commits/message-format' }],
    ['gitkb_read', {}],
    ['gitkb_read', { id: 'no-such/entry' }],
    ['gitkb_check', { target: 'commit', content: 'fix(auth): 修复刷新' }],
    ['gitkb_check', { target: 'commit', content: '更新了代码。' }],
    ['gitkb_check', {}],
    ['gitkb_repo_scan', { cwd: ROOT }],
    ['gitkb_audit', { cwd: ROOT }],
    ['gitkb_template', { kind: 'commit' }],
    ['gitkb_template', { kind: 'no-such-kind' }],
    ['gitkb_generate', { kind: 'workflow', variant: 'ci' }],
    ['gitkb_generate', { kind: 'workflow', variant: 'release' }],
    ['gitkb_generate', { kind: 'workflow', variant: 'pr-labeler' }],
    ['gitkb_generate', { kind: 'workflow', variant: 'dependency-ci' }],
    ['gitkb_generate', { kind: 'commit', cwd: ROOT }],
    ['gitkb_generate', { kind: 'pr', cwd: ROOT }],
    ['gitkb_generate', { kind: 'commit', cwd: noGitDir }],
    ['gitkb_generate', {}],
    ['gitkb_feedback', { kind: 'outdated', entry_id: 'builtin/flows/gitflow' }],
    ['gitkb_feedback', {}],
    ['gitkb_feedback', { kind: 'made-up' }],
  ]
  try {
    for (const [name, args] of cases) {
      const out = await byName[name].execute(args)
      assert.equal(typeof out.text, 'string', `${name} 缺 text`)
      assertLosslessJson(out, `${name}(${JSON.stringify(args)})`)
      assert.equal(typeof JSON.parse(JSON.stringify(out)).text, 'string')
    }
  } finally {
    rmSync(noGitDir, { recursive: true, force: true })
  }
})

test('gitkb_generate 各类输出均不携带 undefined 自有属性（修复 INVALID_TOOL_OUTPUT）', async () => {
  for (const args of [
    { kind: 'workflow', variant: 'ci' },
    { kind: 'workflow', variant: 'release' },
    { kind: 'workflow', variant: 'pr-labeler' },
    { kind: 'workflow', variant: 'dependency-ci' },
  ]) {
    const out = await byName.gitkb_generate.execute(args)
    for (const key of Object.keys(out)) {
      assert.notEqual(out[key], undefined, `${JSON.stringify(args)} 的 ${key} 为 undefined`)
    }
    assertLosslessJson(out, JSON.stringify(args))
  }
})

test('检索过滤契约：非法值报错并带可选值提示；下划线/大小写归一；authority 可过滤', async () => {
  const bad = await byName.gitkb_search.execute({ query: 'workflow 权限', filters: { stage: 'commits' } })
  assert.equal(bad.code, 'GITKB_4002')
  assert.match(String(bad.text), /stage/)
  assert.match(String(bad.text), /branch/)
  const unknown = await byName.gitkb_search.execute({ query: 'workflow 权限', filters: { branch: 'main' } })
  assert.equal(unknown.code, 'GITKB_4002')
  assert.match(String(unknown.text), /flow/)
  const normalized = await byName.gitkb_search.execute({ query: 'workflow 权限', filters: { ci_platform: 'GitHub_Actions' } })
  assert.ok(Array.isArray(normalized.hits))
  assert.ok(normalized.hits.length > 0)
  assert.ok(normalized.hits.every((h) => h.applicability.ci_platform.includes('any') || h.applicability.ci_platform.includes('github-actions')))
  const official = await byName.gitkb_search.execute({ query: '权限', filters: { authority: 'official' }, top_k: 20 })
  assert.ok(official.hits.length > 0)
  assert.ok(official.hits.every((h) => h.authority === 'official'))
})

test('检索零命中返回空 hits 与查询建议，不再返回无关兜底条目', async () => {
  const r = await byName.gitkb_search.execute({ query: '完全不存在的中文问题 火星基地 量子咖啡' })
  assert.equal(r.hits.length, 0)
  assert.equal(typeof r.note, 'string')
  assert.match(r.note, /未命中/)
  assert.match(String(r.text), /未命中/)
})

test('gitkb_template 未知类型错误带可选值列表；gitkb_read 缺参带检索建议', async () => {
  const tpl = await byName.gitkb_template.execute({ kind: 'nope' })
  assert.equal(tpl.code, 'GITKB_4002')
  assert.match(String(tpl.text), /commit/)
  assert.match(String(tpl.text), /pr-labeler/)
  const read = await byName.gitkb_read.execute({})
  assert.equal(read.code, 'GITKB_4002')
  assert.match(String(read.text), /gitkb_search/)
})
