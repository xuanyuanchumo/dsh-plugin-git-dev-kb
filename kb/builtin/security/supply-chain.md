---
id: security/supply-chain
title: 构建来源证明：artifact attestations、SLSA 与 npm provenance
type: rule
flow: [any]
stage: [ci, release]
tool: [gh, npm]
ci_platform: [github]
priority: P1
version: 1.2.0
last_reviewed: 2026-12-16
owner: devops-team
authority: official
sources: [https://docs.github.com/en/actions/concepts/security/artifact-attestations, https://docs.npmjs.com/generating-provenance-statements, https://slsa.dev/]
tags: [supply-chain, attestation, slsa, sbom, npm, provenance]
rule_refs: [SEC-002, WF-001, WF-002]
deprecated_by: null
applies_when: 发布二进制、镜像或 npm 包，需要向使用方证明来源时
---

## 规则

对**要交付给他人运行**的产物生成 artifact attestation：它是密码学签名的声明，绑定工作流、仓库、提交 SHA、触发事件与 OIDC 身份；默认达到 SLSA v1.0 Build Level 2，改用组织内 reusable workflow 隔离构建可到 Level 3。公开仓库走 Sigstore 公共实例并写入透明日志。可附带 SBOM（SPDX 或 CycloneDX）。不要给测试构建、源码、文档、图片签名——签了也要有人验证才有意义。

**npm 包**优先通过 Trusted Publishing（GitHub OIDC，发布 job 声明 `id-token: write`）发布：公开仓库 + 公开包会自动生成 SLSA provenance v1，也可在 `npm publish --access public --provenance` 显式声明；本地长期令牌直发没有 provenance。发布后用 `npm view <pkg>@<ver> dist.attestations` 或 npmjs 包页的 Verified provenance 核对；配置与首次发布验证时限见 `release/npm-trusted-publishing`。依赖安装同样是供应链入口：CI 用 lockfile + `npm ci`，按需 `--ignore-scripts` 或 npm 11 `allowScripts` 白名单，依赖更新与审计见 `security/dependency-updates`。只发 `SHA256SUMS` 只能证明文件未被改动，不能证明由谁构建。

## 正例

```yaml
permissions:
  contents: read
  id-token: write
steps:
  - uses: actions/setup-node@<40位commit SHA>
    with:
      node-version: '24'
      registry-url: https://registry.npmjs.org
      package-manager-cache: false
  - run: npm publish --access public --provenance
```

```
npm view my-pkg@1.2.3 dist.attestations --json
gh attestation verify dist/app.tgz --repo org/repo
```

## 反例

```
只发 SHA256SUMS 就宣称“可溯源”      # 校验和无签名身份，可被替换
npm publish --access public           # 本地令牌直发，无 provenance
给每次 PR 测试构建都签名              # 噪音，且无人验证
```

## 判定方法

npm 包用 `npm view <pkg>@<ver> dist.attestations --json` 查看 `predicateType` 为 SLSA provenance v1，并在 npmjs 包页确认 Verified provenance；其他产物用 `gh attestation verify <artifact> --repo <org/repo>` 验证签名与来源；构建日志确认 `id-token: write`（WF-001）与 action 固定 SHA（WF-002）。本插件只读离线，不生成证明、不联网。
