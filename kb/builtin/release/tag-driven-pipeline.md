---
id: release/tag-driven-pipeline
title: 标签驱动的发布流水线：职责分离、门禁、幂等与只追加
type: rule
flow: [any]
stage: [ci, release]
tool: [git, gh, npm]
ci_platform: [github-actions]
priority: P1
version: 1.2.0
last_reviewed: 2026-12-30
owner: devops-team
authority: mixed
sources: [https://docs.github.com/en/actions/reference/events-that-trigger-workflows, https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository, https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments]
tags: [release, workflow, 标签, 幂等, 发布流水线, 供应链]
rule_refs: [CC-006, WF-001, WF-002, WF-003, WF-005, WF-008]
deprecated_by: null
applies_when: 设计或评审 v* 标签发布、GitHub Release 与包发布流水线时
---

## 规则

用 `v<version>` 标签作为唯一发布触发器，把 **CI / GitHub Release / 包发布** 拆成独立 workflow，按职责授予最小权限：`ci.yml` 只在 `main`/PR 跑只读门禁；`release.yml` 监听 `push.tags: ['v*']`，只有 release job 给 `contents: write` 创建 GitHub Release；`publish.yml` 监听 `v*`，只有 publish job 给 `id-token: write` 且保持 `contents: read`。不要把 `contents: write` 或 `id-token: write` 放到 workflow 顶层，也不要使用 `write-all`。

发布 job 先校验 `tag == v<package.json version>`，再跑完整 verify、`check-release --tag` 与 `npm pack --dry-run`；发布说明从 CHANGELOG 顶部版本段提取，Release 资产附 tarball 与 `SHA256SUMS`，创建时用 `gh release create --verify-tag`。**已发布 tag 不可移动、删除或重建**；同版本已存在于 registry 时幂等跳过，已有 Release 只补传缺失资产、绝不使用 `--clobber` 覆盖。稳定版发 `latest`，SemVer 预发布版本（含 `-`）发 dist-tag `next` 并在 Release 标 prerelease。

支持 `workflow_dispatch(tag, dry_run)` 手动补发既有 tag：workflow 定义从默认分支加载，checkout 该 tag 的真实内容；`dry_run=true` 只跑门禁与打包、不写 registry。发布 job 可绑定受保护 GitHub Environment（required reviewers、prevent self-review、wait timer、限定 deployment branches/tags）作为人工审批与密钥访问门：保护规则未通过时 job 不启动或不能访问环境 secret；`v*` 标签本身用 Rulesets 冻结更新/删除/强推（见 `branch/rulesets`）。发布 job 设 `concurrency` 且 `cancel-in-progress: false`（不打断进行中的发布）、`timeout-minutes`，所有 action 固定 40 位 SHA，发布构建 `package-manager-cache: false`。用仓库变量（如 `NPM_PUBLISH_ENABLED=true`）控制标签推送是否自动发 npm：未配置认证时只创建 GitHub Release，避免误触 registry；发布后轮询 `npm view` 确认 registry 可见，不只依赖 CLI 退出码。

**团队实践（本项目）**：`npm publish` 成功后 registry 可见性存在传播延迟（0.19.0 实测发布步骤成功但 3 分钟窗口内 `npm view` 仍不可见，随后可读）。验证步骤使用 `npm view <pkg>@<version> --registry https://registry.npmjs.org --prefer-online` 轮询（如 60 次 × 10s），避免 npm 缓存/传播延迟把已成功的发布误报为失败；幂等跳过已发布版本后仍应重新验证 registry 与 `dist-tags.latest`。

## 正例

```yaml
on:
  push:
    tags: ['v*']
  workflow_dispatch:
    inputs:
      tag: { required: true, type: string }
permissions:
  contents: read
concurrency:
  group: release-${{ inputs.tag || github.ref_name }}
  cancel-in-progress: false
jobs:
  release:
    timeout-minutes: 15
    permissions:
      contents: write
    steps:
      - run: gh release create "$TAG" "$TGZ" SHA256SUMS --verify-tag --notes-file release-notes.md
```

## 反例

```yaml
permissions: write-all
steps:
  - run: gh release upload v1.2.3 app.tgz --clobber   # 覆盖既有资产
  - run: npm publish                                   # 未校验 tag==version，未固定 SHA
```

## 判定方法

`gitkb_check target=workflow` 复核 WF-001~003 / WF-005 / WF-008（最小权限、action 固定 SHA、并发、超时、job 依赖）与 WF-004（禁止明文密钥）；`git cat-file -t <tag>` / `git tag -v <tag>` 与 `gh release view <tag>` 核对标签和资产；`npm view <pkg>@<version> dist-tags` 与 `npm run check-release -- --tag vX.Y.Z` 校验 registry 状态及版本/资产闭包。本插件只读离线，不触发发布。
