---
id: commits/message-format
title: Conventional Commits 提交信息格式
type: rule
flow: [any]
stage: [commit]
tool: [git]
ci_platform: []
priority: P0
version: 1.0.0
last_reviewed: 2026-11-20
owner: devops-team
authority: official
sources: [https://www.conventionalcommits.org/en/v1.0.0/]
tags: [commit, conventional-commits, 格式]
rule_refs: [CC-001, CC-002, CC-003, CC-004, CC-005]
deprecated_by: null
applies_when: 编写任何 git commit message 时
---

## 规则

提交信息首行必须为 `type(scope): subject`。type 取白名单：feat/fix/docs/style/refactor/perf/test/build/ci/chore/revert。subject ≤ 72 字符、不以句号结尾。subject 与 body 之间空一行，body 每行 ≤ 100 字符。

## 正例

```
fix(auth): 修复 token 过期后未刷新

登录态在 token 过期后未触发刷新逻辑，导致请求 401。
增加过期前 5 分钟主动刷新。

Closes #123
```

## 反例

```
更新了代码。
```

缺少 type、subject 含句号、无具体描述。

## 判定方法

运行 `gitkb_check target=commit`。CC-001 校验 type 白名单与格式，CC-002 校验长度与句末标点，CC-003 校验 body 行宽。
