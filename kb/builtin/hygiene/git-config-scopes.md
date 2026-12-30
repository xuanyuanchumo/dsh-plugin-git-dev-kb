---
id: hygiene/git-config-scopes
title: Git 配置分层：system/global/local/worktree 与 includeIf 条件包含
type: rule
flow: [any]
stage: [setup, review]
tool: [git]
ci_platform: []
priority: P1
version: 1.0.0
last_reviewed: 2026-12-30
owner: devops-team
authority: official
sources: [https://git-scm.com/docs/git-config, https://git-scm.com/book/en/v2/Customizing-Git-Git-Configuration]
tags: [git, git-config, includeIf, safe.directory, ssh, 本机配置]
rule_refs: []
deprecated_by: null
applies_when: 配置多身份/多组织 Git 环境、排查配置覆盖顺序或避免提交本机特定设置时
---

## 规则

**官方规范（Git SCM / Pro Git）**：

- **配置范围与优先级**：`--system`（`/etc/gitconfig` 或 Git for Windows 的 `etc/gitconfig`）→ `--global`（`~/.gitconfig` 或 `$XDG_CONFIG_HOME/git/config`）→ `--local`（仓库 `.git/config`）→ `--worktree`（启用 `extensions.worktreeConfig` 时的 `.git/config.worktree`）。后者覆盖前者；同一范围后写覆盖先写。工作副本（worktree）中 `worktree` 配置可覆盖仓库级配置而不影响其他 worktree。
- **include**：`[include] path = <file>` 无条件包含；相对路径相对于包含它的配置文件解析，可嵌套（Git 限制包含深度防环）。
- **includeIf 条件包含**：`[includeIf "gitdir:<pattern>"] path = ...` 按仓库路径匹配（`gitdir/i:` 忽略大小写；以 `/` 结尾自动补 `**`）；`onbranch:<pattern>` 按当前分支；`hasconfig:remote.*.url:<pattern>` 按 remote URL 匹配（可用于按主机/组织选择身份或 SSH 配置）。被包含文件中的配置参与计算，且与包含它的配置同属一个有效范围。
- **本机特定设置不要进入共享仓库**：`user.email`/`user.name`、`signingkey`、`core.sshCommand`、`url.<base>.insteadOf`、`credential.helper`、`safe.directory` 属于个人/机器环境，应放 `--global` 或工作副本配置（及 `includeIf` 分组织文件），不要写进仓库脚本、提交的 `.npmrc`、CI 或示例配置中要求所有人生效。
- **safe.directory**：Git 默认拒绝打开属主与当前用户不一致的仓库（dubious ownership）；`safe.directory` 仅应逐条加入确需信任的精确路径，禁止用 `*` 全局放开。

## 正例

```ini
# ~/.gitconfig（仅用户级）
[user]
  name = Dev
  email = dev@personal.example
[includeIf "gitdir/i:~/work/"]
  path = ~/.config/git/work.gitconfig
```

```bash
git config --show-origin --show-scope --get user.email
git config --show-origin --show-scope --list
git config --global --get-all safe.directory
```

## 反例

- 在仓库脚本或 CI 模板里硬编码 `url."ssh://git@ssh.github.com:443/..."`、`core.sshCommand` 或某人的 `user.email`。
- 执行 `git config --global --add safe.directory '*'` 掩盖属主告警；把 `include.path` 指向可被仓库内容替换的路径并在全局配置加载。
- 排障时只看 `git config --get` 而不看 `--show-origin`，误以为仓库级覆盖了全局配置。

## 判定方法

`git config --show-origin --show-scope --get <key>` 定位生效来源；`git config --get-regexp '^include(if)?\.'` 核对包含规则；`git config --global --get-all safe.directory` 确认没有 `*`；本机重写按 `release/github-source-install` 与 `hygiene/gitignore` 的边界核验（只存在于用户级）。
