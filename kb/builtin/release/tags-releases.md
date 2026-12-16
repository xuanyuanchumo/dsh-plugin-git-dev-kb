---
id: release/tags-releases
title: 标签与 Release：附注签名标签、发布说明与只追加资产
type: rule
flow: [any]
stage: [release]
tool: [git, gh]
ci_platform: [github]
priority: P1
version: 1.1.0
last_reviewed: 2026-12-16
owner: devops-team
authority: official
sources: [https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository, https://git-scm.com/book/en/v2/Git-Basics-Tagging]
tags: [tag, release, 发布说明, 只追加]
rule_refs: [CC-006, WF-001, WF-002]
deprecated_by: null
applies_when: 打版本标签、创建 GitHub Release、上传发布资产时
---

## 规则

Release 以 Git tag 为锚点，tag 与 release 可以不同时间创建但指向同一提交。tag 名与版本号一致（如 `v1.2.3`，发布 workflow 校验 `tag == v<package.json version>`）；优先用**附注并签名**的标签（`git tag -s`），无签名条件时至少用附注标签（`git tag -a`），说明由 CHANGELOG 生成。**已发布 tag 不可移动、删除或重建**，不手改历史标签与发布说明。

GitHub 会自动附带该 tag 的源码 zip/tarball；二进制资产走 Release 上传（单文件 < 2 GiB、单版本 ≤ 1000 个）。创建 Release 用 `--verify-tag` 防止指向不存在的 tag；**已有 Release 只追加缺失资产，不覆盖同名文件（不使用 `--clobber`）**，重复执行保持幂等。预发布版本在 GitHub Release 标 prerelease。修复安全漏洞的版本应同时发布 security advisory；npm 包发布流水线见 `release/tag-driven-pipeline` 与 `release/npm-trusted-publishing`。

## 正例

```
git tag -s v0.2.0 -m "仓库审计与文档链"   # 无签名条件时至少 git tag -a
git push origin v0.2.0
gh release create v0.2.0 --verify-tag --notes-file release-notes.md dist/*.tgz SHA256SUMS
# 重跑发现资产已存在：先 gh release view 核对，只补缺失文件
gh release view v0.2.0 --json assets   # 核对说明与资产，不使用 --clobber
```

## 反例

```
git tag v0.2.0              # 轻量标签，无签名无说明
发版后 git tag -f v0.2.0    # 移动已发布标签
gh release upload v0.2.0 app.tgz --clobber   # 覆盖已发布资产
```

## 判定方法

签名标签用 `git tag -v v0.2.0` 验签，附注标签用 `git cat-file -t v0.2.0` 确认返回 `tag`；`gh release view v0.2.0` 核对说明与资产；`gitkb_check target=workflow` 复核发布 workflow 的最小权限与 action SHA 固定（WF-001/WF-002）；发布前 `npm run check:release -- --tag v0.2.0` 确认版本、tag 与 `SHA256SUMS` 闭包。SemVer 映射见 `release/semver-changelog`。
