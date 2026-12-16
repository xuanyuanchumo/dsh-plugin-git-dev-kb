---
id: anti-patterns/direct-push-main
title: 反模式：直接向主干推送
type: anti-pattern
flow: [any]
stage: [branch, merge]
tool: [git]
ci_platform: []
priority: P0
version: 1.0.0
last_reviewed: 2026-11-20
owner: devops-team
authority: mixed
sources: [https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches, https://git-scm.com/docs/gitworkflows]
tags: [反模式, 主干, 保护分支]
rule_refs: [BR-004]
deprecated_by: null
applies_when: 试图直接在 main/master/develop 上提交或推送时
---

## 规则

禁止直接在受保护分支（main/master/develop）上开发或推送。所有变更须经 feature 分支 + PR + CI。

## 正例

```
git switch -c feature/ABC-123-login-refresh
# 开发、提交、推送、开 PR
```

## 反例

```
git checkout main
git commit -am "hotfix"
git push origin main
```

绕过评审与 CI，污染主干历史。

## 判定方法

`gitkb_check target=branch` 对 main/develop 报 BR-004 error；开启门禁后 `git push origin main` 会被拦截。
