# 知识条目索引

> 由 `scripts/rebuild-index.mjs` 自动生成，请勿手工编辑；改条目请编辑 `kb/builtin/**` 后重跑 `npm run verify`。
> 共 41 条（builtin 41 / team 0），按 id 排序；依据列区分官方规范（official）、工程实践（practice）与两者结合（mixed）。

| id | 标题 | 依据 | 优先级 | 版本 | 路径 |
| --- | --- | --- | --- | --- | --- |
| `anti-patterns/direct-push-main` | 反模式：直接向主干推送 | 官方+实践 | P0 | 1.0.0 | `builtin/anti-patterns/direct-push-main.md` |
| `anti-patterns/leaked-secret-not-rotated` | 反模式：密钥泄露后只删文件不轮换 | 官方规范 | P0 | 1.0.0 | `builtin/anti-patterns/leaked-secret-not-rotated.md` |
| `anti-patterns/loosen-checks-to-pass` | 反模式：为让流水线变绿而放宽检查 | 官方+实践 | P0 | 1.0.0 | `builtin/anti-patterns/loosen-checks-to-pass.md` |
| `branch/naming` | 分支命名：前缀白名单、字符集与长度 | 官方+实践 | P1 | 1.0.0 | `builtin/branch/naming.md` |
| `branch/protected-baseline` | 受保护分支基线（评审 / 状态检查 / 线性历史 / 合并队列） | 官方规范 | P0 | 1.1.0 | `builtin/branch/protected-baseline.md` |
| `branch/rulesets` | 仓库 Rulesets：分支/标签/推送规则叠加与最小绕过 | 官方规范 | P1 | 1.0.0 | `builtin/branch/rulesets.md` |
| `ci/actions-permissions` | GitHub Actions 最小权限、可靠性与发布工作流隔离 | 官方规范 | P1 | 1.2.0 | `builtin/ci/actions-permissions.md` |
| `commits/breaking-change` | 破坏性变更的声明（! 与 BREAKING CHANGE 脚注） | 官方规范 | P0 | 1.0.0 | `builtin/commits/breaking-change.md` |
| `commits/hooks` | Git 本地钩子：pre-commit / commit-msg / pre-push 与 CI 兜底 | 官方规范 | P1 | 1.0.0 | `builtin/commits/hooks.md` |
| `commits/message-format` | Conventional Commits 提交信息格式 | 官方规范 | P0 | 1.0.0 | `builtin/commits/message-format.md` |
| `commits/rebase-linear` | 整理提交历史：交互式 rebase 与安全强推 | 官方+实践 | P1 | 1.0.0 | `builtin/commits/rebase-linear.md` |
| `commits/signing` | 提交签名（GPG / SSH）与验证 | 官方规范 | P1 | 1.0.0 | `builtin/commits/signing.md` |
| `engineering/code-boundaries` | 单文件行数与模块边界：按领域和职责拆分代码 | 工程实践 | P1 | 1.1.0 | `builtin/engineering/code-boundaries.md` |
| `engineering/dsh-client-panel` | DSH 插件客户端面板：插槽注册、模块加载、样式托管与只读路由 | 官方规范 | P1 | 1.2.0 | `builtin/engineering/dsh-client-panel.md` |
| `engineering/web-accessibility` | Web 客户端可访问性：键盘导航、标签语义与动态状态播报 | 官方规范 | P1 | 1.0.0 | `builtin/engineering/web-accessibility.md` |
| `flows/gitflow` | GitFlow 分支模型与命名规范 | 工程实践 | P0 | 1.0.0 | `builtin/flows/gitflow.md` |
| `flows/github-flow` | GitHub Flow 轻量分支模型 | 官方规范 | P1 | 1.0.0 | `builtin/flows/github-flow.md` |
| `flows/trunk-based` | 主干开发（Trunk-Based Development）与短生命周期分支 | 工程实践 | P1 | 1.0.0 | `builtin/flows/trunk-based.md` |
| `hygiene/git-config-scopes` | Git 配置分层：system/global/local/worktree 与 includeIf 条件包含 | 官方规范 | P1 | 1.0.0 | `builtin/hygiene/git-config-scopes.md` |
| `hygiene/gitattributes-eol` | 行尾策略：用 .gitattributes 固化 LF / CRLF | 官方规范 | P0 | 1.0.0 | `builtin/hygiene/gitattributes-eol.md` |
| `hygiene/gitignore` | 忽略规则：.gitignore 的优先级与常见误用 | 官方规范 | P1 | 1.0.0 | `builtin/hygiene/gitignore.md` |
| `hygiene/large-files` | 大文件与仓库体积：LFS、Release 与硬限制 | 官方规范 | P1 | 1.0.0 | `builtin/hygiene/large-files.md` |
| `pr/pr-template` | PR 标题与描述必填规范 | 官方+实践 | P0 | 1.0.0 | `builtin/pr/pr-template.md` |
| `pr/review-checklist` | PR 评审清单：小步、可验证、可回滚 | 工程实践 | P1 | 1.0.0 | `builtin/pr/review-checklist.md` |
| `release/dsh-plugin-marketplace` | DSH 插件市场收录：awesome-dsh-plugin 的 fork + PR 与上架核验 | 官方+实践 | P1 | 1.0.0 | `builtin/release/dsh-plugin-marketplace.md` |
| `release/github-source-install` | GitHub 源码安装：SSH over 443、Git 重写与 pnpm 拉取链路 | 官方+实践 | P1 | 1.0.0 | `builtin/release/github-source-install.md` |
| `release/npm-package-hygiene` | npm 发布包卫生：package.json 元数据、files 白名单与生命周期脚本 | 官方规范 | P1 | 1.0.0 | `builtin/release/npm-package-hygiene.md` |
| `release/npm-trusted-publishing` | npm Trusted Publishing：OIDC 免令牌发布与 provenance | 官方规范 | P1 | 1.0.0 | `builtin/release/npm-trusted-publishing.md` |
| `release/semver-changelog` | 版本号与变更日志（SemVer + Keep a Changelog + 预发布通道） | 官方+实践 | P1 | 1.1.0 | `builtin/release/semver-changelog.md` |
| `release/tag-driven-pipeline` | 标签驱动的发布流水线：职责分离、门禁、幂等与只追加 | 官方+实践 | P1 | 1.2.0 | `builtin/release/tag-driven-pipeline.md` |
| `release/tags-releases` | 标签与 Release：附注签名标签、发布说明与只追加资产 | 官方规范 | P1 | 1.1.0 | `builtin/release/tags-releases.md` |
| `review/codeowners` | CODEOWNERS：目录属主与强制评审 | 官方规范 | P1 | 1.0.0 | `builtin/review/codeowners.md` |
| `review/merge-queue` | 合并队列：FIFO 集成与 merge_group 检查 | 官方规范 | P1 | 1.0.0 | `builtin/review/merge-queue.md` |
| `security/dependency-updates` | 依赖更新与可复现安装：lockfile、npm ci / pnpm、Dependabot 与安装脚本 | 官方规范 | P1 | 1.1.0 | `builtin/security/dependency-updates.md` |
| `security/git-ssh-credentials` | Git 凭据与 SSH 密钥治理：密钥类型、作用域、轮换与凭据助手 | 官方规范 | P1 | 1.0.0 | `builtin/security/git-ssh-credentials.md` |
| `security/npmrc-hardening` | .npmrc 加固：配置优先级、凭据注入与 npm/pnpm 差异 | 官方+实践 | P1 | 1.0.0 | `builtin/security/npmrc-hardening.md` |
| `security/outbound-fetch-hardening` | 插件出站请求加固：白名单、超时、流式体积上限与失败退避 | 官方+实践 | P1 | 1.0.0 | `builtin/security/outbound-fetch-hardening.md` |
| `security/pnpm-reproducible-install` | pnpm 可复现安装：lockfile、冻结安装、store 与 workspace/catalog | 官方规范 | P1 | 1.0.0 | `builtin/security/pnpm-reproducible-install.md` |
| `security/pnpm-supply-chain` | pnpm 供应链安全：构建脚本审批、最低发布年龄与信任策略 | 官方+实践 | P1 | 1.1.0 | `builtin/security/pnpm-supply-chain.md` |
| `security/secret-scanning` | 凭据防泄漏：推送保护、最小权限与轮换 | 官方规范 | P0 | 1.1.0 | `builtin/security/secret-scanning.md` |
| `security/supply-chain` | 构建来源证明：artifact attestations、SLSA 与 npm provenance | 官方规范 | P1 | 1.2.0 | `builtin/security/supply-chain.md` |
