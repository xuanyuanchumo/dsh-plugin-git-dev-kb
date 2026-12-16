---
id: branch/protected-baseline
title: 受保护分支基线（评审 / 状态检查 / 线性历史 / 合并队列）
type: rule
flow: [any]
stage: [merge, review]
tool: [git, gh]
ci_platform: [github]
priority: P0
version: 1.1.0
last_reviewed: 2026-12-16
owner: devops-team
authority: official
sources: [https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches, https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets]
tags: [branch-protection, rulesets, 门禁]
rule_refs: [BR-004, PR-004]
deprecated_by: null
applies_when: 为 main/release 等长期分支配置保护规则时
---

## 规则

长期分支至少启用：① 必须 PR（禁止直推）；② 至少 1 个批准评审；③ 必须状态检查且勾选「Require branches to be up to date」（strict）；④ 要求线性历史（只允许 squash/rebase 合并）；⑤ 按需签名提交与合并队列。规则用 Rulesets 管理以便审计与批量下发。多个 ruleset 与经典保护叠加时全部生效、冲突取最严格版本；状态检查尽量指定预期来源 App，标签保护与推送限制见 `branch/rulesets`。

## 正例

```
Protect: main
- Require a pull request before merging (1 approval)
- Require status checks: ci / build (strict)
- Require linear history
- Block force pushes, restrict deletions
```

## 反例

```
只勾「Require status checks」，不要求 PR —— 管理员仍可直接 push 绕过全部检查
```

## 判定方法

`gh api repos/{owner}/{repo}/branches/main/protection` 或 Rulesets 页面核对；`gitkb_check target=branch` 做命名层校验，保护配置由平台侧兜底。
