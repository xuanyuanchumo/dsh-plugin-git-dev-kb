/**
 * package.json 打包卫生校验（npm 官方规范）。纯函数，零依赖。
 * 规则口径见知识条目 release/npm-package-hygiene；
 * 仅校验发布/安装相关的结构与元数据，不评判业务依赖或版本策略。
 * @module lib/check/package
 */

const DOC = 'release/npm-package-hygiene'
const NAME_RE = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/
const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall']

function v(rule_id, severity, message, fix_hint) {
  return { rule_id, severity, message, doc_ref: DOC, fix_hint }
}

/**
 * @param {string} content package.json 文本
 * @returns {{ target: string, ok: boolean, violations: object[] }}
 */
export function checkPackage(content) {
  const text = String(content ?? '')
  let data
  try {
    data = JSON.parse(text)
  } catch (err) {
    return {
      target: 'package',
      ok: false,
      violations: [v('PKG-001', 'error', `package.json 不是合法 JSON：${err instanceof Error ? err.message : '解析失败'}`, '修正 JSON 语法（不允许注释、尾逗号或单引号），再重新校验')],
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return {
      target: 'package',
      ok: false,
      violations: [v('PKG-001', 'error', 'package.json 顶层必须是 JSON 对象', '将顶层改为 { ... } 对象')],
    }
  }
  const violations = []

  if (typeof data.name !== 'string' || !data.name || data.name.length > 214 || !NAME_RE.test(data.name)) {
    violations.push(v('PKG-002', 'error', 'name 缺失或不符合 npm 包名规范（≤214 字符、小写、URL 安全字符，可带 @scope/）', '发布包填写合法包名，如 dsh-plugin-example 或 @scope/example'))
  }
  if (typeof data.version !== 'string' || !SEMVER_RE.test(data.version)) {
    violations.push(v('PKG-003', 'error', 'version 缺失或不是合法 SemVer（X.Y.Z[-pre][+build]）', '按 SemVer 填写 version，如 1.2.3 或 1.2.3-rc.1'))
  }
  if (!Array.isArray(data.files) || data.files.length === 0) {
    violations.push(v('PKG-004', 'warn', '未声明 files 白名单：npm 打包默认包含目录内几乎全部文件（仅自动排除 .git/.npmrc/node_modules 等）', '在 package.json 增加 files 数组，只列出需要进入 tarball 的目录/文件'))
  }
  const scripts = data.scripts && typeof data.scripts === 'object' && !Array.isArray(data.scripts) ? data.scripts : {}
  const installHooks = INSTALL_SCRIPTS.filter((key) => typeof scripts[key] === 'string' && scripts[key].trim() !== '')
  if (installHooks.length > 0) {
    violations.push(v('PKG-005', 'warn', `存在安装期生命周期脚本：${installHooks.join('/')}`, 'npm 官方建议除目标架构编译/绑定外避免 install/preinstall；确需保留时仅放进发布 tarball，或改用 prepare 并在发布前审阅'))
  }
  if (typeof scripts.prepublish === 'string' && scripts.prepublish.trim() !== '') {
    violations.push(v('PKG-006', 'warn', '使用已弃用的 prepublish 脚本：它在 npm install/ci 也会运行，容易误执行构建或发布逻辑', '发布前专用改为 prepublishOnly，打包前构建改为 prepare'))
  }
  const repoUrl = typeof data.repository === 'string' ? data.repository : data.repository?.url
  if (typeof repoUrl !== 'string' || !repoUrl.trim()) {
    violations.push(v('PKG-007', 'warn', '缺少 repository.url，源码来源与 npm provenance 难以关联', '补充 repository.url（与托管仓库精确匹配，如 git+https://github.com/owner/repo.git）'))
  }
  if (typeof data.license !== 'string' || !data.license.trim()) {
    violations.push(v('PKG-008', 'info', '缺少 license 字段，使用方难以确认许可', '使用 SPDX 标识（如 MIT）或 "SEE LICENSE IN <文件名>"；私有包用 UNLICENSED'))
  }
  return { target: 'package', ok: !violations.some((x) => x.severity === 'error'), violations }
}
