---
id: security/supply-chain
title: 构建来源证明：artifact attestations 与 SLSA
type: rule
flow: [any]
stage: [ci, release]
tool: [gh]
ci_platform: [github]
priority: P1
version: 1.0.0
last_reviewed: 2026-12-03
owner: devops-team
tags: [supply-chain, attestation, slsa, sbom]
rule_refs: [SEC-002, WF-002]
deprecated_by: null
applies_when: 发布二进制、镜像或 npm 包，需要向使用方证明来源时
---

## 规则

对**要交付给他人运行**的产物生成 artifact attestation：它是密码学签名的声明，绑定工作流、仓库、提交 SHA、触发事件与 OIDC 身份；默认达到 SLSA v1.0 Build Level 2，改用组织内 reusable workflow 隔离构建可到 Level 3。公开仓库走 Sigstore 公共实例并写入透明日志。可附带 SBOM（SPDX 或 CycloneDX）。不要给测试构建、源码、文档、图片签名——签了也要有人验证才有意义。

## 正例

```yaml
permissions:
  contents: read
  id-token: write
  attestations: write
steps:
  - uses: actions/attest-build-provenance@<sha>
    with:
      subject-path: dist/app.tgz
```

```
gh attestation verify dist/app.tgz --repo org/repo
```

## 反例

```
只发 SHA256SUMS 就宣称“可溯源”      # 校验和无签名身份，可被替换
给每次 PR 测试构建都签名              # 噪音，且无人验证
```

## 判定方法

`gh attestation verify <artifact> --repo <org/repo>` 验证签名与来源；构建日志确认 `id-token: write` 与 attestation 步骤。本插件只读，不生成证明；CI 侧用 `WF-002` 确保 action 固定到 SHA。
