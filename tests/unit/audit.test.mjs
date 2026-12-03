import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { auditRepo } from '../../lib/audit/repo.js'

test('audit：本仓库返回评分与已检查项', async () => {
  const r = await auditRepo({ repoPath: process.cwd() })
  assert.equal(r.target, 'repo')
  assert.ok(r.score >= 0 && r.score <= 100)
  assert.ok(Array.isArray(r.findings))
  assert.ok(r.checked.length > 0)
})

test('audit：空目录给出结构性缺失而非抛异常', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gitkb-audit-'))
  try {
    const r = await auditRepo({ repoPath: dir })
    assert.ok(r.score < 60)
    assert.equal(r.ok, true) // 只有 warn/info 时不产生 error
    assert.ok(r.findings.some((f) => f.rule_id === 'AUD-001'))
    assert.ok(r.findings.some((f) => f.rule_id === 'AUD-010'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('audit：有 workflow 时复用 WF 规则并带文件名', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'gitkb-audit-'))
  try {
    mkdirSync(path.join(dir, '.github', 'workflows'), { recursive: true })
    writeFileSync(path.join(dir, '.github', 'workflows', 'ci.yml'), 'jobs:\n  b:\n    steps:\n      - uses: actions/checkout@v4\n')
    const r = await auditRepo({ repoPath: dir })
    assert.ok(r.findings.some((f) => f.rule_id === 'WF-001' && f.file === '.github/workflows/ci.yml'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
