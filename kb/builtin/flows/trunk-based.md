---
id: flows/trunk-based
title: 主干开发（Trunk-Based Development）与短生命周期分支
type: rule
flow: [trunk]
stage: [branch, merge]
tool: [git]
ci_platform: []
priority: P1
version: 1.0.0
last_reviewed: 2026-12-03
owner: devops-team
authority: practice
tags: [trunk, 主干开发, 短分支, 特性开关]
rule_refs: [BR-001, BR-004]
deprecated_by: null
applies_when: 团队采用单主干、频繁集成、用特性开关隔离未完成功能时
---

## 规则

所有开发者向同一条主干（main）提交，分支生命周期以「小时到 1–2 天」计，禁止长期并行分支。未完成功能用特性开关（feature flag）隐藏，而不是靠长分支隔离。每次合并前必须与主干同步并跑通 CI。

## 正例

```
git switch -c feature/ABC-123-login-refresh
# 当天完成、PR、合并、删除分支
```

## 反例

```
feature/big-refactor-2026q4   # 存续数月，长期偏离主干
```

分支存活越久，合并冲突与集成风险指数上升。

## 判定方法

`gitkb_repo_scan` 识别 flow=trunk 后，`gitkb_check target=branch` 校验命名；分支年龄需团队在 PR 层用「超过 3 天未更新」提醒（本插件不读时间戳，避免误判时区）。
