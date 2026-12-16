---
id: pr/pr-template
title: PR 标题与描述必填规范
type: rule
flow: [any]
stage: [pr, review]
tool: [git, github]
ci_platform: []
priority: P0
version: 1.0.0
last_reviewed: 2026-11-20
owner: devops-team
authority: mixed
sources: [https://docs.github.com/en/get-started/using-github/github-flow]
tags: [pr, 评审, 模板]
rule_refs: [PR-001, PR-002, PR-003, PR-004]
deprecated_by: null
applies_when: 创建或评审 Pull Request 时
---

## 规则

PR 标题须含 type 前缀（同 commit）。描述必须含「测试说明」与「影响面」两段。须关联 issue（Closes #123）或显式标注 no-issue。变更文件数 > 30 提示拆分。

## 正例

```
feat(auth): 支持刷新令牌

## 变更摘要
新增 token 过期前主动刷新。

## 测试说明
单测覆盖过期/未过期两路径；手动验证登录态。

## 影响面
仅 auth 模块，无接口破坏。

Closes #123
```

## 反例

```
更新

改了一些东西。
```

无 type、缺必填段、无 issue。

## 判定方法

运行 `gitkb_check target=pr`。PR-001 标题、PR-002 必填段、PR-003 关联、PR-004 规模。
