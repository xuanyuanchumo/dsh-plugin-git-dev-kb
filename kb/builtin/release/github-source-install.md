---
id: release/github-source-install
title: GitHub 源码安装：SSH over 443、Git 重写与 pnpm 拉取链路
type: rule
flow: [any]
stage: [setup, ci]
tool: [git, pnpm, github, dsh]
ci_platform: [github-actions]
priority: P1
version: 1.0.0
last_reviewed: 2026-12-30
owner: devops-team
authority: mixed
sources: [https://docs.github.com/en/authentication/troubleshooting-ssh/using-ssh-over-the-https-port, https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints, https://git-scm.com/docs/git-config, https://pnpm.io/package-sources, https://pnpm.io/settings/build]
tags: [github, pnpm, git, ssh, install, network, dsh, allowbuilds]
rule_refs: []
deprecated_by: null
applies_when: 通过 github:owner/repo 或 Git 依赖安装 DSH 插件/前端包，或本机 github.com:443 HTTPS 超时/连接重置时
---

## 规则

**官方规范（GitHub Docs、Git SCM、pnpm Docs）**：

1. **SSH over HTTPS 端口（443）**：GitHub 支持经 `ssh.github.com:443` 提供 SSH。先用 `ssh -T -p 443 git@ssh.github.com` 验证（成功只返回认证问候、无 shell）；客户端在 `~/.ssh/config` 写 `Host github.com` / `HostName ssh.github.com` / `Port 443` / `User git`，或直接使用 `ssh://git@ssh.github.com:443/owner/repo.git`。首次连接必须对照 GitHub 公布的 SSH 主机密钥指纹核对 `known_hosts`；不得使用 `StrictHostKeyChecking=no`。GitHub Enterprise Server 不适用该端口。
2. **Git URL 重写**：`url.<base>.insteadOf` 把匹配前缀的 URL 前缀替换为 `<base>` 开头，多条命中取**最长前缀**。`git config --global url."ssh://git@ssh.github.com:443/owner/repo.git".insteadOf "https://github.com/owner/repo.git"`（同时配无 `.git` 前缀）可让 Git 自动把 HTTPS fetch 转 SSH 443；重写只放在用户级本机配置，不写进仓库 `.git/config` 或 CI。
3. **pnpm Git 依赖与 prepare**：`github:owner/repo` 的解析/拉取由 pnpm 决定（tarball 或 Git）；走 Git 拉取时使用 Git 自身的传输、代理与 URL 重写，与 Node/HTTP HEAD 预检不是同一链路。pnpm 10.26+ 对 Git 托管包的 `prepare` 要求显式 `allowBuilds`，键必须精确匹配 Git 来源（如 `包名@git+https://github.com/owner/repo.git` 或对应 `git+ssh` 的 commit/URL；Git URL 保留 `git@` 用户名，tarball 地址为 codeload）；禁止 `dangerouslyAllowAllBuilds`。生产/CI 优先 npm tarball 或固定 tag/commit 的源码包，避免浮动 HEAD 与主机特定重写。
4. **诊断与回退**：分别验证 HTTPS 443、SSH 22、SSH 443；最终以实际 `git ls-remote` 或 pnpm 拉取路径为准，而不是只看 HTTPS 预检通过。HTTPS 出现 20s 级超时/连接重置而 SSH 443 可用时，为本仓库配用户级重写并验证隔离安装副本（版本、单挂载层、`lib/client.js`）；探测设 `GIT_TERMINAL_PROMPT=0`、BatchMode、ConnectTimeout，结束后清理临时 profile。

**团队实践（本项目）**：

- 0.19.0 新增 `npm run install:github:check`（只读、零外网）与 `-- --probe`（真实 `git ls-remote` 经 Git 重写验证 pnpm 拉取链路）；输出脱敏的生效重写、`ssh -G` 生效 host/port/user 与错误分类（timeout/host_key/auth/dns/refused/network_reset/not_found）。
- 2026-12-30 真实宿主验证记录：本机 `github.com:443` HTTPS 为 20–21s 超时/连接重置、SSH 443 正常；隔离宿主报告源码安装 PASS 63.3s（预检 + SSH 443 + pnpm 拉取 + prepare），本机复测配重写后 8.8s 安装成功（0.18.0、`lib/client.js` 存在，临时 profile 已清理）。即使预检偶发通过，pnpm 自身 Git fetch 仍可能在同一 HTTPS 链路失败。
- 排障口令：`npm run install:github:check -- --probe`；检查 `git config --get-regexp '^url\..*\.insteadof$'`、`ssh -G github.com`、`git ls-remote --heads https://github.com/owner/repo.git`。

## 正例

```ini
# ~/.gitconfig（仅用户级、本仓库专用；首次连接先核对 GitHub 官方主机指纹）
[url "ssh://git@ssh.github.com:443/xuanyuanchumo/dsh-plugin-git-dev-kb.git"]
    insteadOf = https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb.git
    insteadOf = https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb
```

```bash
ssh -T -p 443 git@ssh.github.com     # 核对指纹后应返回 successfully authenticated
npm run install:github:check -- --probe
dsh plugin --profile verify-src add github:xuanyuanchumo/dsh-plugin-git-dev-kb#v0.19.0
```

## 反例

- 只跑 `curl -I https://github.com` 或 HTTPS HEAD 预检就判定 pnpm 的 Git fetch 可用；预检与 Git 实际传输/代理/insteadOf 不一致。
- 在仓库 `.git/config`、提交的 `.npmrc` 或 CI 里写本机 SSH 重写；或关闭 `StrictHostKeyChecking` 跳过主机指纹校验。
- 在无法保证 GitHub HTTPS 的机器上反复重试浮动 `github:owner/repo`，既不固定 commit/tag，也不回退 npm tarball。
- 用 `dangerouslyAllowAllBuilds=true` 代替按精确 Git 来源的 `allowBuilds`。

## 判定方法

1. `npm run install:github:check -- --probe` 返回 `ok:true`，`transport=ssh` 且 `effectivePort=443`（或直连 HTTPS 的 `git ls-remote` 实际成功）。
2. 隔离 profile 实际安装后核对版本、`--dump-config` 单挂载层、`lib/client.js` 存在，并清理临时目录。
3. 主机相关重写只存在于用户级 `~/.gitconfig`/`~/.ssh/config`；仓库与 CI 无本机重写、无 `StrictHostKeyChecking=no`。
4. `allowBuilds` 只授权精确 Git 来源；生产/CI 使用 npm tarball 或固定 tag/commit。
