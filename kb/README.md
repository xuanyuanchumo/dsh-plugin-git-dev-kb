# Git/GitHub 工程规范知识库

面向团队日常提交、评审、发布与 CI 配置的**离线只读**知识库。内容按「一个可判定规则 = 一个条目」组织：
每条都有 `id@version`、适用范围（flow/stage）、正反例和判定方法，末尾 `## 判定方法` 会指明用哪个工具校验。

## 目录结构

```
kb/
├── README.md              本文件：知识库总览与使用指南
├── INDEX.md               全部条目索引（id / 标题 / 优先级 / 路径，自动生成）
├── COVERAGE.md            builtin←team 覆盖表与六层数量（自动生成，verify 校验）
├── RULE-GRAPH.md          规则↔检查器↔条目↔doc_ref 一致性图（自动生成，verify 校验）
├── builtin/               内置条目（随插件发布，可被 team 层同 id 覆盖）
│   ├── commits/           message-format、breaking-change、signing、rebase-linear、hooks
│   ├── flows/             gitflow、github-flow、trunk-based
│   ├── branch/            naming、protected-baseline、rulesets
│   ├── pr/                pr-template、review-checklist
│   ├── review/            codeowners、merge-queue
│   ├── ci/                actions-permissions
│   ├── security/          secret-scanning、supply-chain、dependency-updates
│   ├── release/           semver-changelog、tags-releases、npm-trusted-publishing、tag-driven-pipeline
│   ├── hygiene/           gitattributes-eol、gitignore、large-files
│   └── anti-patterns/     direct-push-main、loosen-checks-to-pass、leaked-secret-not-rotated
├── team/                  团队覆盖层（同 id 覆盖 builtin，冲突可追溯）
└── meta/
    ├── topics.md          任务场景导航：先读什么、再读什么
    ├── search-index.json  全量检索索引（构建期生成）
    ├── coverage.json      覆盖关系与六层计数（`npm run kb:coverage` 生成）
    ├── rule-graph.json    规则-设施一致性图（`npm run kb:rules` 生成）
    ├── rules.json         规则参数编译产物（构建期生成）
    └── source.json        来源与版本：kbVersion、verifiedAgainst、entryCount
```

## 使用方式

1. **先导航，后检索**：按任务读 `meta/topics.md`；不确定关键词时用 `gitkb_search`（自然语言即可）。
2. **要判定就用工具**：条目里的结论一律可通过 `gitkb_check`（单条内容）/ `gitkb_audit`（整仓设施）复核，避免「文档说一套、门禁判一套」。
3. **引用带版本**：回答用户时保留 `[kb:<id>@<version>]`，便于回溯是哪一版规则给出的结论。
4. **不要静默改口径**：调整阈值改 `rules/*.yaml`；新增规则先落 `lib/check/*`，再登记 `rules/registry.yaml`。

## 维护约定

- 条目 frontmatter 必填：`id/title/type/flow/priority/version/last_reviewed/owner`；正文必须有 `## 规则` `## 正例` `## 反例` `## 判定方法`（`scripts/lint-kb.mjs` 强校验）。
- `rule_refs` 只能引用 `rules/registry.yaml` 中登记过的编号，孤链会被 lint 拒绝。
- 增删条目后必须 `npm run kb:coverage` 重新生成 `COVERAGE.md` / `meta/coverage.json`：`verify` 会比对两者与知识库是否一致，并断言 L1–L5 每层 ≥3 条（L6 团队层只统计）。
- 改规则 / 检查器 / `doc_ref` 后必须 `npm run kb:rules`：规则图会校验「总表 ↔ 检查器 ↔ 条目 ↔ 回链」四边一致，缺口进允许清单需写明原因。
- 官方来源依据记录在 `meta/source.json` 与 `docs/06-发布/PROVENANCE.md`；升级 `verifiedAgainst` 前需重跑 `npm run verify`。
- 行尾统一 LF（`.gitattributes` 固化），提交前 `scripts/verify-eol.mjs` 会把关。
