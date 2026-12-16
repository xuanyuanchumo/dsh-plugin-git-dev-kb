---
id: ci/actions-permissions
title: GitHub Actions 最小权限、可靠性与发布工作流隔离
type: rule
flow: [any]
stage: [ci]
tool: [github]
ci_platform: [github-actions]
priority: P1
version: 1.2.0
last_reviewed: 2026-12-16
owner: devops-team
authority: official
sources: [https://docs.github.com/en/actions/reference/security/secure-use, https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments]
tags: [actions, ci, 权限, 安全, 发布]
rule_refs: [WF-001, WF-002, WF-003, WF-004, WF-005, WF-007, WF-008]
deprecated_by: null
applies_when: 编写或评审 .github/workflows，尤其是标签发布/包发布流水线时
---

## 规则

必须显式声明 `permissions` 且禁止 `write-all`。把写权限按 job 最小化，且不要上提到 workflow 顶层：测试/CI workflow 只给 `contents: read`；创建 GitHub Release 的 job 才给 `contents: write`；npm Trusted Publishing 的发布 job 只给 `id-token: write`（配合 `contents: read`），其他 job 不继承。第三方 action 固定到 40 位 commit SHA，并确认 SHA 来自 action 官方仓库而非 fork；`pull_request_target` 与 `workflow_run` 属于特权触发，禁止借此 checkout 不可信 PR 代码或直接信任其 artifact，能不用就不用。

配置 `concurrency` 防重复运行；CI 可 `cancel-in-progress: true`，发布/Release 必须 `cancel-in-progress: false`，避免打断进行中的发布或产生半完成资产。密钥走 secrets（或 OIDC），禁止明文；非 secret 的敏感中间值用 `::add-mask::` 脱敏，派生/编码后的新值也要登记或 mask，禁止把 JSON/XML/YAML 整块塞进单个 secret（日志脱敏会失效）；未脱敏日志出现密钥要删除日志并轮换。无需写仓库的 job 建议对 `actions/checkout` 设置 `persist-credentials: false`，减少 `GITHUB_TOKEN` 留在工作区的暴露面。每个 job 设 `timeout-minutes`。发布构建（publish/release）不要使用包管理器缓存，显式设置 `package-manager-cache: false`，避免过期缓存污染发布物。

## 正例

```yaml
permissions:
  contents: read
concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true
jobs:
  verify:
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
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
```

## 反例

```yaml
permissions: write-all
concurrency:
  group: release
  cancel-in-progress: true    # 会打断进行中的发布
jobs:
  build:
    steps:
      - uses: actions/checkout@v4
      - run: echo "token=ghp_xxxxxxxxxxxxxxxxxxxx"
```

无权限分层、未固定 SHA、明文密钥、发布可被取消。

## 判定方法

运行 `gitkb_check target=workflow`。WF-001 权限（含 `write-all`/过宽权限）、WF-002 action SHA、WF-003 concurrency、WF-004 密钥、WF-005 超时、WF-007 缓存 key、WF-008 job 依赖成环/悬空；发布构建的缓存与 `cancel-in-progress` 策略需在 workflow diff 中人工复核。缓存 key 必须绑定锁文件哈希或 commit SHA，否则跨分支会命中过期依赖。Trusted Publishing 配置见 `release/npm-trusted-publishing`。
