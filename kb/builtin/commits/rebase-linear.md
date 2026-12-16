---
id: commits/rebase-linear
title: 整理提交历史：交互式 rebase 与安全强推
type: rule
flow: [any]
stage: [commit, review]
tool: [git]
ci_platform: [github]
priority: P1
version: 1.0.0
last_reviewed: 2026-12-03
owner: devops-team
authority: mixed
sources: [https://git-scm.com/book/en/v2/Git-Branching-Rebasing, https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches]
tags: [rebase, 线性历史, force-with-lease]
rule_refs: [BR-004, PR-004]
deprecated_by: null
applies_when: 合并前整理本地提交，或团队要求线性历史时
---

## 规则

只重写**尚未推送**的本地提交：`git rebase -i` 做 squash/fixup、改写 message、丢弃调试提交。已推送的共享分支不要 rebase；确需更新用 merge，或 `--force-with-lease`（绝不裸 `--force`）。冲突时 `--continue` 继续、`--abort` 完整回退、`--skip` 跳过该提交，三条路径都要明确选一条。

## 正例

```
git fetch origin
git rebase origin/main
git rebase -i origin/main   # squash 调试提交
git push --force-with-lease
```

## 反例

```
git push --force            # 覆盖他人提交且无 lease 保护
在 main 上 git rebase       # 重写公共历史
```

## 判定方法

`git log --graph --oneline` 确认无多余合并提交；平台侧开启 Require linear history 后只允许 squash/rebase 合并。本插件不读提交图，历史形态由平台保护规则兜底。
