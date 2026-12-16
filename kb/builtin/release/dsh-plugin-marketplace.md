---
id: release/dsh-plugin-marketplace
title: DSH 插件市场收录：awesome-dsh-plugin 的 fork + PR 与上架核验
type: rule
flow: [any]
stage: [release]
tool: [git, github, gh, npm]
ci_platform: [github-actions]
priority: P1
version: 1.0.0
last_reviewed: 2026-12-16
owner: devops-team
authority: mixed
sources: [https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md, https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/README.md]
tags: [release, marketplace, awesome-dsh-plugin, pr, fork, dsh-plugin, 收录]
rule_refs: [WF-001, WF-002, WF-008]
deprecated_by: null
applies_when: 将 DSH 插件提交到 awesome-dsh-plugin 市场收录，或维护已收录条目时
---

## 规则

**官方规范（awesome-dsh-plugin contributing.md）**：

1. 一个 PR 只新增一个文件 `data/plugins/<owner>__<repo>.yml`（单 PR 最多 3 条）；不要手改两个自动生成的 README，也无需提交生成结果。
2. 字段白名单：`url`（`https://github.com/owner/repo`）、`name`（`owner/repo`）、`category`（官方取值表内）、`description.en`（必填、单行、句号结尾、如实描述且无营销词）；`description.zh` 可选。可选字段仅 `icon`（GitHub 托管位图 png/jpg/jpeg/webp）与 `tarball`（GitHub Release 的 `.tgz`）。禁止额外字段（含 `npm:`）和 YAML 注释；描述含 `: ` 必须加引号。
3. 仓库前置条件：`package.json` 声明 `dsh.bundle`（仅 `dsh.client` 会被拒）；仓库创建满 1 天；有真实可用代码并活跃维护；仓库带 `dsh-plugin` topic。CI 自动校验条数、bundle、仓库年龄、awesome-lint 与站点构建；维护者人工核对描述真实性、分类与重复项。
4. 推荐：发布 npm 可免 `allowBuilds`；官方 `@deepseek-ai/*` 用 `peerDependencies` 且不设上界；预发布 peer 范围必须用显式 `||` 分支覆盖对应 `major.minor.patch` 元组（如 `>=0.3.0-0`），否则 node-semver 会静默排除预发布宿主。
5. 发布后核验：新包可能短暂返回 `0.0.0-stage` 或 tarball 404；以 registry 的 `dist-tags.latest` 等于目标版本且 `dist.tarball` 可下载为准；国内镜像可能滞后，可触发 `/sync`。已发布包的 `repository` 字段必须指回被收录仓库。
6. 截图放插件仓库根 `screenshots.json`（1–8 张 GitHub 托管图片；相对路径不得以 `/` 开头或含 `..`），不要写进市场仓库。

**实践流程（fork + PR）**：先核对仓库 topic、年龄、`dsh.bundle` 与是否已收录；把 fork 对齐上游 `main`，从上游基线新建分支且只新增目标 YAML；本地按字段与引号规则自检（可运行上游 `node scripts/generate-readme.mjs`，但不提交生成 README）；推送分支后向 `awesome-dsh-plugin:main` 开 PR，标题写 `Add owner/repo (category)` 并勾选 PR 模板清单；评审反馈推同一分支并留一条说明即可；`held: author` 只是暂停待改，不是拒绝。

## 正例

```yaml
url: https://github.com/owner/repo
name: owner/repo
category: git
description:
  en: 'Offline Git workflow checks for DSH: rules, templates, and an optional commit gate.'
  zh: 'DSH 的离线 Git 流程校验：规则、模板与可选提交门禁。'
```

PR 只含 `data/plugins/owner__repo.yml`；仓库已有 `dsh.bundle`、`dsh-plugin` topic 且创建超过 1 天。

## 反例

- PR 同时修改 `README.md`、新增 `data/screenshots.json` 条目，或一次提交超过 3 个插件。
- `description.en` 含 `: ` 却未加引号；yml 写 `npm:` 字段或注释；仓库只声明 `dsh.client`。
- peer 范围只写 `>=0.2.2-rc.1` 就宣称覆盖所有预发布宿主，忽略 node-semver 的同元组预发布规则。
- `tarball` 用 `latest/download/plugin-1.2.0.tgz`（下次发版即 404）；`icon` 用 SVG 或第三方图床。

## 判定方法

1. 仓库侧：`node -e "const p=require('./package.json');console.log(Boolean(p.dsh?.bundle), p.repository?.url, p.peerDependencies)"`；`git log --reverse --format=%cI | head -1` 看创建时间；`gh repo view --json repositoryTopics`；`npm view <pkg> dist-tags.latest dist.tarball`。
2. 投稿侧：按 `contributing.md` 字段白名单检查目标 YAML 的文件名、单行句号、引号与 `category`；确认 diff 只有这一个新增文件。
3. 合并后：市场 README/站点由上游 `main` 自动重建，不应手改生成文件。
