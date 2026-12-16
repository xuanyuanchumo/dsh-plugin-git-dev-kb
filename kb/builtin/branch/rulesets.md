---
id: branch/rulesets
title: 仓库 Rulesets：分支/标签/推送规则叠加与最小绕过
type: rule
flow: [any]
stage: [branch, merge, release]
tool: [github, gh]
ci_platform: [github]
priority: P1
version: 1.0.0
last_reviewed: 2026-12-16
owner: devops-team
authority: official
sources: [https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets, https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets]
tags: [rulesets, branch-protection, tag-protection, 门禁]
rule_refs: [BR-004]
deprecated_by: null
applies_when: 配置或审计 GitHub 分支/标签/推送保护、规则叠加与绕过权限时
---

## 规则

GitHub Rulesets 同时覆盖分支、标签与推送：分支/标签 ruleset 用 `fnmatch` 选中目标（如 `main`、`v*`、`releases/**/*`），可要求 PR、审批、状态检查（strict 要求分支最新；loose 不要求，但合并后仍可能失败）、线性历史、签名提交、禁止删除/强推；标签 ruleset 用来冻结 `v*` 发布标签（禁止更新、删除、强推），与附注签名标签配合。状态检查可指定预期来源 App（需 `statuses:write` 且最近提交过 check run），防止任意写权限账号伪造 check。

多个 ruleset 与旧版 branch protection 会**叠加执行**，没有优先级；同一规则冲突时取最严格版本。Rulesets 对所有读权限开放可见，便于审计而无需管理员权限。**绕过权限只给极少数 break-glass 身份**（指定团队或 GitHub App），不要给整个管理员角色；push ruleset 的绕过权限对根仓库及其整个 fork 网络生效。私有/内部仓库可用 push ruleset 限制文件路径、扩展名、路径长度和文件大小；`Require secret scanning alerts are resolved` 可阻止含未解决密钥告警的 PR 合并（公开预览）。基线保护见 `branch/protected-baseline`，发布标签约束见 `release/tags-releases`。

## 正例

```
Ruleset: protect-main (Active)
- Require a pull request before merging (1 approval, dismiss stale)
- Require status checks: ci / verify (strict, expected source: GitHub Actions)
- Require linear history / signed commits
- Block force pushes; Restrict deletions
Ruleset: protect-release-tags (Active)
- Target: v*  → Restrict updates/deletions; Block force pushes
Bypass: 仅 release-app（GitHub App）；没有团队级绕过
```

## 反例

```
只在经典 branch protection 上勾选状态检查，未启用 ruleset，标签 v* 可随时覆盖
给所有 repository admin 永久 bypass，且允许管理员绕过环境/规则
依赖“any source”的必需状态检查，任何写权限账号都能伪造绿灯
```

## 判定方法

`gh api repos/{owner}/{repo}/rulesets` 列出规则集与 bypass actors，`gh api repos/{owner}/{repo}/rules/branches/main` 查看实际生效规则；`gh ruleset check main` 可核对本地分支适用规则；`gitkb_check target=branch` 做命名层校验，保护配置由平台侧兜底。本插件只读离线，不改平台规则。
