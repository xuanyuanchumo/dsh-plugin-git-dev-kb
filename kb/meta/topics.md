# 任务场景导航（Agent 首读）

> 用途：按**任务场景**快速定位条目，路径相对知识库根 `kb/`（绝对路径由技能正文注入，不在此写死）。
> 每个场景：**核心** = 先读；**扩展** = 需要细节或反例时再读。命中后仍需用 `gitkb_check` / `gitkb_audit` 复核。
> 依据标记：`official` = 官方规范/标准，`practice` = 工程实践/团队经验，`mixed` = 两者结合；`gitkb_search` / `gitkb_read` 结果会带出该标记。

## 1. 写 commit message / 本地校验
- 核心：`builtin/commits/message-format.md`（type 白名单、subject ≤72、空行、body 行宽）
- 扩展：`builtin/commits/breaking-change.md`（`!` 与 `BREAKING CHANGE` 脚注）、`builtin/commits/signing.md`（签名提交）、`builtin/commits/hooks.md`（pre-commit / commit-msg / pre-push 与 CI 兜底）

## 2. 整理提交历史
- 核心：`builtin/commits/rebase-linear.md`（交互式 rebase、`--force-with-lease`、冲突三路径）
- 扩展：`builtin/branch/protected-baseline.md`（Require linear history）

## 3. 起分支名 / 选分支模型
- 核心：`builtin/branch/naming.md`（前缀白名单、字符集、长度）、`builtin/flows/gitflow.md`、`builtin/flows/github-flow.md`
- 扩展：`builtin/flows/trunk-based.md`（短分支 + 特性开关）、`builtin/anti-patterns/direct-push-main.md`

## 4. 开 PR / 做评审
- 核心：`builtin/pr/pr-template.md`（必填段与 issue 关联）
- 扩展：`builtin/pr/review-checklist.md`（小步、可验证、可回滚）、`builtin/review/codeowners.md`（属主与强制评审）

## 5. 合并与主干健康
- 核心：`builtin/review/merge-queue.md`（FIFO、`merge_group`、失败移出）
- 扩展：`builtin/branch/protected-baseline.md`（必需检查与线性历史）、`builtin/branch/rulesets.md`（规则叠加、预期状态来源、标签/推送 ruleset）

## 6. 配 GitHub Actions
- 核心：`builtin/ci/actions-permissions.md`（permissions 分层、SHA 固定、并发、超时、发布缓存禁用、日志脱敏与特权触发风险）
- 扩展：`builtin/security/secret-scanning.md`（secrets 与推送保护）、`builtin/branch/protected-baseline.md`（哪些检查必须设为必需）、`builtin/branch/rulesets.md`、`builtin/release/tag-driven-pipeline.md`（标签驱动的发布 workflow 职责分离）、`builtin/security/dependency-updates.md`（Dependabot 与 `npm ci` / pnpm 冻结安装）

## 7. 密钥与供应链风险
- 核心：`builtin/security/secret-scanning.md`
- 扩展：`builtin/security/git-ssh-credentials.md`（SSH 密钥/PAT/deploy key 作用域与轮换）、`builtin/security/npmrc-hardening.md`（.npmrc 凭据与 registry 加固）、`builtin/security/supply-chain.md`（attestation / SLSA / npm provenance / SBOM）、`builtin/security/dependency-updates.md`（lockfile、安装脚本与依赖更新）、`builtin/security/pnpm-supply-chain.md`（pnpm 构建脚本审批、`minimumReleaseAge`、`trustPolicy`、`blockExoticSubdeps` 与锁文件扫描器多文档注意）、`builtin/release/npm-trusted-publishing.md`（OIDC 免令牌发布与验证）、`builtin/ci/actions-permissions.md`

## 8. 发布、版本号与 npm 发包
- 核心：`builtin/release/semver-changelog.md`（SemVer 映射、Keep a Changelog、next/latest 通道）
- 扩展：`builtin/release/npm-package-hygiene.md`（package.json 元数据、`files` 白名单与生命周期脚本）、`builtin/security/npmrc-hardening.md`（registry / `strict-ssl` / pnpm 凭据展开差异）、`builtin/release/tags-releases.md`（附注/签名标签、Release 只追加资产）、`builtin/release/tag-driven-pipeline.md`（ci/release/publish 分离、门禁、幂等与 registry 传播延迟轮询）、`builtin/release/npm-trusted-publishing.md`（Trusted Publishing、provenance、Staged Publishing 首次审批）、`builtin/commits/breaking-change.md`

## 9. 跨平台行尾与仓库卫生
- 核心：`builtin/hygiene/gitattributes-eol.md`（LF 默认、批处理 CRLF、二进制）
- 扩展：`builtin/hygiene/git-config-scopes.md`（Git 配置范围优先级、`includeIf` 条件包含与 `safe.directory` 禁区）、`builtin/hygiene/gitignore.md`（优先级与误用）、`builtin/hygiene/large-files.md`（LFS 与体积上限）

## 10. 大文件与仓库瘦身
- 核心：`builtin/hygiene/large-files.md`（50/100 MiB 限制、LFS、Release 分发）
- 扩展：`builtin/hygiene/gitignore.md`（避免产物入库）

## 11. 长期分支保护与合规
- 核心：`builtin/branch/protected-baseline.md`、`builtin/branch/rulesets.md`
- 扩展：`builtin/review/codeowners.md`、`builtin/pr/review-checklist.md`

## 12. 依赖更新与可复现安装（npm / pnpm）
- 核心：`builtin/security/dependency-updates.md`（lockfile、`npm ci` / pnpm 冻结安装、Dependabot groups、安装脚本白名单）
- 扩展：`builtin/security/pnpm-reproducible-install.md`（官方：pnpm 内容寻址 store 与非扁平 `node_modules`、`packageManager`、workspace/catalog、`pnpm-workspace.yaml` 配置分层与 CI 冻结安装）、`builtin/security/pnpm-supply-chain.md`（混合：构建脚本审批 `allowBuilds`/10.x `onlyBuiltDependencies`、`minimumReleaseAge` 默认 24 小时、`trustPolicy`、`blockExoticSubdeps`、多文档锁文件扫描注意）、`builtin/security/supply-chain.md`（provenance / SBOM）、`builtin/ci/actions-permissions.md`（缓存 key 与最小权限）

## 13. DSH 插件市场收录（awesome-dsh-plugin）
- 核心：`builtin/release/dsh-plugin-marketplace.md`（fork + PR、字段白名单、`dsh.bundle` / topic / 仓库年龄前置条件、发布后核验）
- 扩展：`builtin/release/npm-trusted-publishing.md`（npm 发布与 peer 预发布范围边界）、`builtin/security/supply-chain.md`、`builtin/release/tag-driven-pipeline.md`

## 14. 代码规模与模块边界（单文件行数）
- 核心：`builtin/engineering/code-boundaries.md`（400 行硬上限 / 300 行预警线、按领域与职责拆分、薄门面保持公共 API、禁止 `utils.js` 杂物间与机械切分）
- 扩展：`builtin/ci/actions-permissions.md`（CI 门禁落地）、`builtin/pr/review-checklist.md`（评审清单）

## 15. DSH 客户端面板与只读接口
- 核心：`builtin/engineering/dsh-client-panel.md`（官方：`dsh.client` / `exports["./client"]`、`window.__ModuleLoader__.load` 与 `meta.stylesheets`、`sidebar.panellist` + `main` 插槽与 disposer、`ctx.locale`、`webServer` 只读路由与回环/同源/限流守卫）
- 扩展：`builtin/release/dsh-plugin-marketplace.md`（市场收录前置 `dsh.bundle`）、`builtin/engineering/code-boundaries.md`（客户端源码按职责拆分与生成物豁免）、`builtin/security/supply-chain.md`（发布闭包与校验和）

## 16. Web 客户端可访问性（键盘 / 焦点 / 动态播报）
- 核心：`builtin/engineering/web-accessibility.md`（官方：WAI-ARIA APG Tabs 角色与 `aria-controls`、roving tabindex、方向键/`Home`/`End` 与焦点跟随、详情返回焦点管理、`role="status"` + `aria-live="polite"` 常驻播报、WCAG 2.2 对比度/非颜色状态/motion 偏好）
- 扩展：`builtin/engineering/dsh-client-panel.md`（嵌入式面板插槽与只读接口）、`builtin/engineering/code-boundaries.md`（客户端模块职责拆分）

## 17. 插件出站请求与第三方 API 加固
- 核心：`builtin/security/outbound-fetch-hardening.md`（混合：URL 白名单与 `redirect: 'manual'` 拒绝重定向、AbortController 超时与 dispose、`Content-Length` + 流式累计超限取消、错误分类 fail-soft、TTL/ETag/并发合并/失败退避、匿名最小权限）
- 扩展：`builtin/engineering/dsh-client-panel.md`（`webServer` 只读路由与 `network-outbound` 权限边界）、`builtin/security/supply-chain.md`、`builtin/ci/actions-permissions.md`（最小权限）

## 18. GitHub 源码安装（SSH over 443 / pnpm Git 拉取）
- 核心：`builtin/release/github-source-install.md`（混合：GitHub SSH over 443 + 主机指纹校验、Git `url.<base>.insteadOf` 最长前缀重写且仅用户级、`github:owner/repo` 解析与 Git 实际传输链路、pnpm `allowBuilds` 精确 Git 来源键、HTTPS 预检通过≠pnpm Git fetch 可用、固定 tag/commit 与 npm tarball 回退）
- 扩展：`builtin/security/pnpm-supply-chain.md`（Git 托管包构建脚本审批）、`builtin/security/outbound-fetch-hardening.md`（失败分类与退避）、`builtin/release/dsh-plugin-marketplace.md`（市场收录与发布）

## 19. Git/SSH 凭据与多身份配置
- 核心：`builtin/security/git-ssh-credentials.md`（官方：ed25519/RSA 4096、passphrase+ssh-agent、Windows OpenSSH 与 Git for Windows 冲突、deploy key 单仓只读/无过期、fine-grained PAT、`credential.helper`）
- 扩展：`builtin/hygiene/git-config-scopes.md`（`--show-origin --show-scope`、system/global/local/worktree、`includeIf` 条件包含、`safe.directory` 禁止 `*`）、`builtin/release/github-source-install.md`（SSH over 443 与本机重写）、`builtin/security/secret-scanning.md`

## 20. npm 包发布卫生与 .npmrc 加固
- 核心：`builtin/release/npm-package-hygiene.md`（官方：name/version、`files` 白名单、`npm pack --dry-run`、`prepublishOnly/prepack/prepare` 顺序与安装钩子、repository/license）、`builtin/security/npmrc-hardening.md`（混合：registry/`strict-ssl`/凭据注入、pnpm 不展开项目 `.npmrc` 变量、`tokenHelper` 仅用户级）
- 扩展：`builtin/release/npm-trusted-publishing.md`、`builtin/release/tag-driven-pipeline.md`（发布后 registry 传播延迟轮询）、`builtin/security/pnpm-supply-chain.md`、`builtin/security/dependency-updates.md`

团队特有约定放在 `kb/team/`，可覆盖 builtin 同 id 条目（冲突可追溯）。
