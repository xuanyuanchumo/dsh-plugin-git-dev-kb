---
id: commits/breaking-change
title: 破坏性变更的声明（! 与 BREAKING CHANGE 脚注）
type: rule
flow: [any]
stage: [commit]
tool: [git]
ci_platform: []
priority: P0
version: 1.0.0
last_reviewed: 2026-12-03
owner: devops-team
authority: official
sources: [https://www.conventionalcommits.org/en/v1.0.0/]
tags: [commit, breaking-change, semver]
rule_refs: [CC-001, CC-006]
deprecated_by: null
applies_when: 提交引入不兼容的 API 或行为变更时
---

## 规则

破坏性变更必须可被工具识别：在 type/scope 后加 `!`（如 `feat(api)!: ...`），并在脚注写 `BREAKING CHANGE: <说明>`。`!` 表示「有破坏性变更」，脚注负责说明「破坏了什么、如何迁移」。`BREAKING CHANGE` 只允许出现在脚注，不得写进 subject。

## 正例

```
feat(api)!: 移除 v1 分页参数

BREAKING CHANGE: 删除 page/size，改用 cursor 分页；调用方需替换参数。
```

## 反例

```
feat(api): BREAKING CHANGE 移除 v1 分页参数
```

把 `BREAKING CHANGE` 塞进 subject：发布工具无法识别，迁移说明也丢失。

## 判定方法

`gitkb_check target=commit`：CC-006 在 subject 含 `!` 但无 `BREAKING CHANGE:` 脚注时告警；subject 出现 `BREAKING CHANGE` 判 error。SemVer 映射：`!`/脚注 → MAJOR，`feat` → MINOR，`fix` → PATCH。
