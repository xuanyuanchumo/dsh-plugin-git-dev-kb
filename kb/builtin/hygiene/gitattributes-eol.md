---
id: hygiene/gitattributes-eol
title: 行尾策略：用 .gitattributes 固化 LF / CRLF
type: rule
flow: [any]
stage: [commit, ci]
tool: [git]
ci_platform: []
priority: P0
version: 1.0.0
last_reviewed: 2026-12-03
owner: devops-team
authority: official
sources: [https://git-scm.com/docs/gitattributes]
tags: [eol, gitattributes, 换行]
rule_refs: [EOL-001, EOL-002, EOL-003]
deprecated_by: null
applies_when: 跨 Windows/macOS/Linux 协作，或 CI 出现整文件 diff、脚本无法执行时
---

## 规则

仓库统一用 LF（不确定时也用 LF），Windows 专用批处理 `.bat/.cmd` 用 CRLF，并通过 `.gitattributes` 固化，而不是依赖个人 `core.autocrlf`。二进制类型标记 `-text` 或显式 binary，避免 Git 做文本转换。

## 正例

```gitattributes
* text=auto eol=lf
*.bat text eol=crlf
*.cmd text eol=crlf
*.png binary
```

## 反例

```
不写 .gitattributes，靠每人 core.autocrlf=true 各自为政
```

同一文件在不同机器上反复整文件 diff，评审噪音掩盖真实改动。

## 判定方法

`gitkb_check target=gitattributes`：EOL-001 要求存在 `eol=lf` 策略，EOL-002 要求 `.bat/.cmd` 覆盖为 CRLF，EOL-003 禁止 `* -text` 之类的全局关闭。落地后用 `git ls-files --eol` 与 `git add --renormalize .` 复核。
