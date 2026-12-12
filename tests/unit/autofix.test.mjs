import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyAutofix, renderAutofix, formatAutofixHint } from '../../lib/autofix.js'
import { checkCommit } from '../../lib/check/commit.js'
import { checkGitattributes } from '../../lib/check/gitattributes.js'
import { checkBranch } from '../../lib/check/branch.js'

test('autofix：四种变换都是纯文本、可组合', () => {
  assert.equal(applyAutofix('a\nb', { type: 'replace', value: 'x\ny' }), 'x\ny')
  assert.equal(applyAutofix('a\nb', { type: 'replace-line', at: 1, value: 'B' }), 'a\nB')
  assert.equal(applyAutofix('a\nb', { type: 'insert', at: 1, value: '' }), 'a\n\nb')
  assert.equal(applyAutofix('a\nb', { type: 'insert', value: 'c' }), 'a\nb\nc')
  assert.equal(applyAutofix('a\nb\nc', { type: 'delete', at: 1 }), 'a\nc')
})

test('autofix：越界/非法结构原样返回，不抛异常', () => {
  const src = 'a\nb'
  assert.equal(applyAutofix(src, { type: 'replace-line', at: 9, value: 'x' }), src)
  assert.equal(applyAutofix(src, { type: 'delete', at: -1 }), src)
  assert.equal(applyAutofix(src, { type: 'unknown' }), src)
  assert.equal(applyAutofix(src, null), src)
})

test('autofix：diff 只列变化行，带上下文并可截断', () => {
  const diff = renderAutofix('a\nb\nc', { type: 'replace-line', at: 1, value: 'B' }, { context: 1 })
  assert.deepEqual(diff, [' a', '-b', '+B', ' c'])
  const long = renderAutofix('1\n2\n3\n4\n5', { type: 'replace', value: 'x\ny\nz' }, { maxLines: 3 })
  assert.equal(long.length, 3)
  assert.match(long.at(-1), /省略/)
  assert.deepEqual(renderAutofix('a', { type: 'replace', value: 'a' }), [])
})

test('autofix：用户提示带缩进且不超过上限', () => {
  const hint = formatAutofixHint([' a', '-b', '+B'], { maxLines: 2 })
  assert.match(hint, /可机改建议/)
  assert.match(hint, /^ {4} a$/m)
  assert.match(hint, /另 1 行/)
  assert.equal(formatAutofixHint([]), '')
})

test('autofix：commit 的 type 拼写与句末标点给出可采纳替换', () => {
  const res = checkCommit('Fixup(a): 修复问题。')
  const cc1 = res.violations.find((v) => v.rule_id === 'CC-001')
  assert.equal(cc1.autofix.type, 'replace-line')
  assert.equal(applyAutofix('Fixup(a): 修复问题。', cc1.autofix), 'fix(a): 修复问题。')
  const cc2 = res.violations.filter((v) => v.rule_id === 'CC-002').at(-1)
  assert.equal(applyAutofix('Fixup(a): 修复问题。', cc2.autofix), 'Fixup(a): 修复问题')
})

test('autofix：缺空行插入一行后通过 CC-005', () => {
  const src = 'feat(a): x\nbody'
  const res = checkCommit(src)
  const cc5 = res.violations.find((v) => v.rule_id === 'CC-005')
  const fixed = applyAutofix(src, cc5.autofix)
  assert.equal(fixed, 'feat(a): x\n\nbody')
  assert.ok(!checkCommit(fixed).violations.some((v) => v.rule_id === 'CC-005'))
})

test('autofix：.gitattributes 空 / 缺 eol=lf / * -text 都有确定性替换', () => {
  const empty = checkGitattributes('')
  assert.equal(applyAutofix('', empty.violations[0].autofix), '* text=auto eol=lf\n*.bat text eol=crlf\n*.cmd text eol=crlf\n')

  const noLf = '*.png binary\n'
  const res = checkGitattributes(noLf)
  const eol1 = res.violations.find((v) => v.rule_id === 'EOL-001')
  assert.equal(applyAutofix(noLf, eol1.autofix), '* text=auto eol=lf\n*.png binary\n')

  const starText = '* -text\n'
  const res2 = checkGitattributes(starText)
  const eol3 = res2.violations.find((v) => v.rule_id === 'EOL-003')
  assert.equal(applyAutofix(starText, eol3.autofix), '* text=auto eol=lf\n')
})

test('autofix：分支名非法字符给出清洗后的候选名', () => {
  const res = checkBranch('feature/ABC-1-x y:z')
  const br3 = res.violations.find((v) => v.rule_id === 'BR-003')
  assert.equal(applyAutofix('feature/ABC-1-x y:z', br3.autofix), 'feature/abc-1-x-y-z')
})
