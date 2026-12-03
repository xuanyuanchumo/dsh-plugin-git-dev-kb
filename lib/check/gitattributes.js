/**
 * .gitattributes 行尾策略校验。纯函数，零宿主依赖。
 * 团队口径：仓库统一 LF，Windows 专用批处理 CRLF，经 .gitattributes 固化。
 * @module lib/check/gitattributes
 */

function v(rule_id, severity, message, doc_ref, fix_hint) {
  return { rule_id, severity, message, doc_ref, fix_hint }
}

const DOC = 'hygiene/gitattributes-eol'

/**
 * @param {string} content .gitattributes 文本
 * @returns {{ target: string, ok: boolean, violations: object[] }}
 */
export function checkGitattributes(content) {
  const text = String(content ?? '')
  if (text.trim() === '') {
    return { target: 'gitattributes', ok: false, violations: [v('EOL-000', 'error', '.gitattributes 为空', DOC, '至少声明 * text=auto eol=lf')] }
  }
  const rules = text.split(/\r?\n/).map((l) => l.replace(/#.*$/, '').trim()).filter(Boolean)
  const violations = []

  if (!rules.some((l) => /\beol=lf\b/.test(l))) {
    violations.push(v('EOL-001', 'error', '缺少 eol=lf 策略，行尾无法跨平台统一', DOC, '首行加 * text=auto eol=lf，并用 git add --renormalize . 复核'))
  }
  if (rules.some((l) => /^\*\s+-text\s*$/.test(l))) {
    violations.push(v('EOL-003', 'error', '`* -text` 关闭了全部文本处理，等于放弃 EOL 策略', DOC, '改为 * text=auto eol=lf，仅对二进制逐条标记 -text'))
  }
  const batch = rules.filter((l) => /(^|\s)\*?\.(bat|cmd)\b/.test(l))
  if (batch.length === 0) {
    violations.push(v('EOL-002', 'info', '未声明 .bat/.cmd 的 CRLF 覆盖（仓库无批处理可忽略）', DOC, '有 Windows 批处理时加 *.bat text eol=crlf'))
  } else if (!batch.some((l) => /eol=crlf/.test(l))) {
    violations.push(v('EOL-002', 'warn', '.bat/.cmd 已列出但未指定 eol=crlf', DOC, '批处理在 cmd.exe 下需 CRLF，补 eol=crlf'))
  }
  return { target: 'gitattributes', ok: !violations.some((x) => x.severity === 'error'), violations }
}
