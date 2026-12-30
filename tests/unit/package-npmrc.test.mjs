import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { check, checkPackage, checkNpmrc } from '../../lib/check/index.js'
import { auditRepo } from '../../lib/audit/repo.js'

const ids = (r) => r.violations.map((v) => v.rule_id)

test('package：本仓库 package.json 通过打包卫生校验', () => {
  const r = checkPackage(readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'))
  assert.equal(r.target, 'package')
  assert.equal(r.ok, true)
  assert.deepEqual(r.violations, [])
})

test('package：非法 JSON、数组顶层与字段错误', () => {
  assert.equal(checkPackage('{bad').violations[0].rule_id, 'PKG-001')
  assert.equal(checkPackage('[]').violations[0].rule_id, 'PKG-001')
  const r = checkPackage(JSON.stringify({ name: 'Bad Name', version: '1.0' }))
  assert.equal(r.ok, false)
  for (const id of ['PKG-002', 'PKG-003', 'PKG-004', 'PKG-007', 'PKG-008']) assert.ok(ids(r).includes(id), id)
  assert.ok(checkPackage(JSON.stringify({ name: '@scope/pkg', version: '1.2.3-rc.1', files: ['lib'], license: 'MIT', repository: { url: 'git+https://github.com/o/r.git' } })).ok)
})

test('package：安装期脚本与已弃用 prepublish 给出告警', () => {
  const r = checkPackage(JSON.stringify({
    name: 'ok-pkg', version: '1.0.0', files: ['lib'], license: 'MIT', repository: 'github:o/r',
    scripts: { preinstall: 'x', postinstall: 'y', prepublish: 'z' },
  }))
  assert.equal(r.ok, true)
  assert.ok(ids(r).includes('PKG-005'))
  assert.ok(ids(r).includes('PKG-006'))
  assert.equal(r.violations.find((v) => v.rule_id === 'PKG-005').severity, 'warn')
})

test('package/npmrc：统一入口空输入与环境变量占位', () => {
  assert.equal(check('package', '   ').code, 'GITKB_4002')
  assert.equal(check('npmrc', '   ').code, 'GITKB_4002')
  const r = checkNpmrc('# c\nregistry=https://registry.npmjs.org/\n//registry.npmjs.org/:_authToken=${NPM_TK}\n')
  assert.equal(r.ok, true)
  assert.deepEqual(ids(r), ['NPMRC-005'])
})

test('npmrc：明文凭据、关闭 TLS 校验与明文 registry 阻断', () => {
  const plain = checkNpmrc('//registry.npmjs.org/:_authToken=npm_secret\n_auth=abc\n_password=pw\n')
  assert.equal(plain.ok, false)
  assert.equal(plain.violations.filter((v) => v.rule_id === 'NPMRC-001').length, 3)
  assert.equal(checkNpmrc('strict-ssl = false\n').violations[0].rule_id, 'NPMRC-002')
  const http = checkNpmrc('registry=http://mirror.example.com/\n')
  assert.equal(http.ok, false)
  assert.equal(http.violations[0].rule_id, 'NPMRC-003')
  const local = checkNpmrc('registry=http://127.0.0.1:4873/\n')
  assert.equal(local.ok, true)
  assert.equal(local.violations.find((v) => v.rule_id === 'NPMRC-004').severity, 'warn')
})

test('npmrc：未显式 registry 与项目级 tokenHelper 提示', () => {
  assert.equal(checkNpmrc('audit-level=high\n').violations[0].rule_id, 'NPMRC-006')
  const r = checkNpmrc('registry=https://registry.npmjs.org/\ntokenHelper=helper --flag\n')
  assert.equal(r.ok, true)
  assert.equal(r.violations.find((v) => v.rule_id === 'NPMRC-007').severity, 'warn')
})

test('audit：接入 package.json 与 .npmrc 规则并带文件名', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gitkb-audit-'))
  try {
    writeFileSync(path.join(dir, 'package.json'), '{"name":"x","version":"1.0.0"}')
    writeFileSync(path.join(dir, '.npmrc'), 'strict-ssl=false\n')
    const r = await auditRepo({ repoPath: dir })
    assert.ok(r.checked.includes('package.json'))
    assert.ok(r.checked.includes('.npmrc'))
    assert.ok(r.findings.some((f) => f.rule_id === 'PKG-004' && f.file === 'package.json'))
    assert.ok(r.findings.some((f) => f.rule_id === 'NPMRC-002' && f.file === '.npmrc'))
    assert.equal(r.ok, false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
