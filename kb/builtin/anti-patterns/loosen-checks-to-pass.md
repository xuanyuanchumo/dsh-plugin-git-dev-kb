---
id: anti-patterns/loosen-checks-to-pass
title: 反模式：为让流水线变绿而放宽检查
type: anti-pattern
flow: [any]
stage: [ci, review]
tool: [github, git]
ci_platform: [github-actions]
priority: P0
version: 1.0.0
last_reviewed: 2026-12-13
owner: devops-team
authority: mixed
sources: [https://docs.github.com/en/actions/reference/security/secure-use]
tags: [反模式, CI, 权限, 绕过, continue-on-error]
rule_refs: [WF-001, WF-006]
deprecated_by: null
applies_when: 为了让失败的 workflow 通过，改权限、加 continue-on-error 或注释掉检查步骤时
---

## 规则

流水线失败要修**代码或配置**，不能修**检查**。以下三种改法属于反模式，评审必须拦下：

1. 把 `permissions` 放宽成 `write-all` 或默认写权限，只为让某一步能跑；
2. 给关键 job / step 加 `continue-on-error: true`，让失败不算失败；
3. 注释掉或删掉 lint / test / secret-scan 步骤，或改用 `pull_request_target` 拿到 secrets。

放宽权限与 `pull_request_target` 都会扩大凭据暴露面；`continue-on-error` 把门禁变成装饰。

## 正例

```yaml
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@<40 位 SHA>
      - run: npm ci && npm test        # 失败就是失败，不加 continue-on-error
```

## 反例

```yaml
permissions: write-all                # 只为让发布步骤能推 tag
jobs:
  test:
    steps:
      - run: npm test
        continue-on-error: true       # 测试挂了也算绿
      # - run: npx secret-scan         # 扫出密钥，先注释掉
```

## 判定方法

`gitkb_check target=workflow` 报 WF-001（缺少 permissions 或声明过宽）与 WF-006（使用 pull_request_target）；`gitkb_audit` 会把该 workflow 计入设施盘点。改回最小权限后重跑同一校验，应只剩与被改代码相关的问题。
