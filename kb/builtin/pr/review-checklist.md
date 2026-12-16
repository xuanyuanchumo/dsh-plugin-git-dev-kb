---
id: pr/review-checklist
title: PR 评审清单：小步、可验证、可回滚
type: rule
flow: [any]
stage: [review, merge]
tool: [git, gh]
ci_platform: [github]
priority: P1
version: 1.0.0
last_reviewed: 2026-12-03
owner: devops-team
authority: practice
tags: [pr, code-review, 回滚]
rule_refs: [PR-001, PR-002, PR-004]
deprecated_by: null
applies_when: 提交 PR 或进行代码评审时
---

## 规则

PR 描述必须让评审者在不读代码的情况下判断风险：变更目的、影响面、测试证据、回滚方式。单个 PR 控制在一个可评审单元（经验值 ≤ 30 个文件、≤ 400 行 diff），超出应拆分。评审关注正确性、边界、失败路径与可观测性，而不是风格偏好。

## 正例

```
## 变更目的
修复刷新令牌并发失效
## 影响面
auth 模块、网关鉴权中间件
## 测试说明
新增 3 条单测；本地并发 100 请求通过
## 风险与回滚
风险：旧 token 兼容；回滚：revert 本 PR 即可
```

## 反例

```
标题：fix
正文：（空）
```

## 判定方法

`gitkb_check target=pr`：PR-001 校验标题 type 前缀，PR-002 校验必填段落，PR-004 在文件数超阈值时给出拆分提示（info）。
