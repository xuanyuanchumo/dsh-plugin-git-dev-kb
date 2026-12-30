/**
 * GitHub 源码安装诊断纯函数（零依赖、无 IO）。
 * 供 scripts/check-github-source-install.mjs 与单测复用：
 * - 解析并模拟 git 的 url.<base>.insteadOf 最长前缀重写；
 * - 归一化 ssh -G 输出；
 * - URL 脱敏与 git/ssh 错误分类。
 */

/** 从 package.json repository.url 提取 owner/repo（兼容 git+https / https / ssh）。 */
export function extractRepoSlug(repoUrl) {
  const raw = String(repoUrl ?? '').trim().replace(/^git\+/i, '')
  if (!raw) return null
  let pathname = ''
  try {
    pathname = new URL(raw).pathname
  } catch {
    const m = /^([^@/\s]+@)?[^:/\s]+:(.+)$/.exec(raw)
    if (m) pathname = m[2]
    else if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(raw)) pathname = raw
    else return null
  }
  const parts = pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean)
  if (parts.length < 2) return null
  const repo = parts[parts.length - 1].replace(/\.git$/i, '')
  const owner = parts[parts.length - 2]
  return owner && repo ? { owner, repo, slug: `${owner}/${repo}` } : null
}

/** 规范化目标仓库的 HTTPS Git URL（owner/repo 或完整 URL 均可，缺省回退到仓库 URL）。 */
export function buildHttpsUrl(repoUrl, defaultRepoUrl = '') {
  const raw = String(repoUrl || defaultRepoUrl || '').trim()
  if (/^https:\/\//i.test(raw)) return raw.endsWith('.git') ? raw : `${raw}.git`
  const slug = extractRepoSlug(raw)
  return slug ? `https://github.com/${slug.slug}.git` : ''
}

/** 解析 `git config --get-regexp '^url\..*\.insteadof$'` 的输出。 */
export function parseGitUrlRewrites(output) {
  const rules = []
  for (const raw of String(output ?? '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const m = /^url\.(.+)\.insteadof\s+(.+)$/i.exec(line)
    if (!m) continue
    const prefix = m[2].trim()
    if (m[1] && prefix) rules.push({ base: m[1], prefix })
  }
  return rules
}

/** 按 Git 官方语义执行 url.<base>.insteadOf 重写：多个前缀命中时取最长前缀。 */
export function matchRewrite(url, rules) {
  const target = String(url ?? '')
  let best = null
  for (const rule of rules ?? []) {
    if (!rule?.base || !rule?.prefix) continue
    if (!target.startsWith(rule.prefix)) continue
    if (!best || rule.prefix.length > best.prefix.length) best = rule
  }
  if (!best) return { url: target, rule: null }
  return {
    url: best.base + target.slice(best.prefix.length),
    rule: { base: best.base, prefix: best.prefix },
  }
}

/** URL 脱敏：隐藏 user:password，去掉 query/hash，保留 scheme/host/port/path 用于诊断展示。 */
export function sanitizeUrl(raw) {
  const text = String(raw ?? '').trim()
  if (!text) return ''
  const normalized = text.replace(/^git\+/i, '')
  try {
    const u = new URL(normalized)
    if (u.password) u.password = '***'
    u.search = ''
    u.hash = ''
    return u.toString()
  } catch {
    return text
      .replace(/:\/\/[^/@\s]+@/, (m) => (m.includes(':') ? '://***@' : m))
      .replace(/[?#][^\s]*$/, '')
  }
}

/** 解析 `ssh -G <host>` 输出，取首个 hostname/port/user 并收集 identityfile（仅供本地提示）。 */
export function summarizeSshG(output) {
  const cfg = { hostname: null, port: null, user: null, identityFiles: [] }
  for (const raw of String(output ?? '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const space = line.search(/\s/)
    if (space <= 0) continue
    const key = line.slice(0, space).toLowerCase()
    const value = line.slice(space + 1).trim()
    if (key === 'hostname' && !cfg.hostname) cfg.hostname = value
    else if (key === 'port' && !cfg.port) cfg.port = value
    else if (key === 'user' && !cfg.user) cfg.user = value
    else if (key === 'identityfile' && value) cfg.identityFiles.push(value)
  }
  return cfg
}

/** 将 git/ssh 失败文本归类，避免把网络失败误判成仓库或配置问题。 */
export function classifyGitError(stderr, timedOut = false) {
  const text = String(stderr ?? '')
  if (timedOut || /timed out|operation timed out|timeout/i.test(text)) return 'timeout'
  if (/host key verification failed|remote host identification has changed|no matching host key/i.test(text)) return 'host_key'
  if (/permission denied|authentication failed|publickey/i.test(text)) return 'auth'
  if (/could not resolve host|name or service not known/i.test(text)) return 'dns'
  if (/connection refused/i.test(text)) return 'refused'
  if (/connection reset|rpc failed|early eof|empty reply|ssl|tls|handshake|unexpected disconnect/i.test(text)) return 'network_reset'
  if (/repository not found|does not appear to be a git repository|not found/i.test(text)) return 'not_found'
  return 'unknown'
}

/** 脱敏单行诊断文本（用于 stderr 摘要，避免泄露凭证化 URL）。 */
export function sanitizeDetail(text, max = 240) {
  const oneLine = String(text ?? '').replace(/\s+/g, ' ').trim()
  const masked = oneLine.replace(/:\/\/[^/@\s]+@/g, (m) => (m.includes(':') ? '://***@' : m))
  return masked.length > max ? `${masked.slice(0, max - 1)}…` : masked
}
