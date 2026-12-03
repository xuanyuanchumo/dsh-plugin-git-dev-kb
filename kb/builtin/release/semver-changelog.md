---
id: release/semver-changelog
title: 版本号与变更日志（SemVer + Keep a Changelog + 签名标签）
type: rule
flow: [any]
stage: [release]
tool: [git]
ci_platform: [github]
priority: P1
version: 1.0.0
last_reviewed: 2026-12-03
owner: devops-team
tags: [release, semver, changelog, tag]
rule_refs: [CC-006]
deprecated_by: null
applies_when: 打版本标签、编写发布说明时
---

## 规则

版本号遵循 SemVer（MAJOR.MINOR.PATCH）：破坏性变更升 MAJOR，新增能力升 MINOR，修复升 PATCH；0.x 阶段允许 MINOR 承载破坏性变更，但必须在日志写明。CHANGELOG 按 Keep a Changelog 分组（Added/Changed/Deprecated/Removed/Fixed/Security），面向使用者而非提交记录。标签用附注+签名：`git tag -s v1.2.3`。

## 正例

```
git tag -s v0.2.0 -m "新增仓库审计工具"
# CHANGELOG: ## [0.2.0] - 2026-12-03 / ### Added / ### Fixed
```

## 反例

```
git tag v1.2.3        # 轻量标签、无签名、无说明
版本号 +0.0.1 连续递增，破坏性变更只升 PATCH
```

## 判定方法

发布前核对：tag 是否 `-s`、CHANGELOG 是否含本次版本段、破坏性变更有无 `BREAKING CHANGE` 脚注（CC-006）。`scripts/check-release.mjs` 校验产物与清单一致。
