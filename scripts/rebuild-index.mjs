#!/usr/bin/env node
/**
 * 重建知识库索引与规则编译产物（构建期）。
 * 产出 kb/meta/search-index.json、kb/meta/rules.json，并更新 source.json。
 * 零第三方依赖。运行时只读这些产物；缺失时内存重建（见 lib/kb-search）。
 */
import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseFrontmatter, parseYaml } from '../lib/yaml-mini.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const KB = path.join(ROOT, 'kb')

function collect() {
  const entries = []
  for (const layer of ['builtin', 'team']) {
    const base = path.join(KB, layer)
    if (!existsSync(base)) continue
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name)
        if (statSync(full).isDirectory()) walk(full)
        else if (name.endsWith('.md')) {
          const { data, body } = parseFrontmatter(readFileSync(full, 'utf8'))
          if (!data.id) continue
          entries.push({
            ...data,
            flow: data.flow ?? ['any'],
            stage: data.stage ?? [],
            tool: data.tool ?? [],
            ci_platform: data.ci_platform ?? [],
            tags: data.tags ?? [],
            layer,
            relPath: path.relative(KB, full).replaceAll('\\', '/'),
            body,
            sha256: createHash('sha256').update(readFileSync(full)).digest('hex'),
          })
        }
      }
    }
    walk(base)
  }
  return entries
}

function compileRules() {
  const read = (name) => {
    const p = path.join(ROOT, 'rules', name)
    return existsSync(p) ? parseYaml(readFileSync(p, 'utf8')) : {}
  }
  return {
    commit: read('commit.yaml'),
    branch: read('branch.yaml'),
    pr: read('pr.yaml'),
    secret: read('secret.yaml'),
  }
}

const entries = collect()
const builtAt = new Date().toISOString()
writeFileSync(path.join(KB, 'meta', 'search-index.json'), JSON.stringify({ builtAt, entries }, null, 2) + '\n')
writeFileSync(path.join(KB, 'meta', 'rules.json'), JSON.stringify(compileRules(), null, 2) + '\n')

const sourcePath = path.join(KB, 'meta', 'source.json')
const source = existsSync(sourcePath) ? JSON.parse(readFileSync(sourcePath, 'utf8')) : {}
source.builtAt = builtAt
source.entryCount = entries.length
source.layers = {
  builtin: entries.filter((e) => e.layer === 'builtin').length,
  team: entries.filter((e) => e.layer === 'team').length,
}
writeFileSync(sourcePath, JSON.stringify(source, null, 2) + '\n')

console.log(`rebuild-index: ${entries.length} entries (builtin ${source.layers.builtin} / team ${source.layers.team}), rules compiled.`)
