/**
 * 只读 git 执行器（FR-HOST-08 的单一实现）。
 *
 * 三条纪律：
 *   1. argv 数组，**绝不经 shell**；只跑查询类子命令（rev-parse / log / diff / status）。
 *   2. 优先宿主 `ctx.subprocess.spawn`（显式 stdio / graceMs / AbortSignal）；服务缺失或抛错时
 *      降级 `node:child_process.execFileSync` 并 **WARN 一次**（不刷屏）。
 *   3. 任何失败都返回 `{ ok:false, error }`，不抛异常——上层据此降级，不让 git 缺失拖垮工具。
 *
 * @module lib/git-run
 */

import { execFileSync } from 'node:child_process'

/** 默认超时：仓库元数据查询都是毫秒级，给 2s 足够，避免卡住交互。 */
export const GIT_TIMEOUT_MS = 2000
/** 默认 stdout 上限：diff 可能很大，默认 256KB，调用方按需覆盖。 */
export const GIT_MAX_BYTES = 256 * 1024

let warnedFallback = false

/**
 * 执行一条只读 git 命令。
 * @param {string[]} argv 形如 `['git','rev-parse','--abbrev-ref','HEAD']`
 * @param {{ cwd?: string, host?: { subprocess?: any, logger?: any }, maxBytes?: number, timeoutMs?: number }} [opts]
 * @returns {Promise<{ ok: boolean, text: string, code: number|null, via: 'subprocess'|'child_process'|'none', error: string|null, truncated: boolean }>}
 */
export async function runGit(argv, opts = {}) {
  const cwd = opts.cwd ?? process.cwd()
  const host = opts.host ?? {}
  const maxBytes = opts.maxBytes ?? GIT_MAX_BYTES
  const timeoutMs = opts.timeoutMs ?? GIT_TIMEOUT_MS
  if (!Array.isArray(argv) || argv.length === 0) {
    return { ok: false, text: '', code: null, via: 'none', error: 'argv 为空', truncated: false }
  }

  if (typeof host.subprocess?.spawn === 'function') {
    try {
      const handle = host.subprocess.spawn({
        argv: [...argv],
        cwd,
        stdio: { stdin: 'ignore', stdout: { maxBytes }, stderr: { maxBytes: 8192 } },
        graceMs: 1000,
        signal: AbortSignal.timeout(timeoutMs),
      })
      const settled = await handle.done
      const stdout = handle.collected?.stdout?.readFrom(0)
      const text = String(stdout?.text ?? '')
      // 退出码可能挂在 handle 上，也可能只在 done 的结算值里（宿主版本差异）：两处都认。
      const rawCode = Number.isFinite(handle.exitCode) ? handle.exitCode : settled?.exitCode
      const code = Number.isFinite(rawCode) ? rawCode : null
      const stderr = String(handle.collected?.stderr?.readFrom(0)?.text ?? '').trim()
      // 退出码未知时不妄判失败：有输出即视为成功，只有在既无输出又无退出码时才报错。
      const ok = code === null ? text.length > 0 && stderr === '' : code === 0
      return {
        ok,
        text,
        code,
        via: 'subprocess',
        error: ok ? null : stderr || (code === null ? 'exit code 未知且无输出' : `exit ${code}`),
        truncated: stdout?.truncated === true,
      }
    } catch (err) {
      // 服务在但调用失败：按「本命令失败」处理，不重复降级执行（避免双跑副作用与时序漂移）。
      return { ok: false, text: '', code: null, via: 'subprocess', error: err instanceof Error ? err.message : String(err), truncated: false }
    }
  }

  // 降级 WARN 在尝试前打：即使 git 不可用，也要让宿主日志能解释「为什么走了 child_process」。
  if (!warnedFallback) {
    warnedFallback = true
    host.logger?.warn?.('git-dev-kb: ctx.subprocess 不可用，已降级 node:child_process 只读执行 git（FR-HOST-08）')
  }
  try {
    const text = execFileSync(argv[0], argv.slice(1), {
      cwd,
      timeout: timeoutMs,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      maxBuffer: maxBytes,
    })
    return { ok: true, text, code: 0, via: 'child_process', error: null, truncated: false }
  } catch (err) {
    return {
      ok: false,
      text: '',
      code: typeof err?.status === 'number' ? err.status : null,
      via: 'child_process',
      error: err instanceof Error ? err.message : String(err),
      truncated: false,
    }
  }
}

/** 测试用：重置「降级 WARN 只打一次」的标记。 */
export function resetGitWarnState() {
  warnedFallback = false
}
