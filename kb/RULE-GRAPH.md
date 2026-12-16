# 规则-设施一致性报告

> 由 `scripts/kb-rule-graph.mjs` 自动生成，请勿手工编辑；改规则或检查器后运行 `npm run kb:rules`。
> 规则 44 条，检查器覆盖 44 条，知识条目 24 条，问题 0 个。

## 分组一致性（需求 FR-GV-02）

| 组 | 规则数 | 有实现 | 有条目引用 | 允许未文档化 |
| --- | --- | --- | --- | --- |
| audit | 7 | 7 | 1 | 6 |
| branch | 5 | 5 | 5 | 0 |
| codeowners | 4 | 4 | 3 | 1 |
| commit | 7 | 7 | 6 | 1 |
| gitattributes | 4 | 4 | 3 | 1 |
| pr | 5 | 5 | 4 | 1 |
| secret | 3 | 3 | 3 | 0 |
| workflow | 9 | 9 | 8 | 1 |

## 允许「已实现但无条目」的规则

| 规则 | 原因 |
| --- | --- |
| `AUD-001` | 审计设施存在性：缺 .gitattributes，修复动作随输出给出 |
| `AUD-004` | 审计设施存在性：缺 CODEOWNERS，修复动作随输出给出 |
| `AUD-005` | 审计设施存在性：缺 LICENSE，修复动作随输出给出 |
| `AUD-006` | 审计设施存在性：缺 CHANGELOG，修复动作随输出给出 |
| `AUD-009` | 审计设施存在性：缺 README，修复动作随输出给出 |
| `AUD-010` | 审计设施存在性：未发现 CI workflow，修复动作随输出给出 |
| `CC-000` | 空输入守卫：message 为空时直接返回错误，无可学习规范 |
| `CO-000` | 空输入守卫：CODEOWNERS 为空时直接给修复动作 |
| `EOL-000` | 空输入守卫：.gitattributes 为空时直接给修复动作 |
| `PR-000` | 空输入守卫：PR 内容为空时直接返回错误 |
| `WF-000` | 空输入守卫 / YAML 无法解析，结论即错误本身 |

## 模板设施（`gitkb_template`）

| kind | 文件 | 状态 |
| --- | --- | --- |
| ci | `templates/workflows/ci.yml` | ✅ |
| codeowners | `templates/CODEOWNERS` | ✅ |
| commit | `templates/commit.txt` | ✅ |
| dependency-ci | `templates/workflows/dependency-ci.yml` | ✅ |
| dependency-update | `templates/dependency-update.md` | ✅ |
| pr | `templates/pull_request.md` | ✅ |
| pr-labeler | `templates/workflows/pr-labeler.yml` | ✅ |
| release | `templates/release-note.md` | ✅ |
| release-ci | `templates/workflows/release.yml` | ✅ |

## 一致性结论

✅ 规则总表、检查器、知识条目、模板设施四者一致。

## 判定口径

- `RG-001`：检查器输出的编号必须在 `rules/registry.yaml` 登记；未登记的编号无法被条目引用，也无法在文档里追溯。
- `RG-002`：登记的规则必须能在检查器源码里找到输出点；「文档写了但代码没做」视为断裂。
- `RG-003`：违规项的 `doc_ref` 必须是真实条目 id，避免输出「详见 xxx」却指向不存在的文档。
- `RG-004` / `RG-005`：已实现的规则要有条目引用；例外只允许出现在允许清单，且清单项必须仍是登记规则。
- `RG-007`：`gitkb_template` 声明的每个 kind 都必须在 `templates/` 下有对应文件。
