---
id: security/pnpm-supply-chain
title: pnpm 供应链安全：构建脚本审批、最低发布年龄与信任策略
type: rule
flow: [any]
stage: [ci, review, release]
tool: [pnpm]
ci_platform: [github-actions]
priority: P1
version: 1.1.0
last_reviewed: 2026-12-30
owner: devops-team
authority: mixed
sources: [https://pnpm.io/supply-chain-security, https://pnpm.io/settings/build, https://pnpm.io/settings/dependency-resolution, https://pnpm.io/npmrc, https://pnpm.io/lockfile, https://pnpm.io/continuous-integration]
tags: [pnpm, supply-chain, allowBuilds, onlyBuiltDependencies, minimumReleaseAge, trustPolicy, blockExoticSubdeps, 安装脚本, 供应链安全]
rule_refs: [WF-001, WF-004, SEC-002]
deprecated_by: null
applies_when: 使用 pnpm 安装第三方依赖、审查安装脚本审批、配置供应链防护或排查依赖安全告警时
---

## 规则

**依据归属（mixed）**：上半部分为 pnpm 官方文档明确行为（2026-12-29 复核）；下半部分「团队落地建议」是可调整工程实践，不冒充官方强制。

### 官方规范（pnpm 文档）

1. **默认阻止依赖构建脚本**：pnpm 默认不执行依赖的 pre/postinstall 等构建脚本。当前官方文档用 `allowBuilds` 显式允许可信包，`strictDepBuilds` 默认开启（存在未批准的构建脚本时安装失败）；`dangerouslyAllowAllBuilds` 会整体放开，不应在普通仓库使用。对 Git 托管包（`prepare`），键必须精确匹配 Git 来源（`包名@git+https://...` 与 `git+ssh` 是不同 key，Git URL 保留 `git@` 用户名；tarball 为 codeload 地址），不能只写包名。**版本差异**：pnpm 10.x 常用 `onlyBuiltDependencies` / `ignoredBuiltDependencies`，升级主版本时按项目锁定版本的官方文档迁移设置名。
2. **延迟新版本安装**：`minimumReleaseAge` 定义版本发布后至少经过多少分钟才可安装；当前官方文档默认 `1440`（约 24 小时），设 `0` 可关闭；可用 `minimumReleaseAgeExclude` 对少量内部/紧急包精确豁免。
3. **阻止奇异传递依赖**：`blockExoticSubdeps` 当前默认开启，阻止传递依赖从 git 仓库、直接 tarball 等非注册表来源解析；不要为省事关闭。
4. **信任降级保护**：`trustPolicy: no-downgrade` 在包的信任等级相对历史版本下降（如从 Trusted Publisher/provenance 降为无证明）时拒绝安装；`trustPolicyExclude`、`trustPolicyIgnoreAfter` 仅用于已审计的例外。
5. **锁文件与扫描器**：`pnpm-lock.yaml` 是依赖真相，必须提交并冻结安装。官方文档提示 pnpm 锁文件可能是两份 YAML 文档（boot document + 项目文档），漏洞扫描器或 SBOM 生成器必须能正确读取完整多文档，否则可能误报“无依赖、无漏洞”。
6. **多 registry 防混淆**：使用多个 registry 时用官方 `namedRegistries` 别名固定包来源，避免同名同版本包被其他 registry 替换；凭证只放 `.npmrc`、`auth.ini` 或 CI 环境变量，项目 `.npmrc` 不写可展开凭证。

### 团队落地建议（practice）

- 在 `pnpm-workspace.yaml` 固定 `minimumReleaseAge`（如 `1440` 或 `10080` 分钟，按团队发布节奏调整）、`trustPolicy: no-downgrade`、`blockExoticSubdeps: true`；对每个 `allowBuilds` 条目记录原因与审计人，新增构建脚本依赖必须走 PR 评审；GitHub 源码安装的 SSH over 443、Git 重写与 pnpm 拉取链路见 `release/github-source-install`。
- CI 增加 `pnpm audit --audit-level high`（或等价 SCA）并保留锁文件/SBOM；禁止在 CI 整体放开安装脚本，禁止长期 npm token。

## 正例

```yaml
# pnpm-workspace.yaml（设置名以项目 pnpm 主版本文档为准）
minimumReleaseAge: 1440
blockExoticSubdeps: true
trustPolicy: no-downgrade
allowBuilds:
  esbuild: true
```

```yaml
# CI 片段：最小权限 + 冻结安装 + 审计
permissions:
  contents: read
steps:
  - run: pnpm install --frozen-lockfile
  - run: pnpm audit --audit-level high
```

## 反例

- 为安装成功设置 `dangerouslyAllowAllBuilds: true`，或把来源不明的包加入 `allowBuilds`。
- 关闭 `blockExoticSubdeps` 让传递依赖直接拉 git/tarball；把 `minimumReleaseAge: 0` 当默认配置。
- 用只能读取首份 YAML 文档的扫描器扫 `pnpm-lock.yaml`，并据此宣称“零漏洞”。
- 把 `//registry.npmjs.org/:_authToken=${NPM_TOKEN}` 提交到项目 `.npmrc` 或 workflow 明文。

## 判定方法

1. 配置复核：检查 `pnpm-workspace.yaml` 是否配置 `minimumReleaseAge`、`trustPolicy`、`blockExoticSubdeps` 与最小化 `allowBuilds`；对照项目锁定的 pnpm 主版本文档确认设置名（10.x 的 `onlyBuiltDependencies` vs 当前 `allowBuilds`）。
2. 锁文件/CI：确认干净环境可用 `pnpm install --frozen-lockfile` 复现并运行审计；`gitkb_check target=workflow` 核对 WF-001（最小权限）、WF-004（无明文密钥）与 WF-007（缓存绑定锁文件），`target=secret` 核对 SEC-002。
3. 例外审计：`allowBuilds`、`minimumReleaseAgeExclude`、`trustPolicyExclude`、`trustPolicyIgnoreAfter` 每项应有 PR 说明、理由与复核日期；无法解释的例外视为阻断项。
