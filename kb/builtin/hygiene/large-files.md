---
id: hygiene/large-files
title: 大文件与仓库体积：LFS、Release 与硬限制
type: rule
flow: [any]
stage: [commit, release]
tool: [git]
ci_platform: [github]
priority: P1
version: 1.0.0
last_reviewed: 2026-12-03
owner: devops-team
authority: official
sources: [https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github]
tags: [lfs, 仓库体积, 大文件]
rule_refs: []
deprecated_by: null
applies_when: 需要入库二进制、数据集、设计稿或发布包时
---

## 规则

Git 不适合存大二进制：GitHub 对超过 **50 MiB** 的文件给出警告，超过 **100 MiB** 直接拒绝；仓库建议小于 1 GB、强烈不建议超过 5 GB。确需版本化的大文件用 Git LFS（`git lfs track`，规则写入 `.gitattributes`）；对外分发的大包走 Releases（单文件 < 2 GiB、单版本 ≤ 1000 个资产），不要塞进仓库。数据库/备份不要用 Git 承载。

## 正例

```
git lfs install
git lfs track "*.psd"
git add .gitattributes
gh release upload v0.2.0 dist/app.zip
```

## 反例

```
git add demo-200mb.mp4     # 超过 100 MiB，push 被拒
把 SQL 全量备份提交到仓库
```

## 判定方法

`git count-objects -vH` 看仓库体积；`git lfs ls-files` 确认 LFS 跟踪；`du -sh .git` 辅助判断。历史里已存在的大文件需 `git filter-repo` 清理并通知协作者重新克隆。
