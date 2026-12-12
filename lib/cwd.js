/**
 * 会话工作目录解析。
 *
 * 宿主进程的 `process.cwd()` 是**应用安装目录**（桌面端尤其如此），不是用户工作区；
 * 仓库配置 `.dsh/git-dev-kb.yml` 必须按会话 cwd 查找，否则桌面端配置永不生效。
 *
 * 官方契约里 `ToolExecutionInput` 没有 cwd 字段，cwd 在 `SessionHeader.cwd` 上，
 * 经 `exec.agent` 可达。此处用鸭子类型多重回退，不绑定任何宿主内部字段形状，
 * 宿主后续调整属性名时仍能降级到 `process.cwd()` 而不崩。
 * @module lib/cwd
 */

/**
 * 从执行上下文读取会话 cwd。
 * @param {any} exec ToolRunContext（可能为 undefined，如纯离线调用）
 * @returns {string|null} 绝对路径；不可得时 null
 */
export function sessionCwd(exec) {
  const agent = exec?.agent
  const candidates = [
    agent?.session?.header?.cwd,
    agent?.session?.cwd,
    agent?.header?.cwd,
    agent?.cwd,
    exec?.session?.header?.cwd,
    exec?.cwd,
  ]
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim() !== '') return candidate
  }
  return null
}

/**
 * 解析本工具调用应使用的工作目录：显式参数 > 会话 cwd > 进程 cwd。
 * @param {any} exec
 * @param {any} [args] 工具入参，可含 cwd / repo_path
 * @returns {string}
 */
export function resolveCwd(exec, args) {
  for (const value of [args?.cwd, args?.repo_path]) {
    if (typeof value === 'string' && value.trim() !== '') return value
  }
  return sessionCwd(exec) ?? process.cwd()
}
