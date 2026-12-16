---
id: release/npm-trusted-publishing
title: npm Trusted Publishing：OIDC 免令牌发布与 provenance
type: rule
flow: [any]
stage: [ci, release]
tool: [npm, github]
ci_platform: [github-actions]
priority: P1
version: 1.0.0
last_reviewed: 2026-12-16
owner: devops-team
authority: official
sources: [https://docs.npmjs.com/trusted-publishers, https://docs.npmjs.com/staged-publishing]
tags: [npm, trusted-publishing, oidc, provenance, 发布, 供应链]
rule_refs: [WF-001, WF-002, WF-004, SEC-002]
deprecated_by: null
applies_when: 用 GitHub Actions 发布 npm 包、配置 OIDC 可信发布或核对 npm provenance 时
---

## 规则

npm 发布优先使用 **Trusted Publishing（OIDC）**，不再保存长期 npm 令牌。在 npmjs 包设置 → Trusted Publisher 选择 GitHub Actions，填写组织/用户、仓库、`.github/workflows/` 下真实的 workflow 文件名（只填文件名，如 `publish.yml`，区分大小写）与可选 Environment；Allowed actions 按最小权限只勾选需要的动作（允许 `npm publish` 直接发布，或仅保留 `npm stage publish` 走人工审批）。

发布 job 必须声明 `id-token: write`（其余权限保持 `contents: read`），使用 GitHub-hosted runner、Node ≥ 22.14 与 npm CLI ≥ 11.5.1；发布构建设置 `package-manager-cache: false`，`package.json.repository.url` 必须与 GitHub 仓库精确匹配。**新建 Trusted Publisher 连接必须在 2 天内完成一次成功的 OIDC 发布验证**，否则连接过期且不可编辑，只能删除重建并在新 2 天窗口内重新发布。

在公开仓库发布公开包时，OIDC 会自动生成 provenance（SLSA v1）；可显式执行 `npm publish --access public --provenance`，随后用 `npm view <pkg>@<ver> dist.attestations` 或 npmjs 包页的 Verified provenance 复核。`.npmrc` 固定官方 `https://registry.npmjs.org/`，令牌只允许 `${ENV}` 占位、禁止明文；`publishConfig` 声明 `access: public` 与官方 registry。新包首个版本实行 Staged Publishing：registry 先显示 `0.0.0-stage` 占位，真实版本需维护者带 2FA 在 npmjs Staged Packages 或 `npm stage approve <stage-id> --otp <code>` 批准后才公开；OIDC 验证通过后建议在包设置选择 "Require two-factor authentication and disallow bypass 2fa tokens"，但本地令牌兜底会随之失效。

## 正例

```yaml
# publish.yml 关键片段：最小权限 + OIDC + 禁用发布缓存
permissions:
  contents: read
jobs:
  publish:
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: actions/setup-node@<40位commit SHA>
        with:
          node-version: '24'
          registry-url: https://registry.npmjs.org
          package-manager-cache: false
      - run: npm install -g npm@^11.5.1
      - run: npm publish --access public --provenance
```

## 反例

```yaml
# 长期令牌写进 workflow / 整个 workflow 提权
permissions: write-all
env:
  NODE_AUTH_TOKEN: npm_xxxxxxxxxxxx
# 未验证 tag、未固定 action SHA、无 OIDC，也没有 provenance
```

## 判定方法

`gitkb_check target=workflow` 复核 WF-001（显式最小权限，`id-token: write` 只在发布 job）、WF-002（第三方 action 固定 40 位 SHA）、WF-004 与 `gitkb_check target=secret` 的 SEC-002（禁止明文/长期令牌）。发布后在 npmjs 包设置确认 Trusted Publisher 状态为 `Valid`，用 `npm view <pkg>@<ver> dist.attestations` 查看 provenance。本插件只读离线，不代发、不联网，registry 与 npmjs 状态需在外部核对。
