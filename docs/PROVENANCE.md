# 内容溯源（PROVENANCE）

> 需求文档 §6.10。知识库条目可溯源、可审计。

## 来源声明



* 内置条目（`kb/builtin/`）为团队工程规范原创整理，参考 Conventional Commits、GitFlow、GitHub Flow、GitHub Actions 安全最佳实践等公开约定。

* 工程实践（清单 / 发布闭包 / 预算 / ADR）借鉴 `dsh-ops` 0.5.7 与 `dsh-plugin-dev-kb` 1.8.6 的公开实现模式，未复制其受版权保护的代码文本。

## 溯源字段

每条 kb 条目 frontmatter 含 `owner` / `last_reviewed` / `version`；`kb/meta/source.json` 记录 `sourceRepo` / `sourceCommit` / `builtAt` / `entryCount`；构建期为每条目计算 `sha256` 存入索引。

## 许可



* 本插件代码：MIT（见 LICENSE）。

* 第三方参考：见 NOTICE。
