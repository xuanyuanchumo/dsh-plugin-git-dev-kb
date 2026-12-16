---
id: review/codeowners
title: CODEOWNERS：目录属主与强制评审
type: rule
flow: [any]
stage: [review]
tool: [git]
ci_platform: [github]
priority: P1
version: 1.0.0
last_reviewed: 2026-12-03
owner: devops-team
authority: official
sources: [https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners]
tags: [codeowners, 评审, 权限]
rule_refs: [CO-001, CO-002, CO-003]
deprecated_by: null
applies_when: 仓库需要按目录自动指派评审人，或对关键路径强制属主批准时
---

## 规则

CODEOWNERS 放在 `.github/`、根目录或 `docs/`，三者只取第一个命中的。规则**最后匹配优先**，所以通配 `*` 必须写在最前做兜底。团队属主写成 `@org/team`，且团队必须对该仓库有写权限，否则不会被请求评审。关键目录（CI、发布脚本、基础设施）应单独指派，避免「谁都能改流水线」。

## 正例

```
* @org/core
/.github/ @org/devops
/scripts/release/ @org/release-managers
```

## 反例

```
/scripts/release/ @org/release-managers
* @org/core
```

兜底写在最后，会把前面所有规则覆盖掉。

## 判定方法

`gitkb_check target=codeowners`：CO-001 校验行格式（pattern + 至少一个 owner），CO-002 检查是否存在 `*` 兜底且位于首条，CO-003 检查团队写法为 `@org/team`。
