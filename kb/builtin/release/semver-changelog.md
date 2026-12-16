---
id: release/semver-changelog
title: 版本号与变更日志（SemVer + Keep a Changelog + 预发布通道）
type: rule
flow: [any]
stage: [release]
tool: [git, npm]
ci_platform: [github]
priority: P1
version: 1.1.0
last_reviewed: 2026-12-16
owner: devops-team
authority: mixed
sources: [https://semver.org/, https://keepachangelog.com/en/1.1.0/]
tags: [release, semver, changelog, tag, 预发布]
rule_refs: [CC-006, WF-001]
deprecated_by: null
applies_when: 打版本标签、编写发布说明、决定 npm dist-tag 时
---

## 规则

版本号遵循 SemVer（MAJOR.MINOR.PATCH）：破坏性变更升 MAJOR，新增能力升 MINOR，修复升 PATCH；0.x 阶段允许 MINOR 承载破坏性变更，但必须在日志写明。预发布版本使用连字符后缀（如 `1.2.0-rc.1`），对应 tag `v1.2.0-rc.1`，npm 发布到 `next` dist-tag，避免污染 `latest`；稳定版才更新 `latest`。

CHANGELOG 按 Keep a Changelog 分组（Added/Changed/Deprecated/Removed/Fixed/Security），面向使用者而非提交记录。发布门禁先校验 `package.json.version == CHANGELOG 顶部版本段 == tag`（`v` 前缀），且顶部版本段包含受影响规则/迁移提示；发布说明直接从该版本段提取。标签优先用附注+签名：`git tag -s v1.2.3`（无签名条件时至少 `git tag -a v1.2.3`），发布后 tag 不可移动。

## 正例

```
git tag -s v0.2.0 -m "新增仓库审计工具"
git tag -s v0.3.0-rc.1 -m "发布候选"
npm publish --tag next     # 预发布只推到 next，latest 保持稳定版
# CHANGELOG: ## 0.2.0 (2026-12-03) / ### Added / ### Fixed
```

## 反例

```
git tag v1.2.3        # 轻量标签、无签名、无说明
版本号 +0.0.1 连续递增，破坏性变更只升 PATCH
npm publish --tag latest   # rc 预发布污染 latest
```

## 判定方法

发布前核对：tag 是否 `-s`/`-a`、CHANGELOG 顶部版本是否等于 `package.json.version`、破坏性变更有无 `BREAKING CHANGE` 脚注（CC-006）。`scripts/check-release.mjs --tag vX.Y.Z` 校验版本、tag 与产物清单一致；`npm view <pkg> dist-tags --json` 核对 `latest`/`next`；`gitkb_check target=workflow` 复核发布 workflow 的最小权限（WF-001）。
