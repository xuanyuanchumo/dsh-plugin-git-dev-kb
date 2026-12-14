// 声明式自定义规则包（FR-CF-03 / FR-EDGE-06 / ADR-003）：
// 校验「坏规则只跳过」、ReDoS 形态拒绝、行号与去重、与 check/门禁/格式化同一条链路。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeCustomRule,
  compileCustomRules,
  runCustomRules,
  redosReason,
  countCustomRules,
  MAX_CUSTOM_RULES,
} from '../../lib/custom-rules.js'
import { check } from '../../lib/check/index.js'
import { formatCheck } from '../../lib/format.js'

const validRule = {
  id: 'X-001',
  target: 'commit',
  severity: 'error',
  pattern: '^WIP',
  message: '提交信息不要以 WIP 开头',
  fix_hint: '把 WIP 改成具体范围',
}

test('normalize：合法规则补齐默认值', () => {
  const rule = normalizeCustomRule({ ...validRule, severity: undefined, fix_hint: undefined }, 0)
  assert.equal(rule.id, 'X-001')
  assert.equal(rule.severity, 'warn')
  assert.equal(rule.fix_hint, '按团队规范修改')
  assert.equal(rule.maxMatches, 5)
  assert.equal(rule.enabled, true)
})

test('normalize：编号必须是 X-001…X-999 命名空间', () => {
  for (const id of ['CC-001', 'X-1', 'X-0000', 'X-000', 'x-001']) {
    assert.throws(() => normalizeCustomRule({ ...validRule, id }, 0), /id/)
  }
})

test('normalize：目标 / 严重度 / 标志 / 字段长度逐项拒绝', () => {
  assert.throws(() => normalizeCustomRule({ ...validRule, target: 'diff' }, 0), /target/)
  assert.throws(() => normalizeCustomRule({ ...validRule, severity: 'blocker' }, 0), /severity/)
  assert.throws(() => normalizeCustomRule({ ...validRule, flags: 'g' }, 0), /flags/)
  assert.throws(() => normalizeCustomRule({ ...validRule, message: '' }, 0), /message/)
  assert.throws(() => normalizeCustomRule({ ...validRule, message: 'x'.repeat(81) }, 0), /message/)
  assert.throws(() => normalizeCustomRule({ ...validRule, pattern: '('.repeat(1) + 'a'.repeat(200) }, 0), /pattern/)
  assert.throws(() => normalizeCustomRule({ ...validRule, pattern: '(' }, 0), /pattern/)
  assert.throws(() => normalizeCustomRule({ ...validRule, maxMatches: 0 }, 0), /maxMatches/)
  assert.throws(() => normalizeCustomRule({ ...validRule, maxMatches: 21 }, 0), /maxMatches/)
  assert.throws(() => normalizeCustomRule({ ...validRule, enabled: 'yes' }, 0), /enabled/)
})

test('ReDoS 形态：嵌套量词 / 重复通配 / 重叠分支被拒，线性分支放行', () => {
  assert.match(redosReason('(a+)+'), /嵌套量词/)
  assert.match(redosReason('(\\w+\\s?)+'), /嵌套量词/)
  assert.match(redosReason('.*.*'), /重复通配/)
  assert.match(redosReason('(a|aa)+'), /重叠分支/)
  assert.equal(redosReason('(foo|bar)+'), null)
  assert.equal(redosReason('^feat\\([a-z]+\\):'), null)
})

test('compile：结构错误只告警、坏规则逐条跳过、上限截断、重复编号忽略', () => {
  const notArray = compileCustomRules('nope')
  assert.deepEqual(notArray.rules, [])
  assert.match(notArray.warnings[0], /必须是数组/)

  const mixed = compileCustomRules([
    validRule,
    { ...validRule, id: 'X-002', pattern: '(' }, // 非法正则
    { ...validRule, id: 'X-001' }, // 重复
    { ...validRule, id: 'X-003', target: 'nope' },
  ])
  assert.deepEqual(mixed.rules.map((r) => r.id), ['X-001'])
  assert.equal(mixed.warnings.length, 3)
  assert.match(mixed.warnings[0], /custom\.rules\[1\]/)
  assert.match(mixed.warnings[0], /已跳过/)
  assert.match(mixed.warnings[1], /重复声明/)

  const many = compileCustomRules(Array.from({ length: MAX_CUSTOM_RULES + 3 }, (_, i) => ({
    ...validRule,
    id: `X-${String(i + 1).padStart(3, '0')}`,
    pattern: `^WIP${i}`,
  })))
  assert.equal(many.rules.length, MAX_CUSTOM_RULES)
  assert.match(many.warnings[0], /最多 16 条/)
})

test('run：按行号报告、同一行去重、maxMatches 截断、目标隔离', () => {
  const rules = compileCustomRules([
    { ...validRule, pattern: 'TODO', message: '别留 TODO', maxMatches: 3 },
    { ...validRule, id: 'X-002', target: 'pr', pattern: 'TODO', message: 'PR 别留 TODO' },
  ]).rules
  const content = 'ok\nTODO one TODO two\nTODO three\nTODO four'
  const hits = runCustomRules('commit', content, rules)
  assert.equal(hits.length, 3)
  assert.deepEqual(hits.map((h) => h.line), [2, 3, 4])
  assert.equal(hits[0].source, 'custom')
  assert.equal(hits[0].doc_ref, undefined)
  assert.equal(runCustomRules('pr', 'TODO', rules).length, 1)
})

test('run：零宽匹配不挂死；超长内容只扫前 10k 字符', () => {
  const rules = compileCustomRules([{ ...validRule, pattern: '(?=a)', maxMatches: 2, message: '零宽' }]).rules
  assert.equal(runCustomRules('commit', 'a\na\na', rules).length, 2)

  const far = `${'x'.repeat(11000)}BAD`
  const near = `BAD${'x'.repeat(11000)}`
  const rules2 = compileCustomRules([{ ...validRule, pattern: 'BAD', message: '命中' }]).rules
  assert.equal(runCustomRules('commit', near, rules2).length, 1)
  assert.equal(runCustomRules('commit', far, rules2).length, 0)
})

test('run：enabled:false 的规则不执行；countCustomRules 只数启用项', () => {
  const rules = compileCustomRules([{ ...validRule, enabled: false }]).rules
  assert.equal(runCustomRules('commit', 'WIP: x', rules).length, 0)
  assert.equal(countCustomRules(rules), 0)
})

test('check 集成：自定义 error 能让结论不通过，disabled / severity 覆盖照常生效', () => {
  // 用一条「内置规则不拦、团队规则拦」的例子：避免与 CC-001 混淆，单独证明自定义规则的因果。
  const rules = compileCustomRules([{ ...validRule, pattern: '增加', message: '改用动词开头' }]).rules
  const content = 'feat(auth): 增加刷新'
  const res = check('commit', content, { config: { custom: { rules } } })
  assert.equal(res.ok, false)
  assert.deepEqual(res.violations.map((v) => v.rule_id), ['X-001'])
  assert.equal(res.violations[0].line, 1)

  const disabled = check('commit', content, { config: { custom: { rules }, check: { disabled: ['X-001'] } } })
  assert.equal(disabled.ok, true)
  assert.equal(disabled.violations.length, 0)

  const softened = check('commit', content, { config: { custom: { rules }, check: { severity: { 'X-001': 'info' } } } })
  assert.equal(softened.ok, true)
  assert.equal(softened.violations[0].severity, 'info')
})

test('formatCheck：自定义规则渲染「自定义规则」与行号，不出现 [kb:undefined]', () => {
  const text = formatCheck({
    ok: false,
    target: 'commit',
    violations: [{ rule_id: 'X-001', severity: 'error', message: '别以 WIP 开头', fix_hint: '改写', line: 3 }],
  })
  assert.match(text, /第 3 行/)
  assert.match(text, /（自定义规则）/)
  assert.ok(!text.includes('undefined'))
})
