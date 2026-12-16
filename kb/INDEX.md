# 知识条目索引

> 由 `scripts/rebuild-index.mjs` 自动生成，请勿手工编辑；改条目请编辑 `kb/builtin/**` 后重跑 `npm run verify`。
> 共 29 条（builtin 29 / team 0），按 id 排序。

| id | 标题 | 优先级 | 版本 | 路径 |
| --- | --- | --- | --- | --- |
| `anti-patterns/direct-push-main` | 反模式：直接向主干推送 | P0 | 1.0.0 | `builtin/anti-patterns/direct-push-main.md` |
| `anti-patterns/leaked-secret-not-rotated` | 反模式：密钥泄露后只删文件不轮换 | P0 | 1.0.0 | `builtin/anti-patterns/leaked-secret-not-rotated.md` |
| `anti-patterns/loosen-checks-to-pass` | 反模式：为让流水线变绿而放宽检查 | P0 | 1.0.0 | `builtin/anti-patterns/loosen-checks-to-pass.md` |
| `branch/naming` | 分支命名：前缀白名单、字符集与长度 | P1 | 1.0.0 | `builtin/branch/naming.md` |
| `branch/protected-baseline` | 受保护分支基线（评审 / 状态检查 / 线性历史 / 合并队列） | P0 | 1.1.0 | `builtin/branch/protected-baseline.md` |
| `branch/rulesets` | 仓库 Rulesets：分支/标签/推送规则叠加与最小绕过 | P1 | 1.0.0 | `builtin/branch/rulesets.md` |
| `ci/actions-permissions` | GitHub Actions 最小权限、可靠性与发布工作流隔离 | P1 | 1.2.0 | `builtin/ci/actions-permissions.md` |
| `commits/breaking-change` | 破坏性变更的声明（! 与 BREAKING CHANGE 脚注） | P0 | 1.0.0 | `builtin/commits/breaking-change.md` |
| `commits/hooks` | Git 本地钩子：pre-commit / commit-msg / pre-push 与 CI 兜底 | P1 | 1.0.0 | `builtin/commits/hooks.md` |
| `commits/message-format` | Conventional Commits 提交信息格式 | P0 | 1.0.0 | `builtin/commits/message-format.md` |
| `commits/rebase-linear` | 整理提交历史：交互式 rebase 与安全强推 | P1 | 1.0.0 | `builtin/commits/rebase-linear.md` |
| `commits/signing` | 提交签名（GPG / SSH）与验证 | P1 | 1.0.0 | `builtin/commits/signing.md` |
| `flows/gitflow` | GitFlow 分支模型与命名规范 | P0 | 1.0.0 | `builtin/flows/gitflow.md` |
| `flows/github-flow` | GitHub Flow 轻量分支模型 | P1 | 1.0.0 | `builtin/flows/github-flow.md` |
| `flows/trunk-based` | 主干开发（Trunk-Based Development）与短生命周期分支 | P1 | 1.0.0 | `builtin/flows/trunk-based.md` |
| `hygiene/gitattributes-eol` | 行尾策略：用 .gitattributes 固化 LF / CRLF | P0 | 1.0.0 | `builtin/hygiene/gitattributes-eol.md` |
| `hygiene/gitignore` | 忽略规则：.gitignore 的优先级与常见误用 | P1 | 1.0.0 | `builtin/hygiene/gitignore.md` |
| `hygiene/large-files` | 大文件与仓库体积：LFS、Release 与硬限制 | P1 | 1.0.0 | `builtin/hygiene/large-files.md` |
| `pr/pr-template` | PR 标题与描述必填规范 | P0 | 1.0.0 | `builtin/pr/pr-template.md` |
| `pr/review-checklist` | PR 评审清单：小步、可验证、可回滚 | P1 | 1.0.0 | `builtin/pr/review-checklist.md` |
| `release/npm-trusted-publishing` | npm Trusted Publishing：OIDC 免令牌发布与 provenance | P1 | 1.0.0 | `builtin/release/npm-trusted-publishing.md` |
| `release/semver-changelog` | 版本号与变更日志（SemVer + Keep a Changelog + 预发布通道） | P1 | 1.1.0 | `builtin/release/semver-changelog.md` |
| `release/tag-driven-pipeline` | 标签驱动的发布流水线：职责分离、门禁、幂等与只追加 | P1 | 1.1.0 | `builtin/release/tag-driven-pipeline.md` |
| `release/tags-releases` | 标签与 Release：附注签名标签、发布说明与只追加资产 | P1 | 1.1.0 | `builtin/release/tags-releases.md` |
| `review/codeowners` | CODEOWNERS：目录属主与强制评审 | P1 | 1.0.0 | `builtin/review/codeowners.md` |
| `review/merge-queue` | 合并队列：FIFO 集成与 merge_group 检查 | P1 | 1.0.0 | `builtin/review/merge-queue.md` |
| `security/dependency-updates` | 依赖更新与可复现安装：lockfile、npm ci、Dependabot 与安装脚本 | P1 | 1.0.0 | `builtin/security/dependency-updates.md` |
| `security/secret-scanning` | 凭据防泄漏：推送保护、最小权限与轮换 | P0 | 1.1.0 | `builtin/security/secret-scanning.md` |
| `security/supply-chain` | 构建来源证明：artifact attestations、SLSA 与 npm provenance | P1 | 1.2.0 | `builtin/security/supply-chain.md` |
