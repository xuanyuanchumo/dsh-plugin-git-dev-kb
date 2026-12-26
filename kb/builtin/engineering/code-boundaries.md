---
id: engineering/code-boundaries
title: 单文件行数与模块边界：按领域和职责拆分代码
type: rule
flow: [any]
stage: [review, ci]
tool: [git, npm]
ci_platform: [github-actions]
priority: P1
version: 1.0.0
last_reviewed: 2026-12-26
owner: devops-team
authority: practice
tags: [engineering, code-boundaries, 单文件行数, max-lines, 模块拆分, 领域边界, 职责边界, 高内聚低耦合, 可维护性]
deprecated_by: null
applies_when: 新增或修改源码文件、代码评审、重构超长文件，或为项目设置代码规模与分层门禁时
---

## 规则

**依据归属（practice，工程实践）**：编程语言与平台没有统一的「单文件行数」官方强制标准；ESLint `max-lines` 等工具也只是可配置规则，默认值约为 300 行，SonarQube 等质量平台更关注复杂度、重复度与内聚度。行数不是目的，而是提醒「一个文件是否承担了过多职责」的可执行代理指标。本知识库把社区常见区间（300–500 行）落成团队可门禁的预算，并明确它不是厂商或语言官方规范。

**团队落地标准（工程实践，可按团队调整）**：

1. 生产源码、构建/校验脚本与测试文件的物理行数**硬上限 400 行**；**300 行**为拆分预警线（超过时应评估职责边界，不强制立即拆）。
2. 超过 400 行不得靠删除空行/压缩格式规避，也不得把文件任意切成两半凑行数；必须按**领域边界**（知识检索、可观测性、仓库配置、仓库扫描、工具契约等）与**职责边界**（纯函数核心 / IO 存储 / 编排门面 / 协议适配）拆分。
3. 拆分后的对外契约不得漂移：保留原入口文件作为**薄门面（facade）**并继续导出既有公共 API；包 `exports`、DSH 挂载入口 `lib/index.js`、工具名与 Schema 不变；内部模块依赖保持单向（门面 → 领域模块 → 纯函数核心），禁止为拆而行地制造循环依赖。
4. 不建立「`utils.js` 杂物间」：每个模块以单一职责命名（如 `filters/text/scoring/store`、`schema/load/user/effective`、`config/stats/store`）；测试与实现同边界拆分，按行为组织用例，避免一个测试文件承载多个子系统。
5. 行数豁免只允许用于自动生成的大表（如规则/索引产物），且必须在评审中写明原因；手写业务代码不设默认豁免。新增/修改代码在 `npm run verify` 中由 `scripts/check-boundaries.mjs` 自动校验，超限即失败。
6. 评审同时看「行数 + 模块职责 + 依赖方向 + 公共 API 兼容性」：一行不超也可能是职责混杂，行数达标但把领域逻辑塞进通用工具模块同样不合格。

## 正例

```text
lib/kb-search.js               # 薄门面：只编排 search 并 re-export 既有公共 API（<150 行）
lib/kb/filters.js              # 过滤字段枚举与校验（无 IO）
lib/kb/text.js                 # 分词、归一化、概念提取（无 IO）
lib/kb/scoring.js              # 概念匹配门槛、BM25、语义分、折叠（无 IO）
lib/kb/store.js                # 索引加载/缓存/条目读取（唯一碰文件系统的模块）
```

一次提交里同时给出：拆分前后公共导出对比、`npm run verify` 结果、以及架构文档中的模块职责表；超 300 行的文件在评审中说明为什么仍属单一职责。

## 反例

- 一个 600 行的 `tools.js` 同时定义 8 个工具、输出序列化、上下文注入、常量与错误处理；或一个 600 行的可观测性文件同时做配置解析、磁盘 IO、统计聚合与事件记录。
- 按「前 200 行 / 后 200 行」机械切分，结果两个文件仍各自混合 IO、领域规则与协议格式化，还产生循环依赖。
- 为了过行数门禁删除注释/压缩成一行，或把逻辑集中到无人负责的 `lib/utils.js`。
- 拆分时顺手改导出名/工具参数/返回结构却不更新文档与 CHANGELOG，导致已有调用方与宿主契约漂移。
- 把 `practice` 团队预算冒充「官方强制标准」，或用行数代替复杂度、评审和内聚度判断。

## 判定方法

1. 自动化：`node scripts/check-boundaries.mjs`（已纳入 `npm run verify`）扫描 `lib/`、`scripts/`、`tests/` 下 `.js/.mjs` 文件；超过 400 行退出码非 0 并列出文件；超过 300 行给出预警但不阻断。`--json` 可供 CI 或编辑器消费。
2. 契约兼容：对比拆分前后的公共导出（`lib/kb-search.js`、`lib/tools.js`、`lib/repo-config.js`、`lib/scan/repo.js`、`lib/observability/index.js`），并用 `npm test` 与 `npm run smoke` 验证行为未变。
3. 架构评审：检查新模块是否按领域/职责命名、依赖是否单向且无循环、是否只有存储/适配层接触 IO；详见 `docs/04-开发/内部架构.md` 的模块边界表。
