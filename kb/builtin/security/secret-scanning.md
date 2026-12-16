---
id: security/secret-scanning
title: 凭据防泄漏：推送保护、最小权限与轮换
type: rule
flow: [any]
stage: [commit, ci, release]
tool: [git]
ci_platform: [github]
priority: P0
version: 1.1.0
last_reviewed: 2026-12-16
owner: devops-team
authority: official
sources: [https://docs.github.com/en/code-security/secret-scanning/introduction/about-push-protection, https://docs.github.com/en/actions/reference/security/secure-use]
tags: [secret, 供应链安全, token]
rule_refs: [SEC-001, SEC-002, SEC-003]
deprecated_by: null
applies_when: 涉及令牌、密钥、连接串的提交与流水线配置
---

## 规则

凭据一律走 Secrets/Vault，禁止明文入库；启用 Secret scanning 与 Push protection，让平台在 push 时拦截并留痕。一旦泄漏：先吊销轮换，再清理历史（`git filter-repo`），最后排查使用记录——只删文件不等于止损。令牌按最小权限发放，优先细粒度 PAT / OIDC 短期凭证，禁止把 JSON/XML 整块塞进单个 secret（脱敏会失效）；非 secret 的敏感中间值用 `::add-mask::`，派生或编码后的值同样要登记/脱敏。日志脱敏只在 runner 可访问该 secret 时可靠，未脱敏日志出现密钥必须删除日志并轮换。可在 Rulesets 启用 `Require secret scanning alerts are resolved`（公开预览）阻止含未解决密钥告警的 PR 合并，见 `branch/rulesets`。

## 正例

```yaml
env:
  TOKEN: ${{ secrets.DEPLOY_TOKEN }}
```

## 反例

```js
const token = "ghp_XXXXXXXXXXXXXXXXXXXX";  // 明文入库
```

## 判定方法

`gitkb_check target=secret` 做静态模式匹配（SEC-001 私钥块、SEC-002 平台令牌/云 AK、SEC-003 内网地址）；平台侧另行核对 Push protection 是否开启；`git log -p -S <片段>` 排查历史残留。
