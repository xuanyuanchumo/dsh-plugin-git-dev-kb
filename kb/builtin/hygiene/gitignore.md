---
id: hygiene/gitignore
title: 忽略规则：.gitignore 的优先级与常见误用
type: rule
flow: [any]
stage: [commit]
tool: [git]
ci_platform: []
priority: P1
version: 1.0.0
last_reviewed: 2026-12-03
owner: devops-team
authority: official
sources: [https://git-scm.com/docs/gitignore]
tags: [gitignore, 忽略规则, 仓库卫生]
rule_refs: [AUD-003]
deprecated_by: null
applies_when: 新增构建产物、本地配置、编辑器临时文件时
---

## 规则

团队共享的忽略规则写入仓库根 `.gitignore`；个人工作流文件放 `.git/info/exclude`；全局忽略放 `core.excludesFile`。同一层级**最后匹配的规则生效**，否定用 `!`。`.gitignore` 只影响未跟踪文件：已提交的文件必须先 `git rm --cached` 才可能被忽略。`/hello.*` 只匹配根目录，`hello.*` 匹配任意层级。

## 正例

```gitignore
node_modules/
dist/
.env
*.local
!/.env.example
```

## 反例

```
先提交 node_modules，再补 .gitignore —— 不生效
```

## 判定方法

`git check-ignore -v <path>` 查看命中的具体规则与来源文件；`git status --ignored` 复核。`gitkb_audit` 的 AUD-003 检查 `.gitignore` 是否存在。
