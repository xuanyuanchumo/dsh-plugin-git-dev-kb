---
id: commits/signing
title: 提交签名（GPG / SSH）与验证
type: rule
flow: [any]
stage: [commit]
tool: [git]
ci_platform: [github]
priority: P1
version: 1.0.0
last_reviewed: 2026-12-03
owner: devops-team
authority: official
sources: [https://git-scm.com/book/en/v2/Git-Tools-Signing-Your-Work, https://docs.github.com/en/authentication/managing-commit-signature-verification/about-commit-signature-verification]
tags: [commit, 签名, 供应链安全]
rule_refs: [BR-004]
deprecated_by: null
applies_when: 受保护分支要求签名提交，或需要对提交来源做密码学证明时
---

## 规则

受保护分支开启 Require signed commits 后，只接受签名且验证通过的提交。推荐 SSH 签名（复用 SSH key，配置成本低）；提交用 `git commit -S`，可全局 `commit.gpgsign=true`。签名身份须与提交邮箱一致，否则显示 Unverified。

## 正例

```
git config --global gpg.format ssh
git config --global user.signingkey ~/.ssh/id_ed25519.pub
git commit -S -m "fix(auth): 修复刷新"
```

## 反例

```
git commit --no-gpg-sign -m "fix(auth): 绕过签名"
```

在要求签名的分支上会产生未验证提交，PR 被阻止合并。

## 判定方法

`git log --show-signature -1` 查看签名；GitHub 分支保护页确认 Require signed commits 状态。本插件只读，不代签、不改 git 配置。
