---
id: flows/github-flow
title: GitHub Flow 轻量分支模型
type: rule
flow: [github-flow]
stage: [branch, merge]
tool: [git]
ci_platform: []
priority: P1
version: 1.0.0
last_reviewed: 2026-11-20
owner: devops-team
authority: official
sources: [https://docs.github.com/en/get-started/using-github/github-flow]
tags: [github-flow, 分支模型, trunk]
rule_refs: [BR-001]
deprecated_by: null
applies_when: 团队采用单主干加短生命周期 feature 分支时
---

## 规则

仅一条长期分支 main（始终可部署）。所有变更走 `feature/<ISSUE>-<slug>` 短分支，经 PR 评审与 CI 后合入 main，合入即删除分支。无 develop/release 长期分支。

## 正例

```
feature/ABC-123-login-refresh
```

## 反例

```
develop
release/1.4
```

GitHub Flow 不保留这些长期分支。

## 判定方法

运行 `gitkb_repo_scan` 确认 flow=github-flow，再 `gitkb_check target=branch`。
