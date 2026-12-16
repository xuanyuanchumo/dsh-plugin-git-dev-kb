---
id: ci/actions-permissions
title: GitHub Actions 最小权限与可靠性规范
type: rule
flow: [any]
stage: [ci]
tool: [github]
ci_platform: [github-actions]
priority: P1
version: 1.0.0
last_reviewed: 2026-11-20
owner: devops-team
tags: [actions, ci, 权限, 安全]
rule_refs: [WF-001, WF-002, WF-003, WF-004, WF-005, WF-007, WF-008]
deprecated_by: null
applies_when: 编写或评审 .github/workflows 时
---

## 规则

必须显式声明 permissions 且非 write-all。第三方 action 固定到 40 位 commit SHA。配置 concurrency 防重复运行。密钥走 secrets，禁止明文。每个 job 设 timeout-minutes。

## 正例

```
permissions:
  contents: read
concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true
jobs:
  build:
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
```

## 反例

```
jobs:
  build:
    steps:
      - uses: actions/checkout@v4
      - run: echo "token=ghp_xxxxxxxxxxxxxxxxxxxx"
```

无 permissions、未固定 SHA、明文密钥。

## 判定方法

运行 `gitkb_check target=workflow`。WF-001 权限、WF-002 SHA、WF-003 concurrency、WF-004 密钥、WF-005 超时、WF-007 缓存 key、WF-008 job 依赖成环/悬空。缓存 key 必须绑定锁文件哈希或 commit SHA，否则跨分支会命中过期依赖。
