#!/usr/bin/env node
/**
 * 结构自检：包元数据 + 清单 + 关键文件齐备。零第三方依赖。
 * 不 import lib/index.js（避免依赖宿主），仅静态检查。
 */
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const errors = []
const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'))

for (const field of ['type', 'main', 'license']) {
  if (!pkg[field]) errors.push(`package.json 缺少 ${field}`)
}
if (pkg.type !== 'module') errors.push('package.json.type 必须为 module')
if (!pkg.dsh?.bundle?.patch) errors.push('package.json 缺少 dsh.bundle.patch')
if (pkg.dsh?.client?.platform !== 'web') errors.push('package.json 缺少 dsh.client.platform=web')
const clientExport = pkg.exports?.['./client']
if (typeof (typeof clientExport === 'string' ? clientExport : clientExport?.default) !== 'string') {
  errors.push('package.json 缺少 exports["./client"]')
}
if (!pkg.engines?.dsh) errors.push('package.json 缺少 engines.dsh')
if (!pkg.engines?.node) errors.push('package.json 缺少 engines.node')
if ((pkg.keywords ?? []).length < 3) errors.push('keywords 至少 3 个')
for (const kw of ['dsh', 'dsh-plugin', 'deepseek-harness']) {
  if (!(pkg.keywords ?? []).includes(kw)) errors.push(`keywords 缺少 ${kw}`)
}
if (!pkg.repository?.url) errors.push('package.json 缺少 repository.url')
if (pkg.scripts?.postinstall) errors.push('禁止 postinstall 脚本')

// 双挂载防护：bundle patch 只能插入一个层，且 id 必须与包名一致；
// 若 patch 另用 id，会与 bundles 已注册的组件形成重复挂载。
const patchText = readFileSync(path.join(ROOT, 'cordis.patch.yml'), 'utf8')
const patchIds = [...patchText.matchAll(/^\s*-\s*id:\s*([^\s#]+)/gm)].map((m) => m[1])
if (patchIds.length !== 1) errors.push(`cordis.patch.yml 应恰好 insert 一个层，实际 ${patchIds.length} 个`)
else if (patchIds[0] !== pkg.name) errors.push(`cordis.patch.yml 层 id "${patchIds[0]}" 与包名 "${pkg.name}" 不一致（重复挂载风险）`)

const mustExist = [
  'dsh-plugin.json', 'cordis.patch.yml', '.gitattributes', '.editorconfig', '.npmrc',
  '.github/workflows/ci.yml', '.github/workflows/release.yml', '.github/workflows/publish.yml',
  'scripts/check-release.mjs',
  'lib/index.js', 'lib/tools.js', 'lib/audit/repo.js', 'lib/repo-config.js', 'lib/live.js', 'lib/semver-mini.js', 'lib/ctx-get.js',
  'lib/observability/index.js', 'lib/observability/privacy.js', 'lib/observability/format.js', 'scripts/observability-report.mjs', 'skills/git-dev-kb.md',
  'kb/README.md', 'kb/INDEX.md', 'kb/COVERAGE.md', 'kb/RULE-GRAPH.md', 'kb/meta/source.json', 'kb/meta/topics.md', 'kb/meta/coverage.json', 'kb/meta/rule-graph.json',
  'rules/registry.yaml', 'prompts/hard-rules.md',
  'docs/README.md', 'docs/doc-manifest.json',
  'docs/01-需求/需求分析.md', 'docs/01-需求/附录-术语与规则.md',
  'docs/01-需求/附录-边界与合规.md', 'docs/01-需求/附录-工程与落地.md', 'docs/01-需求/需求追溯矩阵.md', 'docs/02-总体设计/总体设计.md', 'docs/03-详细设计/详细设计.md',
  'docs/05-测试/测试与验收.md', 'scripts/check-trace.mjs', 'scripts/smoke.mjs', 'scripts/check-install.mjs', 'scripts/repair-session-log.mjs',
  'scripts/kb-coverage.mjs', 'scripts/kb-rule-graph.mjs', 'scripts/feedback-report.mjs',
  'scripts/build-client.mjs', 'lib/client.js', 'client/src/index.cjs', 'client/styles/panel.css',
  'lib/web/mount.js', 'lib/web/routes.js', 'lib/web/guard.js', 'lib/web/kb.js', 'lib/web/github.js', 'lib/web/overview.js',
  'lib/feedback/aggregate.js', 'lib/feedback/reader.js', 'lib/feedback/zstd.js',
  'LICENSE', 'NOTICE', 'README.md', 'CHANGELOG.md',
]
for (const rel of mustExist) {
  if (!existsSync(path.join(ROOT, rel))) errors.push(`缺少文件 ${rel}`)
}

if (errors.length) {
  console.error('selfcheck 失败:\n' + errors.map((e) => '  - ' + e).join('\n'))
  process.exit(1)
}
console.log('selfcheck: 结构与元数据 OK。')
