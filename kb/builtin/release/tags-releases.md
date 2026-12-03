---
id: release/tags-releases
title: 标签与 Release：附注签名标签、发布说明与资产
type: rule
flow: [any]
stage: [release]
tool: [git, gh]
ci_platform: [github]
priority: P1
version: 1.0.0
last_reviewed: 2026-12-03
owner: devops-team
tags: [tag, release, 发布说明]
rule_refs: [CC-006]
deprecated_by: null
applies_when: 打版本标签、创建 GitHub Release、上传发布资产时
---

## 规则

Release 以 Git tag 为锚点，tag 与 release 可以不同时间创建但指向同一提交。发版用**附注并签名**的标签（`git tag -s`），说明由 CHANGELOG 生成，不手改历史标签。GitHub 会自动附带该 tag 的源码 zip/tarball；二进制资产走 Release 上传（单文件 < 2 GiB、单版本 ≤ 1000 个）。修复安全漏洞的版本应同时发布 security advisory。

## 正例

```
git tag -s v0.2.0 -m "仓库审计与文档链"
git push origin v0.2.0
gh release create v0.2.0 --notes-file CHANGELOG.md dist/*.tgz
```

## 反例

```
git tag v0.2.0              # 轻量标签，无签名无说明
发版后 git tag -f v0.2.0    # 移动已发布标签
```

## 判定方法

`git tag -v v0.2.0` 验签；`gh release view v0.2.0` 核对说明与资产；发布前 `npm run check:release` 确认闭包与 `SHA256SUMS`。SemVer 映射见 `release/semver-changelog`。
