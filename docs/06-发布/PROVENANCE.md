---
title: 内容溯源
doc_id: prov
status: current
version: 0.20.0
updated: 2026-12-30
owner: devops-team
source_of_truth:
  - kb/meta/source.json
  - SHA256SUMS
derived_from: [req]
---
# 内容溯源（PROVENANCE）

> 需求文档 §6.10（[需求分析](../01-需求/需求分析.md)）。知识库条目可溯源、可审计。

## 来源声明



* 内置条目（`kb/builtin/`）为团队工程规范原创整理，参考官方公开文档：Conventional Commits 1.0.0、`gitworkflows`（git-scm）、Pro Git「Branching Workflows」、GitHub Docs（GitHub flow / About protected branches / About code owners / Secure use reference / About push protection）、SemVer 与 Keep a Changelog 约定。

* 每条目的判定口径与上述来源对齐；来源到条目、规则、校验入口的映射见需求文档附录 I.1，避免「文档引用与实现两套」。

* 工程实践（清单 / 发布闭包 / 预算 / ADR / 知识库组织）借鉴 `dsh-ops` 0.5.7 与 `dsh-plugin-dev-kb` 1.8.6 的公开实现模式（含 `kb/README.md` + `kb/INDEX.md` + `meta/topics.md` 的三层组织），未复制其受版权保护的代码与文档正文。

* 宿主服务契约（jobs / subprocess / settings / session / tools / core / volatile Config）以 `dsh-plugin-dev-kb` 1.8.6 内嵌的 DSH 官方文档镜像为权威依据（`kb/site/reference/subsystems/*.md`、`kb/site/develop/cordis-tutorial/05-config.md`、`kb/site/reference/cookbook/adding-a-tool.md`）；本插件按契约独立实现，离线冒烟范式对齐其 `scripts/smoke.mjs`，未复制代码。接缝级口径见[详细设计 §14](../03-详细设计/详细设计.md)。

## 溯源字段

每条 kb 条目 frontmatter 含 `owner` / `last_reviewed` / `version` / `authority` / `sources`：`authority=official` 与 `mixed` 必须提供至少一条 `https://` 官方来源；`practice` 为团队/工程经验且可省略来源。`kb/meta/source.json` 记录 `sourceRepo` / `sourceCommit` / `builtAt` / `entryCount`；构建期为每条目计算 `sha256` 存入索引。

## 0.20.0 复核

本轮新增 4 条知识条目并更新 1 条（知识条目 37→41，规则/实现 44→59，`kbVersion` 0.3.0→0.4.0）；全部官方来源于 2026-12-30 复核，正文区分「官方规范」与「团队实践」，未复制原文：

- `kb/builtin/release/npm-package-hygiene.md`（`official`，`rule_refs: PKG-001~008`）：npm Docs v11 `package-json`（`https://docs.npmjs.com/cli/v11/configuring-npm/package-json`：name/version/license/`files`/`repository.url` 字段规则）、`npm-publish`（`https://docs.npmjs.com/cli/v11/commands/npm-publish`：发布前检查与 `--dry-run`/provenance 等）、`npm-pack`（`https://docs.npmjs.com/cli/v11/commands/npm-pack`：打包内容与 `files`/ignore 优先级、符号链接不打包）、`scripts`（`https://docs.npmjs.com/cli/v11/using-npm/scripts`：`prepublishOnly→prepack→prepare→postpack→publish→postpublish` 与安装期钩子、`prepublish` 弃用）。
- `kb/builtin/security/npmrc-hardening.md`（`mixed`，`rule_refs: NPMRC-001~007`）：npm Docs `config`（`https://docs.npmjs.com/cli/v11/using-npm/config`：npm 配置优先级、环境变量展开、`strict-ssl`/`registry`/凭据键）；pnpm `npmrc`（`https://pnpm.io/npmrc`：项目 `.npmrc` 不展开 registry/auth 环境变量、`tokenHelper` 仅用户级认证文件、认证文件优先级与 `pnpm_config__auth` CI 用法、`GHSA-3qhv-2rgh-x77r` 安全公告）；「团队实践」段落给出非秘密仓库 `.npmrc` + 用户级/CI 令牌的最小权限落地方案。
- `kb/builtin/security/git-ssh-credentials.md`（`official`，`rule_refs: []`）：GitHub Docs `about-ssh`（`https://docs.github.com/en/authentication/connecting-to-github-with-ssh/about-ssh`）、`generating-a-new-ssh-key-and-adding-it-to-the-ssh-agent`（`https://docs.github.com/en/authentication/connecting-to-github-with-ssh/generating-a-new-ssh-key-and-adding-it-to-the-ssh-agent`）、`managing-deploy-keys`（`https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys`）、`managing-your-personal-access-tokens`（`https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens`）；Git SCM `gitcredentials`（`https://git-scm.com/docs/gitcredentials`）。
- `kb/builtin/hygiene/git-config-scopes.md`（`official`，`rule_refs: []`）：Git SCM `git-config`（`https://git-scm.com/docs/git-config`：system/global/local/worktree 作用域与优先级、`--show-origin --show-scope`、`includeIf` 条件、`safe.directory`）与 Pro Git「Git Configuration」（`https://git-scm.com/book/en/v2/Customizing-Git-Git-Configuration`）。
- `kb/builtin/release/tag-driven-pipeline.md` 升 1.2.0：补 0.19.0 发布实测的 npm registry 传播延迟（`npm publish` 成功但验证窗口内仍不可见）与 `npm view <pkg>@<ver> --registry https://registry.npmjs.org --prefer-online` 60×10s 轮询实践，标注为团队实践而非 npm 官方承诺。

以上条目为阅读公开文档后的独立归纳；`lib/check/package.js`（PKG-001~008）与 `lib/check/npmrc.js`（NPMRC-001~007）为本项目自有纯函数实现，未复制官方或社区代码。详见[详细设计 §28](../03-详细设计/详细设计.md)。

## 0.19.0 复核

本轮新增 `kb/builtin/release/github-source-install.md`（`authority: mixed`，`rule_refs: []`；知识条目 36→37，规则与检查器保持 44 条不变，`kbVersion` 0.2.0→0.3.0），5 个官方来源均于 2026-12-30 复核：GitHub Docs「Using SSH over the HTTPS port」（`https://docs.github.com/en/authentication/troubleshooting-ssh/using-ssh-over-the-https-port`：`ssh.github.com:443`、`ssh -T -p 443 git@ssh.github.com`、`~/.ssh/config` 的 HostName/Port/User 与 GitHub Enterprise Server 不适用说明）、GitHub Docs「GitHub's SSH key fingerprints」（`https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints`：首次连接核对主机指纹）、Git SCM `git-config`（`https://git-scm.com/docs/git-config`：`url.<base>.insteadOf` 前缀替换且多命中取最长前缀）、pnpm「Package sources」（`https://pnpm.io/package-sources`：Git 托管依赖/构建脚本审批背景）与 pnpm「Settings: build」（`https://pnpm.io/settings/build`：10.26+ Git 托管包 `prepare` 的 `allowBuilds` 精确来源键、tarball 地址来自 codeload、禁止 `dangerouslyAllowAllBuilds`）。同时将 `kb/builtin/security/pnpm-supply-chain.md` 升 1.1.0 补充精确 Git 来源键并交叉引用新条目；`kb/meta/topics.md` 新增 §18、`kb/README.md` 同步目录。`lib/github-source-install.js` 与 `scripts/check-github-source-install.mjs`（`npm run install:github:check`）为本项目自有实现（只读诊断/最长前缀模拟/脱敏/错误分类/可选 `git ls-remote` 探测）。正文区分「官方规范」与「团队实践」；真实宿主验证记录（2026-12-30：本机 `github.com:443` HTTPS 20–21s 超时/重置、SSH 443 正常；隔离宿主源码安装 PASS 63.3s；本机配隔离 Git 重写复测 8.8s 成功）为实测事实，非官方文本引用；未复制任何官方或社区文档正文。详见[详细设计 §27](../03-详细设计/详细设计.md)。

## 0.18.0 复核

本轮新增两条知识条目并更新客户端面板条目（知识条目 34→36，规则与检查器保持 44 条不变）：`kb/builtin/engineering/web-accessibility.md`（`authority: official`，来源为 W3C WAI-ARIA APG Tabs 模式、APG Keyboard Interface 实践、WCAG 2.2 与 MDN ARIA Live Regions 四个公开标准/文档链接，2026-12-29 复核）总结标签页语义、键盘导航与焦点管理、动态状态播报与可感知性要求，正文将「官方规范」与「工程实践」分段；`kb/builtin/security/outbound-fetch-hardening.md`（`authority: mixed`，引用 `WF-001`，来源为 OWASP SSRF Prevention Cheat Sheet、Node.js fetch、MDN AbortController 与 Response.body 四个公开文档链接）总结 URL 白名单、`redirect: 'manual'` 拒绝重定向、AbortController 超时与卸载中止、流式体积上限与失败退避等标准依据，并单列团队落地实践。`engineering/dsh-client-panel.md` 升 1.2.0，交叉引用两篇新条目并补充流式上限/拒绝重定向/失败退避口径；`kb/meta/topics.md` 新增 §16/§17，`kb/README.md` 同步导航。所有条目为阅读公开标准/官方文档后的独立归纳，未复制原文；实现侧（`lib/web/github.js` 流式读取、失败退避与客户端本地化/ARIA 状态）为本项目自有实现，详见[详细设计 §26](../03-详细设计/详细设计.md)。

## 0.17.0 复核

本轮新增两条 pnpm 知识条目并更新依赖更新条目（知识条目 32→34，规则与检查器保持 44 条不变）：`kb/builtin/security/pnpm-reproducible-install.md`（`authority: official`，来源为 pnpm 官方文档 `https://pnpm.io/motivation`、`lockfile`、`continuous-integration`、`workspaces`、`catalogs`、`configuring`、`npmrc`、`package_json` 共 8 项，2026-12-29 复核）总结官方安装、锁文件、配置分层与 CI 冻结口径；`kb/builtin/security/pnpm-supply-chain.md`（`authority: mixed`，来源为 pnpm 官方文档 `https://pnpm.io/supply-chain-security`、`settings/build`、`settings/dependency-resolution`、`npmrc`、`lockfile`、`continuous-integration` 共 6 项）正文分段区分官方默认策略与团队落地实践（构建脚本白名单、`minimumReleaseAge`、`trustPolicy`、`blockExoticSubdeps` 与多文档锁文件扫描提醒），不把团队建议冒充官方强制。`security/dependency-updates.md` 升 1.1.0，补 pnpm 冻结安装交叉引用与 Dependabot 对 pnpm 锁文件的注意事项。**宿主/平台依据**：pnpm 12/13 时代设置名与 pnpm 10.x 常用设置名的差异已在正文显式提示，只陈述官方文档可核对的行为；GitHub Dependabot 来源沿用既有官方文档链接。未复制官方或社区文档正文。

## 0.16.0 复核

本轮新增官方规范条目 `kb/builtin/engineering/dsh-client-panel.md`（id `engineering/dsh-client-panel`，`authority: official`；知识条目 31→32，规则与检查器保持 44 条不变），来源为 DSH 官方仓库 `deepseek-ai/deepseek-harness` 公开文档（四项 URL 已逐个 HTTP HEAD 核对返回 200）：`docs/subsystems/client-modules.zh.md`（`dsh.client` / `exports["./client"]` / `window.__ModuleLoader__.load` / `meta.stylesheets` 宿主托管样式与 HMR）、`docs/subsystems/slots.zh.md`（`ctx.slots.inject` / `register`、`sidebar.panellist` 与 `main` 插槽及 disposer）、`docs/subsystems/web-server.zh.md`（`webServer.register({ kind: 'prefix', path, auth, handler })` 与清理）、`docs/defensive-patterns/remote-and-api.zh.md`（远程/出站最小暴露与自守卫）。同时更新 `engineering/code-boundaries` 至 1.1.0：扫描范围扩至 `client/` 的 `.cjs/.css`，行数豁免仅限带生成器首行标记的 `lib/client.js`。**依据归属说明**：客户端插槽名、加载器契约、`meta.stylesheets` 与 `webServer` 路由形态来自上述官方文档（`authority: official`）；`client/src/*.cjs` 纯 CJS 模块划分、零依赖打包器、迷你 React 渲染测试、GitHub 缓存/错误分类/离线降级与令牌桶守卫细节是本项目工程实现（正文「工程实践」段明确区分，不冒充官方强制）。未复制官方或社区代码/文档正文；社区插件 `dsh-plugin-anicgate` 仅用于核对公开清单与加载器形态，未复制其代码。详细实现见[详细设计 §24](../03-详细设计/详细设计.md)。

## 0.15.0 复核

本轮新增工程实践条目 `kb/builtin/engineering/code-boundaries.md`（id `engineering/code-boundaries`，`authority: practice`），并据此把 `lib/kb-search.js`、`lib/tools.js`、`lib/repo-config.js`、`lib/observability/index.js`、`lib/scan/repo.js` 按领域/职责拆分为薄门面 + 内部模块；同时新增 `scripts/check-boundaries.mjs` 与 `tests/unit/{boundaries,input-limits,security-boundaries}.test.mjs`，补充输入资源上限 `GITKB_4003` 与配置 / `.git` / workflow 符号链接越界拒绝。**依据归属说明**：编程语言与平台没有统一的「单文件行数」官方强制标准，400 行硬上限 / 300 行预警 / 300 行 ESLint `max-lines` 默认区间等均为团队工程实践预算（`authority: practice`，正文明确说明、不冒充官方规范，故不附 `sources`）；输入边界与符号链接边界是本项目在已有 `path-boundary`/可观测性链接防护基础上的安全加固设计；DSH 宿主契约与官方插件公开规范沿用 0.13.0 已记录的 `dsh-plugin-dev-kb` 官方文档镜像口径，未复制代码或文档正文。本轮知识条目 30→31 条（规则与检查器保持 44 条不变），全部为独立归纳。

## 0.14.0 复核

本轮针对 DSH 中的无效/浪费工具调用做实现与契约治理，未新增或修改知识条目与规则（30 条、44 条保持不变）：`gitkb_generate` 旧输出包含值为 `undefined` 的 `variant/blocked/tooMixed/code` 自有属性，在 DSH 桌面 `0.3.0-rc.3` 运行时 `dsh-tools` 的 `snapshotJsonValue` 校验下报 `ToolOutputError/INVALID_TOOL_OUTPUT`；据此为全部 8 个工具统一 `compactJson` 无损 JSON 输出，并在 `scripts/host-smoke.mjs` 中对安装副本的 14 个输出分支做真实运行时复核（实测结论，非官方文本引用）。检索相关性门槛、过滤枚举校验、技能最小调用路径、可观测性 `emptySearches`/`invalidArgs` 与技能描述预算均为本项目自有设计与实现；DSH 官方工具输出契约与 Cordis 服务契约沿用 0.13.0 已记录的 `dsh-plugin-dev-kb` 官方文档镜像口径，未复制代码或文档正文。

## 0.13.0 复核

本轮为全部 30 条知识条目补齐 `authority`（官方规范 / 工程实践 / 两者结合）与 `sources` 官方依据链接，新增 `kb/builtin/release/dsh-plugin-marketplace.md`，并按 awesome-dsh-plugin 最新投稿规范落地 fork + PR（https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/23649）。公开来源与关键口径：

- awesome-dsh-plugin `contributing.md` / `README.md`：收录通过 fork + PR 新增 `data/plugins/<owner>__<repo>.yml`（单 PR ≤3 条），禁止手改生成的 README；字段白名单 `url/name/category/description/icon/tarball`（不含 `npm:`）且描述含 `: ` 须加引号；仓库需有 `dsh.bundle`、创建满 1 天、带 `dsh-plugin` topic；npm 新包 24h 延迟、pnpm `allowBuilds`、`0.0.0-stage`/tarball 404、镜像 `/sync`、`repository` 必须指回收录仓库；peer 预发布范围需显式 `||` 同元组分支；https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md
- node-semver 预发布匹配规则（同上 contributing.md 实测）：预发布版本只有在该 OR 分支存在同 `major.minor.patch` 元组且带预发布标签的比较符时才满足范围。因此 `lib/semver-mini.js` 区分 `satisfies`（`engines.dsh` 宿主 includePrerelease 闸门）与 `satisfiesStrict`（peerDependencies 的 node-semver 严格口径），`check-install` 与单测同步覆盖。
- 其余条目录入的官方依据：Git SCM（gitworkflows / Branching Workflows / Rebasing / Signing / Tagging / Hooks / gitattributes / gitignore / git-check-ref-format）、GitHub Docs（GitHub flow / protected branches / rulesets / code owners / merge queue / releases / environments / secure use / push protection / large files / commit signature / Dependabot / artifact attestations）、npm Docs（trusted publishing / staged publishing / provenance / npm ci）、Conventional Commits 1.0.0、SemVer 2.0.0、Keep a Changelog 1.1.0、SLSA；链接逐条记录在对应条目的 `sources` 与需求附录 I.1。

以上均为独立归纳，未复制原文；规则编号与检查器实现未在本轮变化。

## 0.12.0 复核

新增 `kb/builtin/branch/rulesets.md`、`kb/builtin/commits/hooks.md`、`kb/builtin/security/dependency-updates.md`，并更新 Actions 安全、秘密扫描、供应链、标签发布与分支保护条目。公开来源与关键口径：

- GitHub Docs「Secure use reference」：`GITHUB_TOKEN` 默认只读与按 job 提权、第三方 action 固定全长 SHA 且核对上游仓库、`::add-mask::`/禁止结构化 secret/派生值登记、`pull_request_target` 与 `workflow_run` 特权触发不得 checkout 不可信代码、Environment required reviewers；https://docs.github.com/en/actions/reference/security/secure-use
- GitHub Docs「About rulesets / Available rules for rulesets」：分支/标签/推送 rulesets、多层规则叠加取最严格、状态检查预期来源 App、bypass 最小化、push rules 覆盖 fork 网络；https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets
- GitHub Docs「Managing environments for deployment」：required reviewers、prevent self-review、wait timer、deployment branches/tags、environment secrets；https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments
- Git SCM《Git Hooks》：客户端与服务端钩子、`pre-commit`/`commit-msg`/`pre-push`/`pre-receive` 语义与 `.git/hooks` 分发限制；https://git-scm.com/book/en/v2/Customizing-Git-Git-Hooks
- GitHub Docs「About Dependabot version updates / Dependabot options reference」：`dependabot.yml` 必填字段、`schedule.interval`、`groups`、`open-pull-requests-limit`、安全更新独立、默认签名提交；https://docs.github.com/en/code-security/dependabot/dependabot-version-updates/about-dependabot-version-updates
- npm Docs CLI v11「npm ci / config」：`npm ci` 的 lockfile 约束与冻结安装、`--ignore-scripts`、`allowScripts` 策略、`audit-level`；https://docs.npmjs.com/cli/v11/commands/npm-ci

以上均为独立归纳，未复制原文；规则编号与检查器实现未在本轮变化。

## 0.11.0 复核

新增 `kb/builtin/release/npm-trusted-publishing.md` 与 `kb/builtin/release/tag-driven-pipeline.md`、修订发布/CI 权限/供应链 4 条条目，依据公开官方文档（npm Docs「Trusted publishing for npm packages」「Staged publishing for npm packages」与 GitHub Docs 的 Actions 权限/发布说明）自行归纳，未复制原文；npm OIDC 2 天验证时限、Staged Publishing 占位与 2FA 审批、provenance 自动生成条件等口径以官方文档与本仓库 0.10.0/0.10.1 实测为据。

## 0.7.0 复核

本轮新增的 `lib/host-probe.js`、`lib/custom-rules.js`、`lib/targets.js` 与 `docs/07-决策/ADR-003-声明式自定义规则.md` 均为本项目自有实现：10 项能力清单、`safeEffect`/`safeRegister` 的降级口径、`X-001…X-999` 命名空间、ReDoS 启发式（嵌套量词 / 重复通配 / 首字符重叠分支）与 10k 扫描上限由本项目定义；`engines.dsh` 去掉上界的依据来自官方市场文档 `kb/site/guide/plugin-market.md`（「缺省表示任意版本」）的本地只读引用，未复制其正文。ADR-003 的安全取舍（不执行任意脚本）为独立决策，未沿用参考插件的脚本沙箱方案。

## 0.6.0 复核

新增的 `lib/generate.js`、用户级 Profile 解析（`loadUserProfiles`/`matchProfiles`/`loadEffectiveConfig`）与 `scripts/changelog-rules.mjs` 均为本项目自有实现：Profile 的匹配与合并口径、分支名生成约束、变更日志的规则回收规则由本项目定义；未复制参考插件代码或文档正文。Git 引用规则、Conventional Commits 与 GitHub 分支命名习惯为依据自行整理。

## 0.5.0 复核

新增的 `scripts/kb-rule-graph.mjs`、`kb/RULE-GRAPH.md`、`kb/meta/rule-graph.json`、`lib/autofix.js` 均为本项目自有实现：规则图把「总表 ↔ 检查器 ↔ 条目 ↔ doc_ref」当静态图做互校，判定口径（RG-001~008、允许清单）由本项目定义；autofix 的四种变换与 diff 渲染同样自写，未复制参考插件代码。新增条目 `branch/naming` 依据 Git refname 规则与跨平台检出限制自行整理。

## 0.4.0 复核

本轮新增的 `kb/COVERAGE.md`、`kb/meta/coverage.json`、`scripts/kb-coverage.mjs`、`scripts/feedback-report.mjs` 全部为本项目自有实现（`overrides/teamOnly/六层计数` 的口径由本项目 `LAYERS` 常量定义），未复制参考插件的代码或文档正文；新增两条 L5 反模式依据 Git / GitHub 官方文档（凭据轮换、最小权限）与 Actions 安全指南，阅读后自行改写。

## 许可



* 本插件代码：MIT（见 LICENSE）。

* 第三方参考：见 NOTICE。
