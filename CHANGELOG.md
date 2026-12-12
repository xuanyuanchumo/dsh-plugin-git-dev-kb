# Changelog

## 0.3.0 (2026-12-13)

### Fixed

- **仓库扫描看不到命名空间分支**：`refs/heads` 下 `feature/x`、`release/1.0` 是目录，旧实现只收 `isFile()` 的顶层项，导致 `feature/*` `release/*` 全部丢失、flow 误判（`main + feature/*` 被当成 `trunk`）。改为递归遍历。
- **不读 `.git/packed-refs`**：克隆 / `git gc` 后大多数分支只在打包文件里，现合并 loose + packed 两源。
- **`currentBranch` 取目录首项**：改为解析 `HEAD`；detached 时返回 `detached:true` 与短 SHA，不再谎报分支名。
- **worktree / submodule 的 `.git` 是文件**：按 `gitdir:` 解析，refs 走 `commondir`。
- **EOL-000 / CO-000 不可达**：`check()` 在分发前把空内容一律拒绝，而空 `.gitattributes` / `CODEOWNERS` 本身就是规则结论。现在这两个 target 放行空串，其余 target 保持拒绝。
- **桌面端仓库配置永不生效**：工具与门禁都用 `process.cwd()`（桌面端是应用安装目录）读 `.dsh/git-dev-kb.yml`。新增 `lib/cwd.js`，按 `显式 cwd → session.header.cwd → process.cwd()` 解析；门禁改为每次判定按会话 cwd 解析并做 5s 缓存。
- **结果截断按字符而非字节**：CJK 一字 3 字节，旧实现可超出 64 KiB 近 3 倍；改为 UTF-8 字节级截断且不切坏字符。
- **检索空命中兜底不确定**：改为按 id 排序取前 3，跨平台稳定。
- **语义组子串误命中**：ASCII 词改按词边界（`ci` 不再命中 `decision`），扩展匹配加复数还原。
- **`/gitkb-check` 输出原始 JSON**：`check()` 不产出 `text`，命令现在走与工具同一套格式化。
- **审计 `hasFile` 对断链软链抛异常**：改用 dirent 判断类型，不跟随符号链接。

### Added

- `gitkb_read` 工具 + `/gitkb-read` 命令：按 `id` 或 `relPath` 读条目全文，支持行号窗口，路径越界拒绝。检索只给 500 字片段，此前模型无法读到规则全文（对标成熟插件的 search/read 双工具范式）。
- `lib/format.js`：工具与命令共用校验/检索/扫描/审计文本，消除两处口径漂移。
- `gitkb_search` / `gitkb_check` 新增 `cwd` 入参；`gitkb_repo_scan` 输出补 `currentBranch`、`detached`、`headSha`、`branches` 数量与 `code`。
- 测试 97 → 122 条（分支采集 11、读取/截断 11、空内容规则 3 等），冒烟 38 → 42 项。
- `scripts/repair-session-log.mjs`（`npm run repair:session-log`）：存量会话日志迁移。0.2.0 及更早版本写入的 `git-dev-kb/*` 非 ignorable 事件会让宿主拒绝加载整份历史，本工具就地迁移为 `plugin:git-dev-kb/*` + `ignorable:true`（只重编码受影响帧，seq/time/data 原样、其余帧字节不动），自动生成 `.bak-<时间戳>` 备份，支持 `--dry-run` / `--no-backup`，写入前自校验帧数/行数/seq 序列不变。
- `tests/unit/repair-session-log.test.mjs`（6 条）：迁移口径、幂等、不可解析行拒改、备份与 dry-run、撕裂尾帧保留。

### Changed

- `engines.dsh` 由 `>=0.2.2-rc.1 <0.2.3-0 || 0.2.3-alpha.2` 放宽为 `>=0.2.2-rc.1 <0.4.0`，peer 同步；运行时下限仍由 `lib/host-floor.js` 的 `FLOOR` 兜底，`check-install` 断言「下界=FLOOR」并新增前向覆盖断言（0.2.4-rc.1 / 0.2.5 / 0.3.0-rc.1 / 0.3.9），宿主小版本升级不再被迫发版。
- 分支采样超过 1000 条时保留 `main/master/trunk/develop/dev` 控制分支，只裁剪其余分支。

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
- 宿主契约落地（依据 dsh-plugin-dev-kb 1.8.6 内嵌 DSH 官方文档镜像）：`gitkb_audit background:true` 经 `ctx.jobs.start`（owner/toolCall 归因、job 自有取消信号、拒绝/缺失同步降级明示）；提交采样优先 `ctx.subprocess.spawn`（显式 argv/stdio/graceMs，缺失降级 child_process+WARN）；每会话首次扫描经 `agent.inject` 注入仓库上下文（WeakSet 幂等、`context.enabled` 可关）；Config 布尔/数值叶子 `.volatile()` + `settings.configure({auto:true})`，业务经 `lib/live.js` 取当前值。
- `gitkb_feedback` 工具：召回不准/内容过期/规则误判持久化为 `plugin:git-dev-kb/feedback` ignorable 插件记录。
- 会话记录经官方 `appendPluginRecord(session,'plugin:git-dev-kb/*',data)` 接缝（自动 `ignorable:true`）：门禁决策 / 校验结论 / 反馈三类，只存哈希不存原文。
- `gate.targets` 按命令类型开关（插件 Config 与仓库配置均支持）。
- `templates/release-note.md`、`templates/dependency-update.md` 并经 `gitkb_template` 暴露（FR-KB-04 闭环）。
- `scripts/smoke.mjs` 离线冒烟（38 项，假 harness 调 apply + 真实 execute + 门禁 waterfall + volatile 翻转 + ignorable 记录），`npm run smoke` 并入 verify。
- `tests/unit/host-contracts.test.mjs`（9 条）；错误码 `GITKB_6003`（工具挂载后被设置停用）。
- 桌面安装就绪门禁 `scripts/check-install.mjs` + 零依赖 `lib/semver-mini.js`（includePrerelease 口径，并入 verify 第 8 道门）：断言 engines.dsh/peer 覆盖真实桌面宿主 0.2.3-alpha.2、bundle 单挂载、导入宿主包必声明 peer、files/README 安装段齐备；`--detect-host` 可从本机 app.asar 探测。
- 市场收录元数据：GitHub `topics`（dsh/dsh-plugin/deepseek-harness 等）与 homepage；README/README.en 补桌面端三路径安装、配置示例、相关插件、AI 生成声明；`files` 补 `scripts`。
- `tests/unit/ctx-get.test.mjs`（4 条，inject 守卫回归）；契约测试增至 13 条（schema 单一类型 + note 非 null）。

### Changed

- 工具集从 4 个增至 6 个，清单与 `x-components.tools` 同步；新增 `audit.enabled`、`context.enabled` 配置开关。
- 知识条目的 `rule_refs` 全部对齐 registry，移除未落地的编号引用。
- 追溯矩阵：97 条 FR 更新为 79 已实现 / 12 部分实现 / 5 规划中 / 1 非目标；详细设计新增 §14 宿主服务契约。

### Fixed

- 修复会话历史加载失败 `contains event type "git-dev-kb/check-result" ... unknown to this harness and not marked ignorable; refusing to interpret the log`：此前用裸 `session.append(customType,data)` 写非 ignorable 自定义事件，未装本插件的 harness 拒绝加载整个会话。改用官方 `appendPluginRecord`（`@deepseek-ai/dsh-session`，新增 optional peer）写 `plugin:git-dev-kb/*` 命名空间且自动 `ignorable:true` 的插件记录；离线/无会话降级 logger，绝不退回裸 append。冒烟与单测断言记录均为 ignorable 的 plugin: 类型。
- 修复 GitHub/桌面安装后激活崩溃 `cannot get property "hostVersion" without inject`：未在 `inject` 声明的服务（hostVersion/subprocess/jobs/settings/logger/commands/systemPrompt）一律改经 `ctx.get` 拓扑无关读取（新增 `lib/ctx-get.js` 统一封装，对齐官方 dsh-plugin-dev-kb postmortem 0001）；真实宿主 `dsh headless` 启动确证 inject 报错消失。
- 修复工具注册 `JsonSchemaError: unsupported JSON schema ... type arrays are not supported` 导致 `1 entry did not activate`：`gitkb_search` output.schema 的 `note` 由 `['string','null']` 改为单一 `type:'string'`，`textResult` 剔除 null/undefined note；契约测试递归断言所有工具 schema 的 type 均为单一字符串。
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
