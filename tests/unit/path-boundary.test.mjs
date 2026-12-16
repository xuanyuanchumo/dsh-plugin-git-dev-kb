import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { isInsideRoot } from '../../lib/path-boundary.js'

test('路径边界：根内常规文件为真，根外文件为假', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'gitkb-path-'))
  const outside = mkdtempSync(path.join(tmpdir(), 'gitkb-out-'))
  try {
    const inside = path.join(root, 'a.md')
    const external = path.join(outside, 'b.md')
    writeFileSync(inside, 'inside')
    writeFileSync(external, 'outside')
    assert.equal(isInsideRoot(root, inside), true)
    assert.equal(isInsideRoot(root, external), false)
    assert.equal(isInsideRoot(root, path.join(root, 'missing.md')), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
    rmSync(outside, { recursive: true, force: true })
  }
})

test('路径边界：词法在根内的符号链接若指向根外则为假', (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'gitkb-path-'))
  const outside = mkdtempSync(path.join(tmpdir(), 'gitkb-out-'))
  try {
    const external = path.join(outside, 'secret.md')
    writeFileSync(external, 'outside')
    const link = path.join(root, 'link.md')
    try {
      symlinkSync(external, link)
    } catch {
      t.skip('当前平台/权限不允许创建符号链接')
      return
    }
    assert.equal(isInsideRoot(root, link), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
    rmSync(outside, { recursive: true, force: true })
  }
})

test('路径边界：根目录自身为真，嵌套目录在根内为真', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'gitkb-path-'))
  try {
    const nested = path.join(root, 'team', 'x')
    mkdirSync(nested, { recursive: true })
    assert.equal(isInsideRoot(root, root), true)
    assert.equal(isInsideRoot(root, nested), true)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
