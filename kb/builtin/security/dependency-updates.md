---
id: security/dependency-updates
title: 依赖更新与可复现安装：lockfile、npm ci / pnpm、Dependabot 与安装脚本
type: rule
flow: [any]
stage: [ci, review]
tool: [npm, pnpm, github]
ci_platform: [github]
priority: P1
version: 1.1.0
last_reviewed: 2026-12-29
owner: devops-team
authority: official
sources: [https://docs.github.com/en/code-security/dependabot/dependabot-version-updates/about-dependabot-version-updates, https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference, https://docs.npmjs.com/cli/v11/commands/npm-ci, https://pnpm.io/lockfile, https://pnpm.io/continuous-integration]
tags: [dependencies, dependabot, lockfile, npm, pnpm, 供应链安全]
rule_refs: [WF-007, SEC-002]
deprecated_by: null
applies_when: 维护 npm/pnpm 依赖、配置 CI 安装、启用 Dependabot 或审查依赖更新 PR 时
---

## 规则

提交 lockfile（`package-lock.json` 或 `npm-shrinkwrap.json`），CI 用 **`npm ci`** 做可复现安装：它要求 lockfile 存在、与 `package.json` 不一致即报错、先删 `node_modules`、绝不回写 manifest/lockfile；不要用会悄悄更新 lockfile 的 `npm install`。若生成 lockfile 时用了 `--legacy-peer-deps` 等影响依赖树的参数，应写入项目 `.npmrc`（如 `legacy-peer-deps=true`）让 `npm ci` 使用同一组参数。生产安装可 `--omit=dev`；不需要安装脚本时用 `--ignore-scripts`，npm 11+ 可用 `allowScripts` 白名单策略替代粗暴放行（`--dangerously-allow-all-scripts` 不应用于常规 CI）。`npm audit --audit-level=high` 或平台依赖告警作为高危门禁，`.npmrc` 固定官方 registry 与 scope 配置，令牌仅用 `${ENV}` 占位。

用 Dependabot 或 Renovate 自动提依赖更新 PR：`.github/dependabot.yml` 放在默认分支的 `.github/`，顶层 `version: 2`，按 ecosystem 配置 `directory` 或 `directories` 与 `schedule.interval`（daily/weekly/monthly）；用 `groups`（按 `dependency-type`、`update-types`、patterns）把 dev 的 minor/patch 合批，major 更新保持单独 PR 并跑完整 CI；`open-pull-requests-limit` 控制并发，避免 PR 堆积。安全更新由 Dependabot alerts 单独触发；Dependabot 默认给提交签名，但依赖 PR 仍需评审与 CI，不要自动合并 major，也不要为了“清静”屏蔽安全更新。

**pnpm 项目**：提交 `pnpm-lock.yaml`，CI 用 `pnpm install --frozen-lockfile`（新版可用 `pnpm ci`），不要混用 npm/pnpm 锁文件；workspace/catalog 与 store 结构见 `security/pnpm-reproducible-install`，构建脚本审批、`minimumReleaseAge`、`trustPolicy` 与奇异传递依赖防护见 `security/pnpm-supply-chain`。Dependabot 的 `package-ecosystem: npm` 同样可更新 pnpm 锁文件，但更新后必须验证冻结安装通过。

## 正例

```yaml
# .github/dependabot.yml
version: 2
updates:
  - package-ecosystem: npm
    directory: "/"
    schedule: { interval: weekly }
    open-pull-requests-limit: 5
    groups:
      dev-minor:
        dependency-type: development
        update-types: [minor, patch]
```

```sh
npm ci --ignore-scripts      # 无需 install scripts 的 CI；否则使用 allowScripts 白名单
npm audit --audit-level=high
```

## 反例

```
仓库不提交 package-lock.json，CI 直接 npm install
CI 里运行 npm install 并提交变化的 lockfile
为了让依赖 PR 变绿而 auto-merge 所有 major，并关闭安全更新 PR
```

## 判定方法

在干净克隆中运行 `npm ci` 并检查 `git status --porcelain package-lock.json` 无变化；`npm audit --audit-level=high` 与 `npm ls --omit=dev` 复核；检查 `.github/dependabot.yml` 有 `version: 2`、npm ecosystem、schedule 与 groups 策略。workflow 侧用 `gitkb_check target=workflow` 检查 WF-007（缓存 key 绑定锁文件哈希）与 WF-002（action 固定 SHA），`target=secret` 检查 SEC-002。本插件只读离线，不联网、不更新依赖。
