# 任务场景导航（Agent 首读）

> 用途：按**任务场景**快速定位条目，路径相对知识库根 `kb/`（绝对路径由技能正文注入，不在此写死）。
> 每个场景：**核心** = 先读；**扩展** = 需要细节或反例时再读。命中后仍需用 `gitkb_check` / `gitkb_audit` 复核。

## 1. 写 commit message
- 核心：`builtin/commits/message-format.md`（type 白名单、subject ≤72、空行、body 行宽）
- 扩展：`builtin/commits/breaking-change.md`（`!` 与 `BREAKING CHANGE` 脚注）、`builtin/commits/signing.md`（签名提交）

## 2. 起分支名 / 选分支模型
- 核心：`builtin/flows/gitflow.md`、`builtin/flows/github-flow.md`
- 扩展：`builtin/flows/trunk-based.md`（短分支 + 特性开关）、`builtin/anti-patterns/direct-push-main.md`

## 3. 开 PR / 做评审
- 核心：`builtin/pr/pr-template.md`（必填段与 issue 关联）
- 扩展：`builtin/pr/review-checklist.md`（小步、可验证、可回滚）、`builtin/review/codeowners.md`（属主与强制评审）

## 4. 配 GitHub Actions
- 核心：`builtin/ci/actions-permissions.md`（permissions、SHA 固定、并发、超时）
- 扩展：`builtin/security/secret-scanning.md`（secrets 与推送保护）、`builtin/branch/protected-baseline.md`（哪些检查必须设为必需）

## 5. 处理密钥与供应链风险
- 核心：`builtin/security/secret-scanning.md`
- 扩展：`builtin/ci/actions-permissions.md`（第三方 action 的权限边界）

## 6. 发布与版本号
- 核心：`builtin/release/semver-changelog.md`（SemVer 映射、Keep a Changelog、签名标签）
- 扩展：`builtin/commits/breaking-change.md`（破坏性变更如何驱动 MAJOR）

## 7. 跨平台行尾 / 仓库卫生
- 核心：`builtin/hygiene/gitattributes-eol.md`（LF 默认、批处理 CRLF、二进制）
- 扩展：`builtin/branch/protected-baseline.md`（保护规则）、整仓盘点用 `gitkb_audit`

## 8. 长期分支保护与合规
- 核心：`builtin/branch/protected-baseline.md`
- 扩展：`builtin/review/codeowners.md`、`builtin/pr/review-checklist.md`

团队特有约定放在 `kb/team/`，可覆盖 builtin 同 id 条目（冲突可追溯）。
