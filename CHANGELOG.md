# Changelog

## 0.2.0 (2026-12-03)

### Added

- 知识库扩充到 15 条：新增 `flows/trunk-based`、`commits/breaking-change`、`commits/signing`、`branch/protected-baseline`、`pr/review-checklist`、`review/codeowners`、`security/secret-scanning`、`release/semver-changelog`、`hygiene/gitattributes-eol`。
- `gitkb_audit` 工具与 `/gitkb-audit` 命令：整仓盘点 `.gitattributes` / CODEOWNERS / CI / 许可证 / 变更日志，复用校验规则并输出 0–100 评分与定位信息。
- 新校验目标 `gitattributes`（EOL-000~003）与 `codeowners`（CO-000~003）。
- `kb/README.md` 总览与 `kb/INDEX.md` 自动索引；`meta/topics.md` 升级为「场景 → 核心/扩展」导航。
- `rules/registry.yaml`：规则编号唯一白名单，lint 拒绝 `rule_refs` 孤链。
- `AUD-*` 审计规则；`CC-006`（破坏性变更声明）、`WF-006`（`pull_request_target`）校验。
- 知识库增至 21 条：新增 `commits/rebase-linear`、`hygiene/gitignore`、`hygiene/large-files`、`release/tags-releases`、`review/merge-queue`、`security/supply-chain`，均以 Git / GitHub 官方文档为依据。
- `scripts/sync-version.mjs`：`--check / --set / --bump` 三种模式，一次同步 `package.json`、`dsh-plugin.json`、`kb/meta/source.json`、`doc-manifest.json` 与全部文档 frontmatter，纳入 `verify`。

### Changed

- 工具集从 4 个增至 5 个，清单与 `x-components.tools` 同步；新增 `audit.enabled` 配置开关。
- 知识条目的 `rule_refs` 全部对齐 registry，移除未落地的编号引用。

### Fixed

- `codeowners` 校验把整行注释误当规则，导致带注释的合法文件被判 error。

### Removed

- `rules/workflow.yaml` 并入 `rules/registry.yaml`（单一事实源）。

### Docs

- `docs/` 按生命周期重组为 `01-需求 / 02-总体设计 / 03-详细设计 / 04-开发 / 05-测试 / 06-发布 / 07-决策`，新增文档中心与 `doc-manifest.json`（版本单一来源）。
- 新增《总体设计》《详细设计》《测试与验收》，补齐「需求 → 总体 → 详细 → 开发 → 测试 → 发布」链条。
- 新增 `scripts/check-docs.mjs`：frontmatter、版本一致、文档链无环、站内链接、`source_of_truth` 可达、未登记文档检查，纳入 `npm run verify`。
- 全部文档版本与插件版本统一为 0.2.0；旧 `v1.x` 仅保留为内容修订轮次。
- 《需求分析》拆分为主文档 + 三篇附录（术语与规则 / 边界与合规 / 工程与落地），主文档由 1767 行降至 1486 行，附录登记 `doc-manifest.json` 并纳入文档链检查。

## 0.1.1 (2026-12-03)

### Fixed

- 门禁改为官方 `{ kind: 'ask' }` 决策，审批完全委托宿主（不再自建 `approval.request`）。
- 门禁 `deny` 补齐 `info.name`，符合 `ToolErrorInfo` 契约。
- 技能正文注入的 KB 路径统一为正斜杠，修复 Windows 反斜杠破坏 Markdown 转义。
- 工具 `output.schema` 统一为「必有 `text`」的容错形状，结构化错误不再触发 `INVALID_TOOL_OUTPUT`。
- 版本横幅改为比较「已验证宿主版本」与「实际宿主版本」，不再混用知识库版本号。
- YAML 子集解析器按 YAML 语义还原双引号转义（修复分支正则 `\\d` 失效）。

### Added

- `scripts/verify-eol.mjs`：把 `.gitattributes` 的 LF/BOM/末换行策略变成可执行门禁，纳入 `npm run verify`。
- `.github/workflows/ci.yml`：ubuntu + windows 双平台验证，最小权限、SHA 固定、concurrency、timeout。
- 门禁单元测试（14 条）、仓库扫描测试、YAML 解析测试。
- 清单改为最小权限：只保留 `filesystem-read`，移除未使用的 `subprocess`。

## 0.1.0 (2026-12-03)

- 初始脚手架：4 个 `gitkb_*` 工具、技能、`/gitkb` 命令、硬规则提示段、可选门禁。
- 知识库种子条目 6 条（commit/branch/pr/ci/anti-pattern）+ 规则编译 + 本地检索索引。
- 工程化：声明式清单 `dsh-plugin.json`、发布闭包校验、schema/token 预算、prepack 守卫。
- 零运行时依赖；脚本/测试离线可跑；仓库 LF 由 `.gitattributes` 固化。
- 配套需求文档 v1.4（工程化与发布闭包版）。
