---
id: branch/naming
title: 分支命名：前缀白名单、字符集与长度
type: rule
flow: [any]
stage: [branch]
tool: [git]
ci_platform: []
priority: P1
version: 1.0.0
last_reviewed: 2026-12-13
owner: devops-team
authority: mixed
sources: [https://git-scm.com/docs/git-check-ref-format]
tags: [branch, naming, 分支命名]
rule_refs: [BR-000, BR-001, BR-002, BR-003]
deprecated_by: null
applies_when: 新建分支或评审分支名时
---

## 规则

分支名由「前缀 / 标识-slug」组成，前缀只允许 feature、release、hotfix、bugfix 四类：

- `feature/<ISSUE>-<slug>`、`hotfix/<ISSUE>-<slug>`、`bugfix/<ISSUE>-<slug>`：ISSUE 为大写字母加连字符加数字（如 `GITKB-12`），slug 为 3–40 位小写字母、数字或连字符。
- `release/<x.y>` 或 `release/<x.y.z>`：只放数字与点，不带 slug。
- 长度上限 80 字符；全小写，单词之间用单连字符，不用下划线、空格或中文。
- 禁止字符：`\ : * ? " < > | ~ ^` 与空格（与 Windows / refname 限制一致，避免跨平台 checkout 失败）。
- 受保护分支 `main` / `master` / `develop` 不接受直接开发，见 `branch/protected-baseline`。

## 正例

```
feature/GITKB-12-config-line-number
release/0.5.0
hotfix/GITKB-31-fix-scan-timeout
bugfix/GITKB-08-packed-refs
```

## 反例

```
feature/config                    # 缺 issue 标识，无法回溯需求
Feature/GITKB-12-Config            # 大写，跨平台大小写冲突
feature/GITKB-12_config_line      # 下划线不符合 slug 字符集
release/v0.5                      # 带 v 前缀、缺次版本号
fix/GITKB-12-timeout              # 前缀不在白名单（应 bugfix/ 或 hotfix/）
```

## 判定方法

`gitkb_check`（target=`branch`，content 传分支名）逐条返回 BR-000 空名、BR-001 前缀/正则不符、BR-002 超长、BR-003 非法字符；`gitkb_repo_scan` 会对当前分支给出同样的结论。团队可改 `rules/branch.yaml` 的 `patterns` 覆盖正则，但前缀白名单与禁止字符集不建议放宽——它们是跨平台可检出性的底线。
