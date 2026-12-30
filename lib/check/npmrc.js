/**
 * .npmrc 配置安全校验（npm / pnpm 官方认证与配置规范）。纯函数，零依赖。
 * 规则口径见知识条目 security/npmrc-hardening；只做静态文本检查，不读取用户级文件也不联网。
 * @module lib/check/npmrc
 */

const DOC = 'security/npmrc-hardening'
const PLACEHOLDER_RE = /^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/
const LOOPBACK_HTTP_RE = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i

function v(rule_id, severity, message, fix_hint) {
  return { rule_id, severity, message, doc_ref: DOC, fix_hint }
}

/** 解析 .npmrc 行：跳过空行与 #/; 注释，取首个 '=' 分隔键值并去除成对引号。 */
function parseLines(text) {
  const out = []
  const lines = String(text ?? '').split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim()
    if (!raw || raw.startsWith('#') || raw.startsWith(';')) continue
    const eq = raw.indexOf('=')
    if (eq <= 0) continue
    const rawKey = raw.slice(0, eq).trim()
    let value = raw.slice(eq + 1).trim()
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1).trim()
    }
    out.push({ line: i + 1, key: rawKey.toLowerCase(), value })
  }
  return out
}

const isCredentialKey = (key) =>
  key === '_authtoken' || key.endsWith(':_authtoken') ||
  key === '_auth' || key.endsWith(':_auth') ||
  key === '_password' || key.endsWith(':_password')

const isRegistryKey = (key) => key === 'registry' || key.endsWith(':registry')

/**
 * @param {string} content .npmrc 文本
 * @returns {{ target: string, ok: boolean, violations: object[] }}
 */
export function checkNpmrc(content) {
  const entries = parseLines(content)
  const violations = []
  let placeholderUsed = false
  let hasRegistry = false

  for (const { key, value } of entries) {
    if (isCredentialKey(key) && value) {
      if (PLACEHOLDER_RE.test(value)) {
        placeholderUsed = true
      } else {
        violations.push(v('NPMRC-001', 'error', `疑似明文凭据：${key} 不是 \${ENV} 环境变量占位符`, '删除仓库内明文令牌/密码，改由 CI 或用户级 ~/.npmrc / auth.ini 注入（如 _authToken=${NPM_TOKEN}）'))
      }
      continue
    }
    if ((key === 'strict-ssl' || key === 'strictssl') && value.toLowerCase() === 'false') {
      violations.push(v('NPMRC-002', 'error', 'strict-ssl=false 关闭了 registry HTTPS 证书校验，易受中间人攻击', '删除 strict-ssl=false；内网 CA 请用 cafile/ca 显式信任'))
      continue
    }
    if (isRegistryKey(key) && value) {
      hasRegistry = true
      if (/^http:\/\//i.test(value)) {
        if (LOOPBACK_HTTP_RE.test(value)) {
          violations.push(v('NPMRC-004', 'warn', `registry 使用本机明文 HTTP（${key}），仅适合本地开发`, '本地私有源仅限回环地址；团队/CI 改用 HTTPS registry'))
        } else {
          violations.push(v('NPMRC-003', 'error', `registry 使用明文 HTTP（${key}）：${value}`, '改为 https:// registry；传输路径上的包内容与认证令牌可能被窃听或篡改'))
        }
      } else if (PLACEHOLDER_RE.test(value)) {
        placeholderUsed = true
      }
      continue
    }
    if (key === 'tokenhelper' || key.endsWith(':tokenhelper')) {
      violations.push(v('NPMRC-007', 'warn', `项目 .npmrc 声明了 tokenHelper（${key}），pnpm 只信任用户级认证文件中的 tokenHelper`, '将 tokenHelper 移到用户级 auth.ini/~/.npmrc，不要把可执行凭据助手提交进仓库'))
    }
  }

  if (placeholderUsed) {
    violations.push(v('NPMRC-005', 'info', '配置使用 ${ENV} 凭据/地址占位符：npm 会展开环境变量，但 pnpm 不展开项目 .npmrc 的 auth/registry 变量', 'pnpm 场景把令牌放到用户级 .npmrc/auth.ini 或使用 pnpm_config__auth；CI 可让 setup-node 写入用户级 .npmrc'))
  }
  if (!hasRegistry) {
    violations.push(v('NPMRC-006', 'info', '未显式设置 registry，将继承用户/全局配置（可能指向镜像或私有源）', '发布仓库在项目 .npmrc 固定 registry=https://registry.npmjs.org/，或在命令/CI 显式指定 --registry'))
  }
  return { target: 'npmrc', ok: !violations.some((x) => x.severity === 'error'), violations }
}
