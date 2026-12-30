// 离线冒烟（FR-DSH-09）：假 harness 调 apply()，真实执行全部 gitkb_* 工具与门禁 waterfall。
// node scripts/smoke.mjs —— 零依赖、只读、纯内存，不改任何仓库文件。
// 范式对齐官方参考插件 dsh-plugin-dev-kb 的 scripts/smoke.mjs；真实宿主挂载回路见 tests/host-compat（人工项）。
// schemastery 是可选 peer（仅宿主挂载时需要）：离线用同步解析钩子注入链式桩，
// 使 lib/index.js 可导入；Config 的真实形态已另行对宿主安装的 schemastery 验证。
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { registerHooks } from 'node:module'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'

const SCHEMA_STUB = `
const chain = () => { const f = () => f; f.default = () => f; f.volatile = () => f; f.description = () => f; return f }
const Schema = { object: chain, boolean: chain, number: chain, string: chain, union: chain, array: chain }
export default Schema
`
// dsh-session 是可选 peer：离线桩接 appendPluginRecord，模拟宿主写 ignorable:true 的 plugin: 记录。
const DSH_SESSION_STUB = `
export function appendPluginRecord(session, type, data) {
  if (!session || typeof session.append !== 'function') throw new Error('no session')
  session.append(type, data, { ignorable: true })
  return 1
}
export function pluginRecordOf(e) { return e && e.ignorable === true ? e : undefined }
`
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@deepseek-ai/schemastery') {
      return { url: 'data:text/javascript,' + encodeURIComponent(SCHEMA_STUB), shortCircuit: true }
    }
    if (specifier === '@deepseek-ai/dsh-session') {
      return { url: 'data:text/javascript,' + encodeURIComponent(DSH_SESSION_STUB), shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
// 可观测性测试隔离（NFR-OBS）：日志与统计只写系统临时目录，不污染仓库与真实用户目录。
process.env.GITKB_HOME = mkdtempSync(join(tmpdir(), 'gitkb-smoke-home-'))
const failures = []
let passed = 0
const check = (ok, label) => { console.log(`${ok ? '✅' : '❌'} ${label}`); if (ok) passed++; else failures.push(label) }

// 扫描结果按 cwd 缓存 10s：冒烟里同一仓库会被多条用例复用，必须在「验证宿主 subprocess 契约」
// 之前清掉缓存，否则拿到缓存结果、看不到 spawn 调用（用例会假失败）。
const { clearScanCache } = await import('../lib/scan/repo.js')

// ── 假 harness ─────────────────────────────────────────────────
function makeCtx(overrides = {}) {
  const reg = { tools: {}, skills: [], commands: [], sections: [], listeners: {}, settings: 0, warns: [], webRoutes: [] }
  const ctx = {
    hostVersion: '0.2.2-rc.1',
    logger: { info: () => {}, warn: (m) => reg.warns.push(String(m)) },
    tools: { register: (def) => { reg.tools[def.name] = def; return () => {} } },
    skills: { register: (def) => { reg.skills.push(def); return () => {} } },
    commands: { register: (def) => { reg.commands.push(def); return () => {} } },
    systemPrompt: { section: (s) => { reg.sections.push(s); return () => {} } },
    settings: { configure: () => { reg.settings++; return () => {} } },
    on: (event, fn) => { reg.listeners[event] = fn; return () => {} },
    effect: (fn) => fn(),
    webServer: { register: (def) => { reg.webRoutes.push(def); return () => {} } },
    ...overrides,
  }
  // 真实 Cordis 宿主经 ctx.get(name) 解析服务；假 harness 提供同形 get，
  // 使冒烟走与宿主一致的服务访问路径（inject 守卫回归见 tests/unit/ctx-get.test.mjs）。
  ctx.get = (name) => ctx[name]
  return { ctx, reg }
}

const { apply } = await import('../lib/index.js')

// ── 默认挂载：注册齐全 ─────────────────────────────────────────
const { ctx, reg } = makeCtx()
await apply(ctx, {})
const TOOL_NAMES = ['gitkb_search', 'gitkb_read', 'gitkb_check', 'gitkb_repo_scan', 'gitkb_audit', 'gitkb_template', 'gitkb_generate', 'gitkb_feedback']
check(TOOL_NAMES.every((n) => reg.tools[n]), `八工具注册齐全（${Object.keys(reg.tools).length}）`)
check(reg.skills.length === 1 && !reg.skills[0].content.includes('{{KB_ROOT}}'), '技能注册且 {{KB_ROOT}} 已替换')
check(reg.commands.length === 10, `十命令注册（${reg.commands.map((c) => c.name).join('/')}）`)
const branchCmd = reg.commands.find((c) => c.name === 'gitkb-branch')
const generated = await branchCmd.handler({ rawInput: 'feature ABC-123 login refresh', cwd: root })
check(generated.kind === 'success' && /feature\/ABC-123-login-refresh/.test(generated.text), 'gitkb-branch 生成合规分支名')
check(reg.sections.some((s) => s.name === 'git-dev-kb:hard-rules'), '硬规则提示段注册')
check(typeof reg.listeners['tools/pre-execute'] === 'function', '门禁 waterfall 监听器挂载')
check(reg.settings === 1, 'settings.configure 注册（volatile 表单投影）')
check(reg.webRoutes.length === 1 && reg.webRoutes[0].path === '/api/git-dev-kb' && reg.webRoutes[0].kind === 'prefix', '客户端面板只读路由挂载 /api/git-dev-kb')
const panelReq = { method: 'GET', url: '/api/git-dev-kb/overview', headers: { host: '127.0.0.1:3000', 'sec-fetch-site': 'same-origin' }, socket: { remoteAddress: '127.0.0.1' } }
const panelRes = { writableEnded: false, headersSent: false, status: 0, headers: {}, body: null, writeHead(s, h) { this.status = s; this.headers = h; this.headersSent = true }, end(buf) { this.body = JSON.parse(Buffer.from(buf).toString('utf8')); this.writableEnded = true } }
await reg.webRoutes[0].handler(panelReq, panelRes)
check(panelRes.status === 200 && panelRes.body?.ok === true && panelRes.body.data.kb.entries > 0 && panelRes.headers['cache-control'] === 'no-store', '面板 overview 路由返回知识库统计与 no-store 安全头')
const clientBundle = readFileSync(join(root, 'lib', 'client.js'), 'utf8')
check(clientBundle.includes('window.__ModuleLoader__.load') && clientBundle.includes("name: 'sidebar.panellist'") && clientBundle.includes('stylesheets'), '客户端 bundle 注册侧栏/主面板插槽与官方 stylesheets 元数据')
const pkgMeta = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
check(pkgMeta.dsh?.client?.platform === 'web' && pkgMeta.exports?.['./client']?.default === './lib/client.js', 'package.json dsh.client 与 exports["./client"] 配置完整')

// ── 开关独立 ───────────────────────────────────────────────────
const off = makeCtx()
await apply(off.ctx, { search: { enabled: false }, commands: { enabled: false }, prompt: { enabled: false } })
check(!off.reg.tools.gitkb_search && !!off.reg.tools.gitkb_check, 'search.enabled:false → 不注册 search')
check(off.reg.commands.length === 0, 'commands.enabled:false → 不注册命令')
check(off.reg.sections.length === 0, 'prompt.enabled:false → 不发布提示段')

// ── 真实 execute（离线，无 exec/host）─────────────────────────
const call = (name, args, exec) => reg.tools[name].execute(args, exec)
const s1 = await call('gitkb_search', { query: 'PR 模板' })
check(Array.isArray(s1.hits) && s1.hits.length > 0, 'search 正常命中')
check(s1.hits[0].id === 'pr/pr-template', 'search 意图覆盖率排序：PR 模板 首选 pr/pr-template')
const sEmpty = await call('gitkb_search', { query: '完全不存在的中文问题 火星基地 量子咖啡' })
check(sEmpty.hits?.length === 0 && /未命中/.test(String(sEmpty.note)) && /未命中/.test(String(sEmpty.text)), 'search 零命中返回空 hits 与查询建议')
const sNorm = await call('gitkb_search', { query: 'workflow 权限', filters: { ci_platform: 'GitHub_Actions' } })
check(sNorm.code === undefined && sNorm.hits?.length > 0 && sNorm.hits.every((h) => h.applicability.ci_platform.includes('any') || h.applicability.ci_platform.includes('github-actions')), 'search 过滤下划线/大小写归一后命中')
const sBadFilter = await call('gitkb_search', { query: 'workflow 权限', filters: { stage: 'commits' } })
check(sBadFilter.code === 'GITKB_4002' && /可选/.test(String(sBadFilter.text)), 'search 非法过滤返回可修正提示')
check(!!reg.tools.gitkb_search.parameters.properties.filters.properties.authority, 'search schema 暴露 authority 过滤')
const c1 = await call('gitkb_check', { target: 'commit', content: 'fix(auth): 修复刷新' })
check(c1.ok === true, 'check 合规正例 ok=true')
const c2 = await call('gitkb_check', { target: 'commit', content: '更新了代码。' })
check(c2.ok === false && c2.violations.some((v) => v.rule_id === 'CC-001'), 'check 反例命中 CC-001')
const c2b = await call('gitkb_check', { target: 'commit', content: 'fix(auth): 修复刷新。' })
check(/可机改建议/.test(c2b.text) && /-fix\(auth\): 修复刷新。\n\s*\+fix\(auth\): 修复刷新/.test(c2b.text), 'check 输出 diff 级 autofix 建议（CC-002）')
const c3 = await call('gitkb_check', { target: 'commit', content: '' })
check(String(c3.code ?? '').startsWith('GITKB_'), 'check 空内容返回结构化错误码')
const r1 = await call('gitkb_repo_scan', { cwd: root })
check(typeof r1.flow === 'string', `repo_scan 识别 flow=${r1.flow}`)
const a1 = await call('gitkb_audit', { repo_path: root })
check(typeof a1.score === 'number' && Array.isArray(a1.findings), `audit 评分 ${a1.score}/100`)
const aCwd = await call('gitkb_audit', { cwd: root })
check(aCwd.score === a1.score, 'audit 统一 cwd 契约并兼容旧 repo_path')
const t1 = await call('gitkb_template', { kind: 'commit' })
check(t1.content.includes('type(scope)'), 'template commit 含 Conventional 形态')
const t2 = await call('gitkb_template', { kind: 'release' })
check(t2.content.includes('破坏性变更'), 'template release 可用（FR-KB-04）')
const t3 = await call('gitkb_template', { kind: 'dependency-update' })
check(t3.content.includes('锁文件'), 'template dependency-update 可用（FR-KB-04）')
for (const kind of ['release-ci', 'pr-labeler', 'dependency-ci']) {
  const t = await call('gitkb_template', { kind })
  check(t.content.includes('permissions') && !/\{\{[A-Z0-9_]+\}\}/.test(t.content), `template ${kind} 可用且占位符已替换`)
}
const gw = await call('gitkb_generate', { kind: 'workflow', variant: 'release' })
check(gw.ok === true && gw.text.includes('校验：workflow ok=true'), 'generate workflow 先校验后输出（FR-GEN-05）')
const gb = await call('gitkb_generate', { kind: 'commit', repo_path: root })
check(typeof gb.ok === 'boolean' && (gb.ok ? gb.text.includes('gitkb_generate · commit') : String(gb.code).startsWith('GITKB_')), 'generate commit 有变更则归纳、无变更返回统一错误码')
const gEmpty = await call('gitkb_generate', {})
check(gEmpty.code === 'GITKB_4002' && /可选/.test(String(gEmpty.text)), 'generate 缺 kind 返回可修正提示')
const noUndefined = (obj) => Object.values(obj).every((v) => v !== undefined)
check(noUndefined(gw) && noUndefined(gb) && noUndefined(gEmpty), 'generate 输出不含 undefined 自有属性（P0 回归）')
const tBad = await call('gitkb_template', { kind: 'nope' })
check(tBad.code === 'GITKB_4002' && /可选/.test(String(tBad.text)), 'template 未知类型错误带可选值列表')
const rdMissing = await call('gitkb_read', {})
check(rdMissing.code === 'GITKB_4002' && /gitkb_search/.test(String(rdMissing.text)), 'read 缺参错误带检索建议')
const prCmd = reg.commands.find((c) => c.name === 'gitkb-pr')
const prDraft = await prCmd.handler({ rawInput: '12', cwd: root })
check(typeof prDraft.text === 'string' && prDraft.text.length > 0, '/gitkb-pr 命令可执行（无变更时给明示原因）')
const f1 = await call('gitkb_feedback', { kind: 'outdated', entry_id: 'flows/gitflow' })
check(f1.ok === true && f1.persisted === false, 'feedback 无会话时降级（persisted=false）')
const rd = await call('gitkb_read', { id: 'flows/gitflow' })
check(rd.id === 'flows/gitflow' && /\[kb:flows\/gitflow@/.test(rd.text) && rd.totalLines > 0, 'read 读取条目全文并带 id@version 引用')
const rdWin = await call('gitkb_read', { id: 'flows/gitflow', start_line: 2, max_lines: 5 })
check(rdWin.startLine === 2 && rdWin.endLine <= 6, 'read 支持行号窗口')
const eolEmpty = await call('gitkb_check', { target: 'gitattributes', content: '' })
check(eolEmpty.violations?.some((v) => v.rule_id === 'EOL-000'), 'check 空 .gitattributes 可达 EOL-000（工具入口）')
const coEmpty = await call('gitkb_check', { target: 'codeowners', content: '' })
check(coEmpty.violations?.some((v) => v.rule_id === 'CO-000'), 'check 空 CODEOWNERS 可达 CO-000（工具入口）')
const pkgBad = await call('gitkb_check', { target: 'package', content: '{"name":"Bad Name","version":"1.0"}' })
check(pkgBad.ok === false && pkgBad.violations?.some((v) => v.rule_id === 'PKG-002') && pkgBad.violations?.some((v) => v.rule_id === 'PKG-003'), 'check package 工具入口直达 PKG-002/003')
const npmrcBad = await call('gitkb_check', { target: 'npmrc', content: 'strict-ssl=false\n//registry.npmjs.org/:_authToken=npm_secret\n' })
check(npmrcBad.ok === false && npmrcBad.violations?.some((v) => v.rule_id === 'NPMRC-002') && npmrcBad.violations?.some((v) => v.rule_id === 'NPMRC-001'), 'check npmrc 工具入口直达 NPMRC-001/002')
check(!!reg.tools.gitkb_check.parameters.properties.meta.properties.filesWarn, 'gitkb_check 声明 meta.filesWarn（团队阈值可覆盖）')

// ── 自定义声明式规则（FR-CF-03 / FR-EDGE-06）──────────────────
const customDir = mkdtempSync(join(tmpdir(), 'gitkb-smoke-'))
mkdirSync(join(customDir, '.dsh'), { recursive: true })
const writeCustom = (extra) => writeFileSync(join(customDir, '.dsh', 'git-dev-kb.yml'), [
  'custom:',
  '  rules:',
  '    - id: X-001',
  '      target: commit',
  '      severity: error',
  '      pattern: 增加',
  '      message: 改用动词开头',
  '      fix_hint: 写清具体动作',
  ...extra,
  '',
].join('\n'))
writeCustom([])
const cx = await call('gitkb_check', { target: 'commit', content: 'feat(auth): 增加刷新', cwd: customDir })
check(cx.ok === false && cx.violations.some((v) => v.rule_id === 'X-001'), '自定义规则接入 check（X-001 生效）')
check(cx.text.includes('（自定义规则）') && cx.text.includes('第 1 行'), '自定义规则渲染行号，不出现 [kb:undefined]')
check(!cx.text.includes('undefined'), '自定义规则输出无 undefined 引用')
// 坏规则（未知 target）只跳过该条：同层的 X-001 照常生效，配置不整体失效
writeCustom([
  '    - id: X-002',
  '      target: diff',
  '      pattern: x',
  '      message: 坏目标',
])
const cy = await call('gitkb_check', { target: 'commit', content: 'feat(auth): 增加刷新', cwd: customDir })
check(cy.ok === false && cy.violations.some((v) => v.rule_id === 'X-001'), '坏规则被跳过，好规则照常生效')
check(!String(cy.text).includes('配置无效'), 'custom 单条坏规则不升级为配置整层失效（FR-EDGE-06）')
rmSync(customDir, { recursive: true, force: true })

// ── /gitkb-status：宿主能力可见（FR-DSH-11）──────────────────
const statusCmd = reg.commands.find((c) => c.name === 'gitkb-status')
const st = await statusCmd.handler({ rawInput: '', cwd: root })
check(/host=\S+ caps=\d+\/\d+/.test(st.text), 'status 输出 host 与 caps（能力探测可见）')
check(/observability=on retentionDays=30/.test(st.text), 'status 输出可观测性开关与留存周期')

// ── 本地可观测性（NFR-OBS-01/02/03）────────────────────────────
const obsCmd = reg.commands.find((c) => c.name === 'gitkb-observability')
const obsStatus = await obsCmd.handler({ rawInput: 'status', cwd: root })
check(/observability: on/.test(obsStatus.text) && /dir: /.test(obsStatus.text), '/gitkb-observability status 显示目录与开关')
const obsStats = await obsCmd.handler({ rawInput: 'stats' })
check(/检索: \d+ 次/.test(obsStats.text) && /校验: \d+ 次/.test(obsStats.text), '/gitkb-observability stats 输出检索/校验/降级统计')
const obsDir = join(process.env.GITKB_HOME, '.dsh', 'git-dev-kb', 'observability')
check(existsSync(join(obsDir, 'stats.json')), '默认开启时统计落盘到用户目录（GITKB_HOME 隔离）')
const obsLogFiles = existsSync(obsDir) ? readdirSync(obsDir).filter((n) => /^events-\d{4}-\d{2}-\d{2}\.jsonl$/.test(n)) : []
check(obsLogFiles.length >= 1, '默认开启时日志按 UTC 日文件落盘')
const obsLogText = obsLogFiles.map((n) => readFileSync(join(obsDir, n), 'utf8')).join('')
check(obsLogText.includes('"type":"search"') && obsLogText.includes('"type":"check"'), '本地日志包含 search/check 事件')
check(!obsLogText.includes('修复刷新') && !obsLogText.includes('fix(a): ok'), '本地日志不含 commit 原文（只存规则 ID 与结论）')
const obsCleaned = await obsCmd.handler({ rawInput: 'clean' })
check(obsCleaned.kind === 'success' && /已清理/.test(obsCleaned.text) && !existsSync(obsDir), '/gitkb-observability clean 手动清理本地目录')
// 关闭开关：不创建目录、不写任何本地数据；已有数据在关闭后被清理（零本地持久化）
const offObs = makeCtx()
await apply(offObs.ctx, { observability: { enabled: false } })
const offSearch = await offObs.reg.tools.gitkb_search.execute({ query: 'PR 模板' }, {}, {})
const offCheck = await offObs.reg.tools.gitkb_check.execute({ target: 'commit', content: 'fix(a): ok' }, {}, {})
check(Array.isArray(offSearch.hits) && offCheck.ok === true, '关闭可观测性后检索/校验照常工作')
check(!existsSync(obsDir), 'observability.enabled=false 时不创建日志/统计目录（零本地持久化）')
const offObsCmd = offObs.reg.commands.find((c) => c.name === 'gitkb-observability')
const offStatus = await offObsCmd.handler({ rawInput: 'status' })
check(/observability: off/.test(offStatus.text), '/gitkb-observability status 显示关闭态')


// ── 会话接缝：inject 幂等 + 事件持久化（FR-HOST-10/12）────────
const events = []
const injected = []
const fakeAgent = {
  id: 'session-smoke',
  inject: (msg) => injected.push(msg),
  session: { append: (type, data, opts) => events.push({ type, data, ignorable: opts?.ignorable === true }) },
}
await call('gitkb_repo_scan', { cwd: root }, { agent: fakeAgent })
await call('gitkb_repo_scan', { cwd: root }, { agent: fakeAgent })
check(injected.length === 1, 'agent.inject 每会话只注入一次（WeakSet 幂等）')
check(injected[0]?.source?.kind === 'git-dev-kb' && injected[0]?.role === 'user' && Array.isArray(injected[0]?.content), '注入消息为合法 UserMessage（source.kind 自行声明）')
await call('gitkb_check', { target: 'commit', content: 'fix(a): ok' }, { agent: fakeAgent })
check(events.some((e) => e.type === 'plugin:git-dev-kb/check-result'), '校验结论落会话插件记录')
const f2 = await call('gitkb_feedback', { kind: 'recall-miss', note: 'n' }, { agent: fakeAgent })
check(f2.persisted === true && events.some((e) => e.type === 'plugin:git-dev-kb/feedback'), 'feedback 有会话时持久化')
check(events.length > 0 && events.every((e) => e.ignorable === true && e.type.startsWith('plugin:')), '会话事件均为 ignorable 的 plugin: 记录（不破坏历史加载）')
check(!JSON.stringify(events).includes('fix(a): ok'), '会话事件只存哈希，不含原文')

// ── jobs 后台审计（FR-HOST-07）────────────────────────────────
let jobSpec = null
const jobsOk = {
  start: (spec) => {
    jobSpec = spec
    const hooks = spec.run({ append: () => {}, updateProgress: () => {} })
    hooks.done.then((o) => { jobSpec.outcome = o })
    return 'gitkb-audit-smoke1'
  },
}
const { ctx: jctx, reg: jreg } = makeCtx({ jobs: jobsOk })
await apply(jctx, {})
const bg = await jreg.tools.gitkb_audit.execute({ repo_path: root, background: true }, { agent: fakeAgent, callId: 'call-1' })
check(bg.jobId === 'gitkb-audit-smoke1' && bg.background === true, 'background=true → 返回 jobId')
check(jobSpec?.owner === 'session-smoke' && jobSpec?.toolCall?.callId === 'call-1', 'job spec 带 owner 与 toolCall 归因')
await new Promise((r) => setTimeout(r, 50))
check(jobSpec?.outcome?.status === 'completed', 'job done 结算 completed')
const jobsThrow = { start: () => { throw new Error('no attached controller') } }
const { ctx: j2ctx, reg: j2reg } = makeCtx({ jobs: jobsThrow })
await apply(j2ctx, {})
const fb = await j2reg.tools.gitkb_audit.execute({ repo_path: root, background: true }, { agent: fakeAgent })
check(typeof fb.score === 'number' && fb.text.includes('已同步执行'), 'jobs.start 拒绝 → 同步降级并明示')
const { ctx: j3ctx, reg: j3reg } = makeCtx()
await apply(j3ctx, {})
const fb2 = await j3reg.tools.gitkb_audit.execute({ repo_path: root, background: true }, { agent: fakeAgent })
check(typeof fb2.score === 'number' && fb2.text.includes('已同步执行'), 'jobs 服务缺失 → 同步降级并明示')

// ── subprocess 优先（FR-HOST-08）+ 规模阈值（FR-EDGE-02）──────────
let spawnSpec = null
let countSpec = null
const fakeSubprocess = {
  spawn: (spec) => {
    if (spec?.argv?.[1] === 'rev-list') {
      countSpec = spec
      return {
        done: Promise.resolve({ exitCode: 0 }),
        collected: { stdout: { readFrom: () => ({ text: '120\n' }) } },
      }
    }
    spawnSpec = spec
    return {
      done: Promise.resolve({ exitCode: 0 }),
      collected: { stdout: { readFrom: () => ({ text: 'feat(a): x\nfix(b): y\n' }) } },
    }
  },
}
const { ctx: sctx, reg: sreg } = makeCtx({ subprocess: fakeSubprocess })
await apply(sctx, {})
clearScanCache()
const sr = await sreg.tools.gitkb_repo_scan.execute({ cwd: root })
check(spawnSpec?.argv?.[0] === 'git' && spawnSpec?.argv?.[1] === 'log', 'scan 经 ctx.subprocess 显式 argv（不经 shell）')
check(Array.isArray(sr.recentCommits) && sr.recentCommits.length === 2, 'collected stdout 正确解析')
check(spawnSpec?.stdio?.stdin === 'ignore' && typeof spawnSpec?.graceMs === 'number', 'spawn spec 带 stdin=ignore 与 graceMs')
check(countSpec?.argv?.[1] === 'rev-list' && sr.commitCount === 120, '提交数经 rev-list --count 只读统计')
check(sr.commitLimit === 50 && sr.commitSampled === false, '未超 50000 阈值 → 默认 50 条、不标采样')

const bigSubprocess = {
  spawn: (spec) => ({
    done: Promise.resolve({ exitCode: 0 }),
    collected: { stdout: { readFrom: () => ({ text: spec?.argv?.[1] === 'rev-list' ? '60001\n' : 'feat(a): x\n' }) } },
  }),
}
const { ctx: bctx, reg: breg } = makeCtx({ subprocess: bigSubprocess })
await apply(bctx, {})
clearScanCache()
const br = await breg.tools.gitkb_repo_scan.execute({ cwd: root })
check(br.commitLimit === 200 && br.commitSampled === true && br.sampled === true, '超 50000 → 采样上调到近 200 条')
check(/仓库规模较大.*已启用采样模式/.test(br.text ?? ''), '采样文案明示「仓库规模较大，已启用采样模式」')

// ── 门禁 waterfall：ask 委托 + targets 开关（FR-HOST-04）──────
const { ctx: gctx0, reg: greg0 } = makeCtx()
await apply(gctx0, { gate: { enabled: true } })
const gate = greg0.listeners['tools/pre-execute']
const shell = (command, agent) => ({ name: 'shell', arguments: { command }, ...(agent ? { agent } : {}) })
const next = async () => ({ kind: 'allow' })
const d1 = await gate(shell('git commit -m "更新了代码。"', fakeAgent), next)
check(d1.kind === 'ask' && /CC-001/.test(d1.reason), '违规 commit → ask 委托宿主审批')
const d2 = await gate(shell('git commit -m "fix(a): ok"', fakeAgent), next)
check(d2.kind === 'allow', '合规 commit → 委托默认决策')
await new Promise((r) => setTimeout(r, 20)) // 门禁决策事件为 fire-and-forget 异步记录，等一拍
check(events.some((e) => e.type === 'plugin:git-dev-kb/gate-decision'), '门禁决策落会话插件记录（agent 接缝）')

const { ctx: gctx, reg: greg } = makeCtx()
await apply(gctx, { gate: { enabled: true, targets: ['pr'] } })
const g2 = greg.listeners['tools/pre-execute']
let gNext = 0
await g2(shell('git commit -m "更新了代码。"'), async () => { gNext++; return { kind: 'allow' } })
check(gNext === 1, 'targets=[pr] 时 commit 类型直接放行（按类型开关）')

// ── volatile 引用：live() 取值（FR-HOST-11）───────────────────
const { createGate } = await import('../lib/gate/index.js')
let flag = true
const vGate = createGate({ enabled: { get: () => flag }, targets: ['commit', 'branch', 'pr'] })
let vNext = 0
await vGate(shell('git commit -m "fix(a): ok"'), async () => { vNext++; return { kind: 'allow' } })
flag = false
await vGate(shell('git commit -m "更新了代码。"'), async () => { vNext++; return { kind: 'allow' } })
check(vNext === 2, 'volatile enabled 翻转即时生效（无需重挂载）')

// ── 配置错误行号（FR-EDGE-03）与扫描缓存（FR-CTX-04）──────────
const badRepo = mkdtempSync(join(tmpdir(), 'gitkb-smoke-'))
try {
  mkdirSync(join(badRepo, '.dsh'))
  writeFileSync(join(badRepo, '.dsh', 'git-dev-kb.yml'), 'commit:\n  types: [feat]\n  subjectMax: 500\n', 'utf8')
  const bad = await sreg.tools.gitkb_check.execute({ target: 'commit', content: 'feat: 标题\n', cwd: badRepo })
  check(/第 3 行/.test(bad.text) && /降级/.test(bad.text), '仓库配置非法 → 结论里带行号与降级提示')
} finally {
  rmSync(badRepo, { recursive: true, force: true })
}
clearScanCache()
const warm1 = await sreg.tools.gitkb_repo_scan.execute({ cwd: root })
const warm2 = await sreg.tools.gitkb_repo_scan.execute({ cwd: root })
check(warm1.ok && warm2.cached === true && /缓存/.test(warm2.text), '二次扫描命中缓存并在文本中标注')

try { rmSync(process.env.GITKB_HOME, { recursive: true, force: true }) } catch {}
if (failures.length) {
  console.error(`\n${failures.length} 项失败`)
  process.exit(1)
}
console.log(`\n[PASS] 冒烟全绿（${passed} 项）`)
