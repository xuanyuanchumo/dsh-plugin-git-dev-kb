---
id: commits/hooks
title: Git 本地钩子：pre-commit / commit-msg / pre-push 与 CI 兜底
type: rule
flow: [any]
stage: [commit, ci]
tool: [git]
ci_platform: [github]
priority: P1
version: 1.0.0
last_reviewed: 2026-12-16
owner: devops-team
authority: official
sources: [https://git-scm.com/book/en/v2/Customizing-Git-Git-Hooks]
tags: [hooks, pre-commit, commit-msg, pre-push, 本地校验]
rule_refs: [CC-001, CC-002, CC-006, SEC-001]
deprecated_by: null
applies_when: 想在本地提交前做格式/密钥/提交信息校验，或设计客户端与服务端门禁时
---

## 规则

Git 钩子分客户端（`pre-commit`、`prepare-commit-msg`、`commit-msg`、`post-commit`、`pre-push` 等）与服务端（`pre-receive`、`update`、`post-receive`）。`.git/hooks/` 不随仓库分发，应把脚本放到版本化目录（如 `.githooks/`）并用 `git config core.hooksPath .githooks` 或项目约定的安装脚本启用；Husky / Lefthook 等管理器只是包装，核心是脚本可复现、可审查。

推荐分工：`pre-commit` 跑 lint/格式化/空白/密钥快速扫描，`commit-msg` 校验 Conventional Commits 与 `BREAKING CHANGE` 脚注，`pre-push` 跑快速相关测试；单次钩子保持数秒内，失败信息给出可执行的修复命令。**钩子可被 `git commit --no-verify` 绕过，绝不能作为唯一门禁**：CI 与分支保护（`gitkb_check` / 平台必需检查）必须执行同一套提交、密钥与测试规则。服务端 `pre-receive` 可拒绝非快进与做访问控制，但托管平台优先用 rulesets / CI 代替自建服务端钩子。

## 正例

```sh
git config core.hooksPath .githooks
# .githooks/pre-commit：检查行尾/空白并扫描明文令牌
# .githooks/commit-msg：校验 Conventional Commits 格式与 breaking footer
# .githooks/pre-push：运行 npm test --silent
```

## 反例

```
把脚本只放在 .git/hooks/pre-commit（clone 后不存在，无法审计）
把 pre-commit 当唯一防线，CI 不检查提交信息与密钥
日常流程默认使用 git commit --no-verify 绕过钩子
```

## 判定方法

`git config --get core.hooksPath` 与查看版本化钩子目录确认已接入；`git log -1 --format=%B` 复核提交信息。插件侧用 `gitkb_check target=commit` 检查与钩子相同的 CC-001/002/006 规则，用 `gitkb_check target=secret` 检查 SEC-001；钩子本身是本地约定，本插件只读，不安装、不修改 hooks。
