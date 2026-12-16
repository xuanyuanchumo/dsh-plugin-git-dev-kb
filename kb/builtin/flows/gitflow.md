---
id: flows/gitflow
title: GitFlow 分支模型与命名规范
type: rule
flow: [gitflow]
stage: [branch, merge, release]
tool: [git]
ci_platform: []
priority: P0
version: 1.0.0
last_reviewed: 2026-11-20
owner: devops-team
authority: practice
tags: [gitflow, 分支模型, 命名]
rule_refs: [BR-001, BR-004]
deprecated_by: null
applies_when: 团队采用 GitFlow（含 develop/release/hotfix）时
---

## 规则

长期分支 main 与 develop。功能分支 `feature/<ISSUE>-<slug>`，发布分支 `release/<x.y>`，热修 `hotfix/<ISSUE>-<slug>`。slug 仅小写字母、数字、连字符，长度 3–40。禁止直接在 main/develop 上开发。

## 正例

```
feature/ABC-123-login-refresh
release/1.4
hotfix/ABC-201-payment-timeout
```

## 反例

```
Feature/Login_Test
my-branch
```

大小写混用、下划线、无 issue 号、无前缀。

## 判定方法

运行 `gitkb_check target=branch`。BR-001 校验前缀与正则，BR-004 拦截受保护分支直推。
