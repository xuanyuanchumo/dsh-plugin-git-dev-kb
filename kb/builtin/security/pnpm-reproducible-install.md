---
id: security/pnpm-reproducible-install
title: pnpm 可复现安装：lockfile、冻结安装、store 与 workspace/catalog
type: rule
flow: [any]
stage: [build, ci, review]
tool: [pnpm]
ci_platform: [github-actions]
priority: P1
version: 1.0.0
last_reviewed: 2026-12-29
owner: devops-team
authority: official
sources: [https://pnpm.io/motivation, https://pnpm.io/lockfile, https://pnpm.io/continuous-integration, https://pnpm.io/workspaces, https://pnpm.io/catalogs, https://pnpm.io/configuring, https://pnpm.io/npmrc, https://pnpm.io/package_json]
tags: [pnpm, lockfile, frozen-lockfile, 可复现安装, workspace, catalog, store, node_modules, 依赖管理]
rule_refs: [WF-007]
deprecated_by: null
applies_when: 使用 pnpm 安装依赖、配置 CI 冻结安装、维护 workspace/catalog 或排查 node_modules 依赖解析时
---

## 规则

**依据归属（official，pnpm 官方文档，2026-12-29 复核）**：以下核心要求来自 pnpm 官方文档；版本相关细节以项目 `packageManager` 锁定的 pnpm 主版本对应文档为准。

1. **提交锁文件并冻结安装**：`pnpm-lock.yaml` 必须提交到仓库；CI 运行 `pnpm install --frozen-lockfile`（官方文档说明 CI 环境默认冻结安装；新版还提供 `pnpm ci`，先校验锁文件再清理 `node_modules` 并执行冻结安装）。锁文件与清单不一致时应失败，让开发者显式更新锁文件，不要用 `--no-frozen-lockfile` 掩盖漂移；改依赖的 PR 必须同时包含 `package.json` 与 `pnpm-lock.yaml`。
2. **固定包管理器版本**：在 `package.json` 用 `packageManager` 声明精确 pnpm 版本，或用 `devEngines.packageManager` 声明版本范围（解析结果写入锁文件）；`engines.pnpm` 不满足时官方行为是安装失败。团队与 CI 使用同一 pnpm/Node 主版本，避免锁文件格式与设置名漂移。
3. **理解 node_modules 结构**：pnpm 用内容寻址 store 存包，安装时硬链接或写时复制到项目；默认非扁平 `node_modules`，只有直接依赖暴露在根，传递依赖通过虚拟 store 符号链接解析。源码 import 了未在清单声明的包（幽灵依赖）应补声明，而不是依赖偶然提升；旧工具不兼容符号链接时，官方提供 `nodeLinker: hoisted` 兼容模式，但会放宽隔离。
4. **Workspace 与 Catalog 单一版本源**：monorepo 用 `pnpm-workspace.yaml` 的 `packages` 声明工作区，跨包依赖用 `workspace:` 协议；多个包共享的版本集中到 `catalog` / `catalogs`，在 `package.json` 用 `catalog:` 或 `catalog:<name>` 引用，避免多包版本漂移。发布时 workspace 依赖由 pnpm 打包/发布流程转换为实际版本。
5. **配置分层**：官方文档明确 pnpm 不读取 `package.json` 的 `pnpm` 字段（会忽略并告警），非敏感项目设置写 `pnpm-workspace.yaml`，机器级设置写全局 `config.yaml`；认证、证书与令牌只放 `.npmrc`、`auth.ini` 或环境变量，不提交仓库。项目 `.npmrc` 不写 `${TOKEN}` 凭证占位（pnpm 对项目级凭证展开有安全限制）；CI 优先用 `actions/setup-node` 生成的用户级 `.npmrc` 或环境变量。pnpm 读取 `pnpm_config_*` 环境变量，不读取 `npm_config_*`（认证等少数例外）。
6. **不要混用包管理器**：同一仓库只保留一种锁文件和一个 `packageManager`；CI 用 pnpm 冻结安装而非 `npm ci`/`yarn`；GitHub Actions 缓存 key 绑定锁文件哈希（对应 WF-007）。

## 正例

```yaml
# pnpm-workspace.yaml：项目设置 + 工作区 + 统一版本目录
packages:
  - 'packages/*'
catalog:
  typescript: ^5.9.0
```

```json
{
  "packageManager": "pnpm@11.28.5",
  "dependencies": { "zod": "catalog:" }
}
```

```yaml
# GitHub Actions 关键片段（action 固定 40 位 SHA；缓存 key 由 setup-node 绑定锁文件哈希）
- uses: actions/setup-node@<40位commitSHA>
  with:
    node-version: '22'
    cache: pnpm
- run: pnpm install --frozen-lockfile
- run: pnpm test
```

## 反例

- 把 `pnpm-lock.yaml` 写进 `.gitignore`，CI 每次 `pnpm install` 重新解析，出现“本机可过、CI 失败”。
- PR 只改 `package.json` 不改锁文件，并在 CI 用 `--no-frozen-lockfile` 放行。
- 仓库同时存在 `package-lock.json`、`yarn.lock`、`pnpm-lock.yaml`，或文档写 npm 命令而成员用 pnpm 安装生成另一份锁文件。
- 在 `package.json` 的 `pnpm` 字段写配置、把长期 token 提交进项目 `.npmrc` / workflow，或在仓库 `.npmrc` 写 `//registry.npmjs.org/:_authToken=${NPM_TOKEN}`。
- 依赖未声明的包因扁平提升偶然可用就继续使用；升级 pnpm/Node 时只改 CI 不改 `packageManager`。

## 判定方法

1. 仓库检查：仅有一个锁文件且为 `pnpm-lock.yaml`；`package.json` 声明 `packageManager` 或 `devEngines.packageManager`；无 `package.json.pnpm` 配置；项目 `.npmrc` 无凭证。
2. CI 检查：workflow 使用 `pnpm install --frozen-lockfile`（或新版 `pnpm ci`），缓存绑定锁文件哈希；`gitkb_check target=workflow` 可复核 WF-007（缓存 key 绑定锁文件）与 action 固定 SHA。
3. 本地复核：干净克隆执行 `pnpm install --frozen-lockfile` 成功且 `git status --porcelain pnpm-lock.yaml` 为空；用 `pnpm why <pkg>` 追溯版本来源，用 `pnpm exec`/`pnpm dlx` 替代隐式全局安装。
