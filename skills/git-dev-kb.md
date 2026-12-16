---
name: git-dev-kb
description: 团队 Git/GitHub 工程规范检索与前置校验。涉及 commit、分支、PR、评审、workflow、发布回滚、行尾策略、密钥与仓库卫生时加载。
whenToUse: 写 commit、开 PR、配 workflow、做仓库体检、问某个流程怎么走、或提交前自检时
---

# Git 工程规范知识库

知识库根目录：`{{KB_ROOT}}`

## 固定执行序（不可跳步）

1. `gitkb_repo_scan` —— 识别当前仓库 flow 与目标分支；识别失败返回 unknown，先向用户确认，禁止猜测。
2. `gitkb_search` —— 按 flow/stage 过滤检索规范，拿到带 `[kb:id@version]` 的条目。
3. 需要完整规则正文（片段不够、要看边界条件或示例）时用 `gitkb_read`（id 或 relPath + 行号窗口），不要凭片段猜规则。
4. （如需生成）用 `gitkb_generate` 产出候选：`kind:commit`（归纳变更、过杂给可执行拆分计划）/ `kind:pr`（按模板填四段）/ `kind:workflow`（`variant` 取 ci / release / pr-labeler / dependency-ci）。生成的动机、测试与风险只接受显式占位，不要编造；需要原始模板时用 `gitkb_template`（9 类）。
5. `gitkb_check` —— 对候选做前置校验。
6. 需要盘点整个仓库的规范设施（.gitattributes / CODEOWNERS / CI / 许可证）时，用 `gitkb_audit`；大仓或用户要求后台时传 `background:true`（jobs 不可用会自动同步执行并明示）。
7. 输出结论，每条规范后标注 `[kb:id@version]`。
8. 发现条目召回不准、内容过期或规则误判时，用 `gitkb_feedback` 登记（kind + entry_id + note），供团队修订聚合。

## 硬约束

- error 级违规：禁止直接输出不合规内容，必须给修正方案或明示无法满足。
- 校验失败最多复校验 2 轮；仍失败则列出冲突项与可选路径（改需求 / 申请例外 / 手动确认），不伪造合规。
- 仓库与宿主配置只读；任何写操作由外部工具执行且经用户确认。插件仅在用户目录 `~/.dsh/git-dev-kb/observability/` 写脱敏本地可观测日志/统计（默认开启、可配置关闭、关闭即清理）。
- 工具不可用时，直接读 `{{KB_ROOT}}/meta/topics.md` 导航到条目；找不到关键词时按 `{{KB_ROOT}}/INDEX.md` 全量清单人工定位。

## 引用格式

统一 `[kb:domain/id@version]`，例如 `[kb:commits/message-format@1.0.0]`。
