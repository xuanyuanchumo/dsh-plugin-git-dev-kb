import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { scanRepo, clearScanCache } from '../../lib/scan/repo.js'
import { loadIndex, clearIndexCache, KB_ROOT } from '../../lib/kb-search.js'

async function withGitRepo(fn) {
  const dir = mkdtempSync(path.join(tmpdir(), 'gitkb-cache-'))
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' })
  try {
    git('init', '-q', '-b', 'main')
    git('-c', 'user.email=a@b', '-c', 'user.name=a', 'commit', '-q', '--allow-empty', '-m', 'feat: init')
    return await fn(dir, git)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('扫描缓存：同一仓库二次调用命中缓存，分支数与 flow 一致', async () => {
  await withGitRepo(async (dir) => {
    clearScanCache()
    const first = await scanRepo({ cwd: dir })
    assert.equal(first.ok, true)
    assert.equal(first.cached, undefined)
    const second = await scanRepo({ cwd: dir })
    assert.equal(second.cached, true)
    assert.equal(second.flow, first.flow)
    assert.deepEqual(second.branches, first.branches)
  })
})

test('扫描缓存：HEAD 变化后指纹失效，重新采集', async () => {
  await withGitRepo(async (dir, git) => {
    clearScanCache()
    const first = await scanRepo({ cwd: dir })
    assert.equal(first.cached, undefined)
    git('switch', '-q', '-c', 'feature/cache-probe')
    const second = await scanRepo({ cwd: dir })
    assert.notEqual(second.cached, true)
    assert.equal(second.currentBranch, 'feature/cache-probe')
  })
})

test('扫描缓存：clearScanCache 后可强制重采', async () => {
  await withGitRepo(async (dir) => {
    clearScanCache()
    await scanRepo({ cwd: dir })
    const hit = await scanRepo({ cwd: dir })
    assert.equal(hit.cached, true)
    clearScanCache()
    const fresh = await scanRepo({ cwd: dir })
    assert.notEqual(fresh.cached, true)
  })
})

test('索引缓存：索引文件未变时复用解析结果，改写后失效', () => {
  const indexPath = path.join(KB_ROOT, 'meta', 'search-index.json')
  const original = readFileSync(indexPath, 'utf8')
  const dir = mkdtempSync(path.join(tmpdir(), 'gitkb-index-'))
  try {
    mkdirSync(path.join(dir, 'meta'))
    const copy = path.join(dir, 'meta', 'search-index.json')
    writeFileSync(copy, original, 'utf8')
    clearIndexCache()
    const first = loadIndex(dir)
    const second = loadIndex(dir)
    assert.deepEqual(second, first)
    assert.equal(second.degraded, false)
    // 改写索引（新增一条最小条目）并显式推进 mtime，模拟构建期重建。
    const parsed = JSON.parse(original)
    parsed.entries.push({ ...parsed.entries[0], id: 'probe/cache', relPath: 'builtin/probe/cache.md' })
    writeFileSync(copy, JSON.stringify(parsed), 'utf8')
    const bump = new Date(Date.now() + 2000)
    utimesSync(copy, bump, bump)
    const third = loadIndex(dir)
    assert.ok(third.entries.some((e) => e.id === 'probe/cache'))
    clearIndexCache()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
