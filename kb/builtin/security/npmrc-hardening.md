---
id: security/npmrc-hardening
title: .npmrc 加固：配置优先级、凭据注入与 npm/pnpm 差异
type: rule
flow: [any]
stage: [setup, ci, release]
tool: [npm, pnpm]
ci_platform: [github-actions]
priority: P1
version: 1.0.0
last_reviewed: 2026-12-30
owner: devops-team
authority: mixed
sources: [https://docs.npmjs.com/cli/v11/using-npm/config, https://docs.npmjs.com/cli/v11/commands/npm-publish, https://pnpm.io/npmrc]
tags: [npm, pnpm, npmrc, auth, token, registry, strict-ssl, security]
rule_refs: [NPMRC-001, NPMRC-002, NPMRC-003, NPMRC-004, NPMRC-005, NPMRC-006, NPMRC-007]
deprecated_by: null
applies_when: 配置 .npmrc、排查 registry/认证或审计包管理器凭据泄露风险时
---

## 规则

**官方规范（npm Docs / pnpm Docs）**：

- 配置优先级：命令行 > 环境变量 > 项目 `.npmrc` > 用户 `~/.npmrc` > 全局 > 内置默认；项目 `.npmrc` 是每项目文件，不应把真实密钥共享或提交。`registry=` 指定默认源，`@scope:registry=` 按 scope 指定；`publishConfig` 可设发布期 `access/registry`。registry 与 scoped registry 都应使用 HTTPS。
- `strict-ssl` 默认 `true`；设为 `false` 会关闭 registry HTTPS 证书校验，易受中间人攻击；内网 CA 应通过 `cafile`/`ca` 显式信任。
- 认证键包括 `//host/:_authToken=`、`_auth`、`_password`。真实令牌/密码不得写入仓库；应使用环境变量或用户级认证文件。npm 中可用 `${ENV}` 占位（如 `//registry.npmjs.org/:_authToken=${NPM_TOKEN}`）。
- pnpm 读取 `<workspace root>/.npmrc`、`<pnpm config>/auth.ini`、`~/.npmrc`；只从用户级认证文件读取 `tokenHelper`（其值为绝对路径、无可执行参数）；`pnpm_config__auth` 可用于 CI。
- pnpm 对项目 `.npmrc` **不展开环境变量**：`registry`/`@scope:registry` 用 `${...}` 会直接失败；`//...` 键、`_authToken/_auth/_password/username/tokenHelper`、`cafile/certfile/keyfile` 等被忽略并告警（防恶意仓库把 CI 令牌发往攻击者源）。需要 `${NPM_TOKEN}` 时应放 `~/.npmrc`、`auth.ini`，或让 `actions/setup-node` 的 `registry-url` 写用户级 `.npmrc`，或用 `env "pnpm_config_//registry.npmjs.org/:_authToken=$NPM_TOKEN" pnpm install`。

**实践建议（团队 / 本项目）**：

- 项目 `.npmrc` 只保留非秘密配置（官方 `registry=https://registry.npmjs.org/`、`audit-level=high`）；不要提交真实 `_authToken`/`_password`/`_auth`，不要在项目 `.npmrc` 写 `tokenHelper`。
- 若 npm 工作流必须在项目 `.npmrc` 保留 `${ENV}` 占位，pnpm 场景应迁移到用户级认证文件或 CI 注入；不要用 `PNPM_CONFIG_NPMRC_AUTH_FILE=.npmrc` 关闭保护，除非所有被构建仓库都受信任。

## 正例

```ini
# 仓库 .npmrc：只写非秘密项
registry=https://registry.npmjs.org/
audit-level=high
```

```ini
# 用户级 ~/.npmrc 或 auth.ini（不入库）
//registry.npmjs.org/:_authToken=${NPM_TOKEN}
```

## 反例

- `//registry.npmjs.org/:_authToken=npm_xxx` 写入并提交项目 `.npmrc`。
- `strict-ssl=false` 或 `registry=http://mirror.example.com/`。
- 在项目 `.npmrc` 写 `tokenHelper=`，或依赖 pnpm 展开项目级 `${NPM_TOKEN}`。

## 判定方法

`gitkb_check target=npmrc` 校验 NPMRC-001~007（明文凭据、`strict-ssl=false`、明文 HTTP、回环 HTTP 告警、`${ENV}` 占位与 pnpm 差异、未显式 registry、项目级 tokenHelper）；`gitkb_audit` 在仓库存在 `.npmrc` 时复用同一规则集；发布前确认 `npm config get registry` 与 `pnpm config get registry` 均为 HTTPS 官方/目标源。
