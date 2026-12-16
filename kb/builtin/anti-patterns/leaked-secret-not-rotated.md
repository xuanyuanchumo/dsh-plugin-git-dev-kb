---
id: anti-patterns/leaked-secret-not-rotated
title: 反模式：密钥泄露后只删文件不轮换
type: anti-pattern
flow: [any]
stage: [commit, ci, release]
tool: [git, github]
ci_platform: [github-actions]
priority: P0
version: 1.0.0
last_reviewed: 2026-12-13
owner: security-team
authority: official
sources: [https://docs.github.com/en/code-security/secret-scanning/introduction/about-push-protection, https://docs.github.com/en/actions/reference/security/secure-use]
tags: [反模式, 密钥, 泄露, 轮换, 历史]
rule_refs: [SEC-001, SEC-002]
deprecated_by: null
applies_when: 提交里出现 token / 私钥，随后用一次新提交删除该文件并宣称「已处理」时
---

## 规则

密钥一旦进入提交历史就视为**已泄露**：删文件、`git rm`、`rebase` 都只是让它在最新树里看不见，旧对象仍在本地与远端（fork、CI 缓存、克隆）。正确处理顺序固定：

1. **先轮换/吊销**（改密码、撤销 token、换 key），让旧凭据立刻失效；
2. 再清理历史（`git filter-repo` 或平台 secret scanning 的撤销建议）并强推；
3. 最后补防：开启 push protection，把该模式加进扫描规则。

只做第 2 步不做第 1 步，等于把有效凭据留给任何拿到旧克隆的人。

## 正例

```
# 1) 平台上先 revoke token，签发新 token 存入 Secrets
# 2) 清理历史并强推（共享分支需先广播）
git filter-repo --path config/credentials.json --invert-paths
# 3) 开启 push protection，提交前本地扫描
```

## 反例

```
git rm config/credentials.json
git commit -m "chore: remove credentials"
git push
# 旧 token 仍然有效，历史里仍可检出
```

## 判定方法

`gitkb_check target=secret` 对含私钥块 / token 的内容报 SEC-001、SEC-002；对历史已存在的泄露，用平台的 secret scanning 告警核对「是否已 revoke」。`gitkb_audit` 检查仓库是否有 `.gitattributes` 等基础防线的同时，应人工确认告警状态为 revoked 而非 dismissed。
