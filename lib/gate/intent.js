/**
 * 写操作意图识别：结构化解析 argv，禁止模糊子串匹配（需求 FR-HOST-01）。
 *
 * 只识别「能拿到待校验文本」的写操作；拿不到文本（如 `git commit` 走编辑器、
 * 无 refspec 的 `git push`）返回 null 交由下游放行，避免误拦。
 * @module lib/gate/intent
 */

import { readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { sessionCwd } from '../cwd.js'
import { isInsideRoot } from '../path-boundary.js'

const GIT_WRITE = new Set(['commit', 'merge', 'rebase', 'tag', 'push', 'cherry-pick', 'revert'])
const GH_PR_WRITE = new Set(['create', 'merge', 'close', 'edit'])
/** `git commit -F` 读取上限：消息文件不应被当成任意大文件读入口。 */
const MAX_MESSAGE_FILE_BYTES = 64 * 1024

/** 极简 shell 分词：尊重单/双引号与反斜杠转义，足够识别 git/gh 子命令与参数。 */
export function tokenizeCommand(command) {
  const tokens = []
  let cur = ''
  let quote = null
  let escaped = false
  for (const ch of String(command)) {
    if (escaped) { cur += ch; escaped = false; continue }
    if (ch === '\\' && quote !== "'") { escaped = true; continue }
    if (quote) {
      if (ch === quote) quote = null
      else cur += ch
      continue
    }
    if (ch === '"' || ch === "'") { quote = ch; continue }
    if (/\s/.test(ch)) {
      if (cur) { tokens.push(cur); cur = '' }
      continue
    }
    cur += ch
  }
  if (cur) tokens.push(cur)
  return tokens
}

/** 取 `-m/--message` 的值，支持 `-m x`、`-mx`、`--message=x`，多段按空行拼接。 */
function collectMessages(argv) {
  const parts = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '-m' || a === '--message') { parts.push(argv[i + 1] ?? ''); i++; continue }
    if (a.startsWith('--message=')) { parts.push(a.slice('--message='.length)); continue }
    if (/^-m./.test(a)) parts.push(a.slice(2))
  }
  return parts.filter(Boolean).join('\n\n').trim()
}

/**
 * 读取 `git commit -F/--file <path>` 的消息文件（只读，大小上限 64 KiB）。
 * 读不到/超大/是目录时返回空串：拿不到文本就放行，不误拦。
 * @param {string[]} argv
 * @param {string} cwd
 */
function collectMessageFile(argv, cwd) {
  const file = readFlag(argv, ['-F', '--file'])
  if (!file || file === '-') return ''
  try {
    const root = path.resolve(cwd)
    const abs = path.isAbsolute(file) ? file : path.resolve(root, file)
    // 只读会话工作区内的消息文件：`-F /etc/shadow` 这类越界路径不读取，直接放行。
    if (abs !== root && !abs.startsWith(root + path.sep)) return ''
    // 符号链接可能在词法上位于工作区内、真实目标却在区外；realpath 再判一次。
    if (!isInsideRoot(root, abs)) return ''
    const st = statSync(abs)
    if (!st.isFile() || st.size > MAX_MESSAGE_FILE_BYTES) return ''
    return readFileSync(abs, 'utf8').trim()
  } catch {
    return ''
  }
}

/** 去掉 flags，返回位置参数。 */
function positionals(argv) {
  return argv.filter((a) => !a.startsWith('-'))
}

/** push 的 refspec → 分支名（去掉 + / refs/heads/ / 远端:分支 形式）。 */
function branchFromRefspec(refspec) {
  if (!refspec) return ''
  const dst = refspec.includes(':') ? refspec.split(':').pop() : refspec
  return dst.replace(/^\+/, '').replace(/^refs\/heads\//, '').trim()
}

/**
 * 从工具调用中识别写操作意图。
 * @param {{ name?: string, toolName?: string, arguments?: unknown, args?: unknown }} exec
 * @returns {{ kind: string, target: string, content: string, argv: string[] }|null}
 */
export function detectWriteIntent(exec) {
  const raw = exec?.arguments ?? exec?.args
  const args = raw && typeof raw === 'object' ? raw : {}
  const command = args.command ?? args.cmd ?? args.script
  if (typeof command !== 'string') return null

  const argv = tokenizeCommand(command)
  if (argv.length === 0) return null

  const bin = argv[0].replace(/\.exe$/i, '')
  const sub = argv[1]

  if (bin === 'git' && GIT_WRITE.has(sub)) {
    if (sub === 'commit') {
      // -F/--file 优先（Git 语义：-F 生效时 -m 不参与消息），其次 -m/--message。
      // cwd 必须取会话工作区：桌面端 process.cwd() 是应用安装目录，不是仓库。
      const cwd = typeof args.cwd === 'string' && args.cwd.trim() !== ''
        ? args.cwd
        : sessionCwd(exec) ?? process.cwd()
      const content = collectMessageFile(argv, cwd) || collectMessages(argv)
      return content ? { kind: 'git-commit', target: 'commit', content, argv } : null
    }
    if (sub === 'push') {
      // git push [remote] [refspec...]：取最后一个位置参数（跳过远端名）。
      const pos = positionals(argv.slice(2))
      const refspec = pos.length >= 2 ? pos[pos.length - 1] : ''
      const content = branchFromRefspec(refspec)
      return content ? { kind: 'git-push', target: 'branch', content, argv } : null
    }
    return null // merge/rebase/tag/cherry-pick/revert：无稳定待校验文本
  }

  if (bin === 'gh' && sub === 'pr' && GH_PR_WRITE.has(argv[2])) {
    if (argv[2] !== 'create') return null
    const title = readFlag(argv, ['--title', '-t'])
    const body = readFlag(argv, ['--body', '-b']) || String(args.body ?? '')
    const content = [title, body].filter(Boolean).join('\n')
    return content ? { kind: 'gh-pr-create', target: 'pr', content, argv } : null
  }

  if (bin === 'glab' && sub === 'mr' && argv[2] === 'create') {
    const title = readFlag(argv, ['--title', '-t'])
    const body = readFlag(argv, ['--description', '-d']) || String(args.body ?? '')
    const content = [title, body].filter(Boolean).join('\n')
    return content ? { kind: 'glab-mr-create', target: 'pr', content, argv } : null
  }

  return null
}

/** 读取 `--flag value` / `--flag=value` 形式的值。 */
function readFlag(argv, names) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    for (const n of names) {
      if (a === n) return argv[i + 1] ?? ''
      if (a.startsWith(`${n}=`)) return a.slice(n.length + 1)
    }
  }
  return ''
}
