---
name: git-dev-kb
description: 团队 Git/GitHub 流程规范检索、校验与生成（commit/分支/PR/workflow）。仓库流程需对照团队规范或提交前自检时加载；通用编程问答不用。
whenToUse: 需要按团队规范写 commit/分支/PR/workflow、做提交前校验或查询团队 Git 流程时
---

# Git 工程规范知识库

知识库根目录：`{{KB_ROOT}}`

## 按意图走最小调用路径（不要全量调一遍）

- **纯知识问答**（问规则/流程/为什么，不产出待提交内容）：直接 `gitkb_search`；片段不够或要看示例再 `gitkb_read`。不需要 `gitkb_repo_scan`，也无需 `gitkb_check`。
- **仓库任务**（写 commit/分支/PR/workflow、评审或发布）：
  1. 只有需要当前仓库上下文（flow/分支/工作区变更）且本会话尚未获取时，才调 `gitkb_repo_scan`；已注入仓库上下文就不要重复扫描。
  2. `gitkb_search` 检索规范；过滤条件不确定就省略（可用 flow/stage/tool/ci_platform/authority）。返回空结果时不要原样重试：换更具体关键词，或移除/放宽过滤。片段不够再 `gitkb_read`（id 来自检索结果，勿猜）。
  3. 用 `gitkb_generate` 生成候选（`kind`: commit / pr / workflow；workflow 的 `variant`: ci / release / pr-labeler / dependency-ci）。生成物已内置校验，未手工改动不要重复 `gitkb_check`；只有手工编写或改动了生成物才需 `gitkb_check`。
  4. 只有用户要原始模板骨架时才用 `gitkb_template`（9 类）；要可直接使用的成品用 `gitkb_generate`。
- **整仓体检**（.gitattributes / CODEOWNERS / CI / 许可证 / 变更日志）：仅在用户明确要求盘点时用 `gitkb_audit`；大仓或用户要求后台时传 `background:true`，完成后摘要会自动附加，不要轮询 `job_output` / `job_list`。
- **反馈**：仅在用户要求，或你确认出现召回不准、内容过期、规则误判时调用一次 `gitkb_feedback`；不要每次检索不理想都自动登记。
- 输出结论时，每条规范后标注 `[kb:id@version]`。

## 硬约束

- error 级违规：禁止直接输出不合规内容，必须给修正方案或明示无法满足。
- 校验失败最多复校验 2 轮；仍失败则列出冲突项与可选路径（改需求 / 申请例外 / 手动确认），不伪造合规。
- 仓库与宿主配置只读；写操作由外部工具执行且经用户确认。插件仅在用户目录 `~/.dsh/git-dev-kb/observability/` 写脱敏本地可观测日志/统计（默认开启、可配置关闭、关闭即清理）。
- 工具不可用时，直接读 `{{KB_ROOT}}/meta/topics.md` 导航到条目；找不到关键词时按 `{{KB_ROOT}}/INDEX.md` 全量清单人工定位。

## 引用格式

统一 `[kb:domain/id@version]`，例如 `[kb:commits/message-format@1.0.0]`。
