---
id: security/git-ssh-credentials
title: Git 凭据与 SSH 密钥治理：密钥类型、作用域、轮换与凭据助手
type: rule
flow: [any]
stage: [setup, ci, review]
tool: [git, ssh, github]
ci_platform: []
priority: P1
version: 1.0.0
last_reviewed: 2026-12-30
owner: devops-team
authority: official
sources: [https://docs.github.com/en/authentication/connecting-to-github-with-ssh/about-ssh, https://docs.github.com/en/authentication/connecting-to-github-with-ssh/generating-a-new-ssh-key-and-adding-it-to-the-ssh-agent, https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys, https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens, https://git-scm.com/docs/gitcredentials]
tags: [git, github, ssh, credentials, deploy-key, pat, ssh-agent, security]
rule_refs: []
deprecated_by: null
applies_when: 配置 GitHub SSH/PAT 认证、自动化部署凭据，或排查凭据泄露与轮换时
---

## 规则

**官方规范（GitHub Docs / Git SCM）**：

- **SSH 密钥**：GitHub 推荐 `ssh-keygen -t ed25519 -C "<label>"`；不支持 Ed25519 的遗留系统用 `ssh-keygen -t rsa -b 4096`。生成时设置 passphrase，并用 `ssh-agent`（Windows 可为 OpenSSH Authentication Agent 服务）避免重复输入；硬件密钥用 `-t ed25519-sk`（不支持时 `ecdsa-sk`）。GitHub 自 2022-03-15 起不再支持 DSA；之后生成的 RSA 密钥必须使用 SHA-2 签名。
- **Windows 冲突**：Git for Windows 自带 `ssh.exe` 与系统 OpenSSH Agent 可能不互通；需显式 `git config --global core.sshCommand "C:/Windows/System32/OpenSSH/ssh.exe"`，必要时同时固定 `gpg.ssh.program` 指向系统 `ssh-keygen.exe`，或用外部 OpenSSH 安装选项。
- **Deploy key 作用域**：deploy key 绑定单个仓库、默认只读；授予写权限后等同仓库 admin/collaborator 能力；通常无 passphrase、无过期时间，且不随创建者移出仓库而失效；同一把 key 不能复用于多个仓库，多仓需每仓独立密钥并在 `~/.ssh/config` 配不同 `Host` 别名与 `IdentityFile`。大规模/跨组织自动化优先 GitHub App installation token（小时级过期、细粒度仓库权限）。
- **PAT**：优先 fine-grained PAT（限定 resource owner、仓库与最小权限并设置过期时间）；classic PAT 可访问你有权限的全部仓库，风险更大。PAT 仅用于 HTTPS Git 操作，不要把 PAT 当密码写进 remote URL；能用时改用 GitHub CLI / Git Credential Manager，或在 Actions 中使用内置 `GITHUB_TOKEN`；不再需要的 PAT 应及时删除/轮换。
- **Git 凭据助手**：`gitcredentials` 定义 `credential.helper`；`store` 为明文文件，`cache` 为内存缓存，共享/不可信机器避免 `store`；不要在 URL 中嵌入用户名/密码。

## 正例

```bash
ssh-keygen -t ed25519 -C "dev@example.com"   # 设置 passphrase
ssh-add ~/.ssh/id_ed25519
ssh -T git@github.com                         # 核对主机指纹后验证认证
git config --global --get core.sshCommand
git config --global --get credential.helper
```

```config
# 多仓库自动化：每仓独立 deploy key
Host github.com-repo-a
  HostName github.com
  IdentityFile ~/.ssh/repo-a_deploy_key
```

## 反例

- 把私钥、`ghp_...` PAT 或明文密码写入仓库、脚本、CI 日志、远程 URL 或镜像；一个 deploy key 复用到多个仓库或给只读部署授写权限。
- 用 `StrictHostKeyChecking=no` 绕过主机指纹；无 passphrase 且长期不轮换的私钥；使用已淘汰的 DSA 密钥。

## 判定方法

`ssh -T git@github.com`（或 `ssh -T -p 443 git@ssh.github.com`，见 `release/github-source-install`）验证认证；`ssh-keygen -lf ~/.ssh/id_ed25519.pub` 查看类型/指纹；`git config --show-origin --get-all credential.helper`、`core.sshCommand` 核对作用域；`gitkb_check target=secret` 检查即将提交文本中的令牌/私钥模式。
