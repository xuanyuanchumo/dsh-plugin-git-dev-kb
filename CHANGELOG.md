# Changelog

## 0.20.0 (2026-12-30)

官方规范知识库扩容与发布配置校验闭环：从 npm / pnpm / Git / GitHub 官方或权威文档新增 4 条知识条目（`release/npm-package-hygiene`、`security/npmrc-hardening`、`security/git-ssh-credentials`、`hygiene/git-config-scopes`，条目 37→41，`kbVersion` 0.3.0→0.4.0），`release/tag-driven-pipeline` 升 1.2.0 补 npm registry 传播延迟轮询实践；新增 `gitkb_check` 校验目标 `package`（PKG-001~008，`package.json` 打包卫生）与 `npmrc`（NPMRC-001~007，`.npmrc` 安全加固），并接入 `gitkb_audit` 与规则图（规则/实现 44→59）；加固发布门禁（锁定 publish 验证 `--prefer-online` + 60×10s 轮询、纳入已验证宿主 DSH 0.3.0-rc.3、host-smoke 扩至 8 工具 16 分支）。

### Added

- 知识条目 `kb/builtin/release/npm-package-hygiene.md`（`authority: official`，`rule_refs: PKG-001~008`，npm Docs v11 package-json / npm-publish / npm-pack / scripts，2026-12-30 复核）：name/SemVer/license/`files`/`repository.url` 字段规则、ignore 与白名单优先级、符号链接不打包、`npm pack --dry-run`、生命周期顺序与 `prepublish` 弃用、安装期钩子风险、provenance 建议。
- 知识条目 `kb/builtin/security/npmrc-hardening.md`（`authority: mixed`，`rule_refs: NPMRC-001~007`，npm Docs config/publish + pnpm npmrc，含 `GHSA-3qhv-2rgh-x77r`）：明文凭据/`strict-ssl=false`/明文 HTTP registry 风险与 `tokenHelper` 仅在用户级认证文件读取；正文区分 npm 与 pnpm 对项目 `.npmrc` 环境变量展开差异，并给出非秘密仓库配置与 CI 认证实践。
- 知识条目 `kb/builtin/security/git-ssh-credentials.md`（`authority: official`，`rule_refs: []`，GitHub Docs about-ssh / SSH key / deploy keys / PAT + Git SCM gitcredentials）：ed25519/`-sk` 与 RSA 4096、passphrase + ssh-agent、Windows `core.sshCommand`、deploy key 权限边界、fine-grained PAT 最小权限与轮换、`credential.helper` 明文风险。
- 知识条目 `kb/builtin/hygiene/git-config-scopes.md`（`authority: official`，`rule_refs: []`，Git SCM git-config + Pro Git）：system/global/local/worktree 优先级、`--show-origin --show-scope`、`includeIf` 条件、`safe.directory` 禁止 `*`。
- 校验目标 `package`：`lib/check/package.js` 实现 PKG-001~008（JSON 对象/合法 name/SemVer、`files` 白名单、安装期脚本告警、弃用 `prepublish`、缺 `repository.url`、缺 `license` info），`gitkb_check({target:"package"})` 可直接调用。
- 校验目标 `npmrc`：`lib/check/npmrc.js` 实现 NPMRC-001~007（明文凭据 error、`strict-ssl=false`、非回环明文 HTTP registry、回环 HTTP warn、`${ENV}` 占位 info、未显式 registry info、项目级 `tokenHelper` warn）。
- `tests/unit/package-npmrc.test.mjs`（7 条）覆盖本仓库 `package.json` 零违规、非法字段、安装脚本/`prepublish` 告警、统一入口空输入与占位符、明文凭据/SSL/registry、未显式 registry 与 `tokenHelper`、审计复用并带文件名。
- `rules/registry.yaml` 新增 `package`（PKG-001~008）与 `npmrc`（NPMRC-001~007）规则组（规则 44→59）；`lib/audit/repo.js` 在仓库存在 `package.json`/`.npmrc` 时复用校验并带文件名。
- `scripts/check-release.mjs` 增加 `.github/workflows/publish.yml` 的 `--prefer-online` 与 `seq 1 60` 断言；`scripts/smoke.mjs` 增加 package/npmrc 工具入口断言（88→90 项）；`scripts/host-smoke.mjs` 增加两个工具用例（安装副本 8 工具 16 分支）。

### Changed

- `kb/builtin/release/tag-driven-pipeline.md` 升 1.2.0：补 0.19.0 真实发布遇到的 npm registry 传播延迟现象，以及 `npm view <pkg>@<version> --prefer-online` 轮询 60 次×10s 的验证实践。
- `kb/meta/topics.md` 新增 §19（Git/SSH 凭据与多身份配置）与 §20（npm 包发布卫生与 `.npmrc` 加固），更新 §7/§8/§9 交叉引用；`kb/README.md` 同步背景条目目录。
- `kb/meta/source.json` 的 `kbVersion` 0.3.0→0.4.0；重建索引/搜索索引/覆盖/规则图：41 条（official 25 / practice 4 / mixed 12）、规则/实现 59、问题 0。
- `scripts/check-install.mjs` 已验证宿主纳入 `0.3.0-rc.3`，并断言 package/npmrc 模块与 README 能力；`scripts/kb-rule-graph.mjs` 规则编号扫描支持 2~6 位前缀。
- 版本统一 0.20.0（`sync-version`），`lib/client.js` 重建为 0.20.0（103,924 bytes、10 模块、CSS 22,712 bytes，仅版本头变化）。
- README/README.en 能力段更新为 41 条知识、`gitkb_check`/`gitkb_audit` 支持 `package.json`/`.npmrc`、host-smoke 16 分支与已验证宿主 0.3.0-rc.3。
- 文档基线同步为 0.20.0：需求分析（FR-CK-09/10）、追溯矩阵（103 条）、附录、总体设计、详细设计（新增 §28）、内部架构、测试与验收、发布流程（第 14 条）、PROVENANCE、文档中心版本表；基线：41 条知识、59 条规则、358 条测试（356 通过 / 2 Windows 符号链接跳过）、158 个手写文件 + 1 个带标记豁免产物、EOL 264 文件、90 项离线冒烟、16 分支 host-smoke、15 篇文档、SHA256SUMS 16 项、schema 1163/1200。

### Fixed

- **发布配置校验缺口**：此前只校验 commit/branch/PR/workflow/secret/gitattributes/codeowners，缺少对 `package.json` 与 `.npmrc` 的发布/安装配置检查；现补齐 PKG/NPMRC 规则、纯函数检查器、工具与审计接入、规则图与门禁，避免明文凭据、明文 HTTP registry、`strict-ssl=false`、缺 `files` 白名单、安装期钩子等配置漂移。
- **规则图前缀识别**：`scripts/kb-rule-graph.mjs` 原正则只识别 2~4 位大写前缀，会漏掉 `NPMRC-*`；放宽为 2~6 位并纳入检查器清单。
- **发布后验证回退风险**：`check-release.mjs` 现在锁定 `publish.yml` 的 `--prefer-online` 与 60 次轮询，防止 0.19.0 的 registry 传播延迟导致验证失败的问题回退。

### Security

- PKG 规则为静态只读校验，不执行 `npm install`/生命周期脚本、不读 `.git`、不联网、不写盘；`gitkb_check` 输入受 512 KiB 上限约束。
- NPMRC 规则拦截明文 `_authToken`/`_auth`/`_password`、`strict-ssl=false` 与非回环明文 HTTP registry（仅放行 `${ENV}` 占位），对项目级 `tokenHelper` 与回环 HTTP 给出告警；不读取用户主目录文件，不打印凭据值。
- 知识库明确凭据只放用户级/CI 密钥管理，仓库 `.npmrc` 不含秘密；deploy key 写权限等同 admin、无过期；PAT 最小权限与过期轮换；`safe.directory` 禁止 `*`、禁止 `StrictHostKeyChecking=no`。

### 受影响规则（0.20.0）

> 差异范围 `v0.19.0..HEAD`；新增 15 / 修改 0 / 删除 0：新增 `PKG-001`、`PKG-002`、`PKG-003`、`PKG-004`、`PKG-005`、`PKG-006`、`PKG-007`、`PKG-008`（8 条）与 `NPMRC-001`、`NPMRC-002`、`NPMRC-003`、`NPMRC-004`、`NPMRC-005`、`NPMRC-006`、`NPMRC-007`（7 条）；规则总数 44→59、规则图 0 问题。既有规则与 `commit/branch/pr/workflow/secret/gitattributes/codeowners` 检查器行为不变。

### 迁移提示

- 无配置键变化、无权限变化、无宿主兼容范围变化（`engines.dsh` 仍只设下限、无上界）。
- 新校验仅新增可选 `gitkb_check` target（`package`、`npmrc`）并在 `gitkb_audit` 遇到对应文件时自动纳入；此前通过的仓库不会因既有规则新增违规而被阻断。
- 仓库级 `.npmrc` 不得包含明文令牌、`strict-ssl=false` 或非回环 `http://` registry；认证信息放用户级认证文件/CI 密钥，必要时使用 `${ENV}` 占位并注意 pnpm 项目级不展开变量。
- 发布配置建议显式维护 `files` 白名单、避免安装期脚本与已弃用 `prepublish`，补齐 `repository.url`/`license`。

## 0.19.0 (2026-12-30)

GitHub 源码安装闭环与知识库增强：新增 `release/github-source-install`（`mixed`，5 个官方来源：GitHub SSH over HTTPS 443 与 SSH 指纹、Git `url.<base>.insteadOf`、pnpm package sources 与 build settings）知识条目（知识条目 36→37，规则保持 44 条不变），补齐受限网络下 GitHub 源码安装/SSH over 443/主机指纹/Git 重写/pnpm Git 拉取与 `allowBuilds` 精确来源键的最佳实践；新增只读诊断工具 `npm run install:github:check`（默认零外网，`--probe` 用真实 `git ls-remote` 验证与 pnpm 相同的 Git 传输链路），修复“HTTPS 预检通过但 pnpm 自身 Git fetch 仍因同一链路失败”的诊断缺口；README 中英与 doc 集同步安装排障指引与 0.19.0 基线。

### Added

- 知识条目 `kb/builtin/release/github-source-install.md`（`authority: mixed`，`rule_refs: []`）：GitHub SSH over HTTPS 端口 `ssh.github.com:443` 与官方主机指纹核验、禁止 `StrictHostKeyChecking=no`；Git `url.<base>.insteadOf` 最长前缀语义与用户级本仓库专用重写；`github:owner/repo` 的 pnpm 解析/Git 拉取链路与 HTTP HEAD 预检不一致；Git 托管包 `prepare` 的 `allowBuilds` 精确 Git 来源键（`git+https` 与 `git+ssh` 不同、Git URL 保留 `git@` 用户名）；固定 tag/commit、npm tarball 回退与隔离 profile 验证；记录 2026-12-30 真机：本机 `github.com:443` HTTPS 20–21s 超时/重置、SSH 443 正常；隔离宿主源码安装 PASS 63.3s（预检 + SSH 443 + pnpm 拉取 + prepare），本机配重写复测 8.8s 成功。
- 诊断纯函数模块 `lib/github-source-install.js`：`extractRepoSlug`/`buildHttpsUrl`、`parseGitUrlRewrites`、`matchRewrite`（按 Git 官方最长前缀规则模拟重写）、`sanitizeUrl`/`sanitizeDetail`（隐藏凭证并去掉 query/hash）、`summarizeSshG`、`classifyGitError`（timeout/host_key/auth/dns/refused/network_reset/not_found/unknown），零依赖、无 IO。
- 诊断 CLI `scripts/check-github-source-install.mjs`（`npm run install:github:check`）：默认只读零外网，读取 `git config` 的 `url.*.insteadOf` 与 `ssh -G` 生效 host/port/user；`-- --probe` 执行 `git ls-remote --heads`（Git 自动应用重写，`GIT_TERMINAL_PROMPT=0` + BatchMode + ConnectTimeout 限时）并输出脱敏 JSON/人类可读提示；`--json`、`--timeout`、`--repo` 可用。
- 安装门禁 `scripts/check-install.mjs` 新增断言：`scripts.install:github:check`、诊断脚本与模块存在、README 含 `ssh.github.com` 与 `insteadOf` 排障指引。
- 测试 `tests/unit/github-source-install.test.mjs`（6 条）：仓库 slug/URL 归一化、重写解析与最长前缀、URL 脱敏、`ssh -G` 摘要、Git 错误分类、CLI `--json` 只读输出结构。
- `kb/meta/topics.md` 新增 §18 GitHub 源码安装（SSH over 443 / pnpm Git 拉取）；`kb/README.md` 同步 release 目录；`security/pnpm-supply-chain` 升 1.1.0 补充 Git 托管包 `allowBuilds` 精确来源键与交叉引用。

### Changed

- `kb/meta/source.json` 的 `kbVersion` 0.2.0→0.3.0（条目变更独立递增）；重建索引/搜索索引/覆盖报告/规则图：37 条（official 22 / practice 4 / mixed 11），规则 44 条、错误 0 条；客户端 bundle 重建为 0.19.0（103,924 bytes、10 模块、CSS 22,712 bytes，仅版本头变化）。
- README/README.en 安装段新增「GitHub 源码安装网络排障（SSH over 443）」：用户级本仓库专用 `insteadOf` 示例、`install:github:check -- --probe`、主机指纹与禁止关闭校验、npm tarball/固定 tag 建议。
- 文档基线同步为 0.19.0：需求分析、追溯矩阵、附录、总体设计、详细设计（新增 §27）、内部架构、测试与验收、发布流程、PROVENANCE、文档中心版本表；基线：37 条知识、351 条测试（349 通过 / 2 Windows 符号链接跳过）、155 个手写文件 + 1 个带标记豁免产物、EOL 257 文件、88 项离线冒烟、15 篇文档、SHA256SUMS 16 项。

### Fixed

- **GitHub 源码安装诊断缺口**：此前 README 仅给出 `github:owner/repo` 安装命令，受限网络下无只读诊断与 SSH over 443 重写指引，且 HTTPS 预检通过无法证明 pnpm 的 Git fetch 可用；现补齐知识条目、中英 README 排障段、`install:github:check` 与 `check-install` 文档断言，形成“诊断 → 修复 → 验证 → 发布”闭环。
- **pnpm Git 托管包审批键模糊**：`security/pnpm-supply-chain` 补明确 `allowBuilds` 必须匹配精确 Git 来源，避免仅写包名或混用 `git+https`/`git+ssh` 导致 `prepare` 被阻止。

### Security

- 诊断脚本默认零网络、零写盘；`--probe` 只调用 `git ls-remote --heads`，显式禁用交互提示、SSH BatchMode 与 8s ConnectTimeout、受限超时；输出脱敏 URL（隐藏密码、去掉 query/hash）且不打印私钥路径/凭证。
- 文档明确仅用户级 `~/.gitconfig`/`~/.ssh/config` 配置主机重写，禁止写入仓库或 CI；主机密钥必须对照 GitHub 官方指纹核验，禁止 `StrictHostKeyChecking=no`；`allowBuilds` 禁止 `dangerouslyAllowAllBuilds`。
- 本轮不新增权限、不改变出站白名单/只读路由/写盘边界，`ui.github=false` 零出站行为不变。

### 受影响规则（0.19.0）

> 差异范围 `v0.18.0..HEAD`；新增 0 / 修改 0 / 删除 0；未改动 `rules/registry.yaml` 与 `lib/check/*` 检查器实现，规则总数保持 44、规则图 0 问题。新增知识条目 `release/github-source-install`（`rule_refs: []`）并补充 `security/pnpm-supply-chain`（既有 `WF-001`/`WF-004`/`SEC-002` 不变）；受影响面为知识库发布/安装导航、GitHub 源码安装体验与安装就绪门禁。

### 迁移提示

- 无配置键变化、无权限变化、无宿主兼容范围变化（`engines.dsh` 仍只设下限、无上界）。
- 若本机 `github.com:443` HTTPS 超时/重置而 SSH 443 可用：先跑 `npm run install:github:check -- --probe`，再在用户级 `~/.gitconfig` 仅为本仓库添加 `ssh://git@ssh.github.com:443/...` 的 `insteadOf` 重写；不要提交到仓库或 CI，首次连接按官方指纹核验主机密钥。
- pnpm 10.26+ 安装 Git 托管包且存在 `prepare` 时，`allowBuilds` 需按精确 `git+https`/`git+ssh` 来源授权；生产/CI 优先 npm tarball 或固定 tag/commit。

## 0.18.0 (2026-12-29)

可访问性与出站请求加固：新增 Web 客户端可访问性（`engineering/web-accessibility`，`official`）与插件出站请求加固（`security/outbound-fetch-hardening`，`mixed`）两条知识条目（知识条目 34→36，规则保持 44 条不变），`engineering/dsh-client-panel` 升 1.2.0 并交叉引用；GitHub 客户端改为流式读取并在超过 256 KiB 时立即 `reader.cancel()`、`redirect: 'manual'` 显式拒绝 3xx 重定向、失败后 30 秒退避避免离线/限流时重复外呼；客户端知识库结果区使用常驻 `role="status"` + `aria-live="polite"` 播报，GitHub 归档/缓存旧数据/部分缺失与刷新失败横幅迁入中英 i18n 并在失败横幅提供重试；本版本同时包含 0.17.0 的 pnpm 知识库与面板交互改动，发布物为 `v0.18.0`。

### Added

- 知识条目 `kb/builtin/engineering/web-accessibility.md`（`authority: official`，4 个标准来源：WAI-ARIA APG Tabs、APG Keyboard Interface、WCAG 2.2、MDN Live Regions）：标签页 `tablist/tab/tabpanel` 语义、`aria-controls`/`aria-labelledby`、roving tabindex、方向键与 `Home`/`End` 焦点跟随、详情返回焦点与滚动恢复、`role="status"` + `aria-live="polite"` 常驻播报、对比度/非颜色状态/`prefers-reduced-motion`、无 DOM 环境防护；正文区分官方规范与团队实践。
- 知识条目 `kb/builtin/security/outbound-fetch-hardening.md`（`authority: mixed`，引用 `WF-001`，4 个标准来源：OWASP SSRF Prevention、Node fetch、MDN AbortController / Response.body）：URL 固定白名单与 `redirect: 'manual'` 拒绝重定向、AbortController 超时与 dispose 中止、`Content-Length` + 流式累计超限 `reader.cancel()`、错误分类 fail-soft、TTL/ETag/并发合并/失败退避、匿名最小权限与关闭开关；正文区分标准依据与团队实践。
- `kb/meta/topics.md` 新增 §16 Web 可访问性、§17 出站请求加固；`kb/README.md` 同步条目目录；`engineering/dsh-client-panel` 升 1.2.0 并交叉引用两篇新条目。
- 客户端词条：`github.badge.stale`/`github.badge.archived`/`github.badge.partial`/`github.partial`/`github.refreshFailed` 中英双语。
- 测试：`web-github.test.mjs` 新增流式超限 `cancel()` 与分类、失败退避（退避期内零外呼、到期恢复）、`redirect: 'manual'` 与 301 拒绝断言；`client-ui-render.test.mjs` 新增结果区 `aria-live="polite"`、GitHub 部分缺失与归档本地化渲染断言；`client-ui-harness.mjs` 支持按 URL 覆写 mock 数据。

### Changed

- `lib/web/github.js`：响应体由 `res.text()` 改为流式 `readBoundedText`（有 `body.getReader` 时累计字节，超限立即取消流；无流 mock 回退 `text()`）；请求使用 `redirect: 'manual'` 并在 3xx 时返回 `github_unexpected_redirect`；新增 `GITHUB_FAILURE_BACKOFF_MS`（30s）与 `failureBackoffMs` 选项，失败快照在退避期内直接返回（`cached:true`、`failureBackoff:true`），显式刷新绕过退避但保留最小刷新节流；`dispose` 清理失败快照。文件 351 行（≤400 硬上限，预警线以上但按现有单模块职责保留，后续如继续增长应拆分读取/缓存）。
- `client/src/github-tab.cjs`：存在旧数据时刷新失败展示 `gitkb-banner--warn` 状态横幅与重试按钮（不再静默）；`archived`/`stale`/`partial` 徽标与横幅全部本地化。
- `client/src/knowledge-tab.cjs`：结果计数栏增加 `role="status"` 与 `aria-live="polite"`。
- 版本统一 0.18.0；重建 KB 索引/搜索索引/覆盖报告/规则图（36 条，official 22 / practice 4 / mixed 10，规则 44 保持）与客户端 bundle `lib/client.js`（103,924 bytes，10 模块，CSS 22,712 bytes）。
- 文档与基线：需求分析、追溯矩阵、附录、总体设计、详细设计（新增 §26）、内部架构（修正正文文档版本 0.15.0→0.18.0 漂移）、测试与验收、发布流程、PROVENANCE、README(.en).md 同步为 36 条知识、345 条测试（343 通过 / 2 跳过）、152 手写文件 + 1 豁免、EOL 253 文件、88 项离线冒烟、16 项 SHA256SUMS。

### Fixed

- **无长度超大响应先读完再量体积**：原 `lib/web/github.js` 在 `res.text()` 后才比较字节数，chunked 超大响应先占满内存；现在流式累计并在超过上限时立即 `reader.cancel()`。
- **自动跟随重定向**：原请求 `redirect: 'follow'`，重定向目标已在检查 `res.url` 前被访问；现在 `redirect: 'manual'` 并在 3xx 时直接拒绝（`github_unexpected_redirect`）。
- **离线/限流时重复外呼**：原失败快照不进入短时缓存，面板每次请求 TTL 过期后都会重新等待 6 秒超时；现在失败后 30 秒退避，显式刷新可绕过。
- **GitHub 刷新失败静默**：已有数据时请求失败只写入 error 状态但界面不展示；现在显示刷新失败横幅与重试按钮。
- **部分/归档/缓存状态硬编码英文**：`partial:`、`archived`、`stale` 迁入中英 i18n。
- **文档版本漂移**：`docs/04-开发/内部架构.md` 正文引用仍写 0.15.0，现与 frontmatter 统一为 0.18.0。

### Security

- GitHub 出站请求不再自动跟随重定向，流式响应超过 256 KiB 立即取消读取并释放锁，降低 SSRF 跳转与内存耗尽风险；仍保持匿名只读、无凭证、HTTPS 白名单、`ui.github=false` 零出站。
- 客户端外链仍仅 HTTPS + GitHub 域名白名单，Markdown 仅 React 节点；本轮不新增权限、不新增本地写盘、不改变只读路由守卫。

### 受影响规则（0.18.0）

> 差异范围 `v0.16.0..HEAD`（含 0.17.0 未发布提交）；新增 0 / 修改 0 / 删除 0；未改动 `rules/registry.yaml` 与 `lib/check/*` 检查器实现，规则总数保持 44、规则图 0 问题。新增知识条目 `engineering/web-accessibility` 与 `security/outbound-fetch-hardening`（引用 `WF-001`）；受影响面为知识库导航、GitHub 只读客户端安全/性能与客户端面板可访问性/错误态体验。

### 迁移提示

- 无规则编号变化、无配置键变化与权限变化；`ui.*`、`observability.*` 行为与 0.16.0/0.17.0 兼容。
- GitHub 客户端失败后进入 30 秒退避：普通 `/api/git-dev-kb/github` 请求在退避期内返回上次快照（`cached:true`、`failureBackoff:true`），面板「刷新」按钮仍会触发受 15 秒节流保护的强制刷新。
- 使用自定义 `fetchImpl` 的调用方需注意请求选项新增 `redirect: 'manual'`，并应实现 301/302/307/308 或 `res.url` 的异常处理。

## 0.17.0 (2026-12-29)

知识库与面板体验完善：新增 pnpm 可复现安装（`official`）与 pnpm 供应链安全（`mixed`）两条知识条目（知识条目 32→34，规则保持 44 条不变），`security/dependency-updates` 升 1.1.0 并补齐 pnpm 冻结安装与 Dependabot 说明；修复 `/kb/search` 空查询忽略 `authority` 过滤、搜索命中缺 `layer`、Host 端口校验过宽与 GitHub 预发布误标 `latest`；客户端补反馈分组跨标签直达条目详情、标签键盘焦点管理（`Home`/`End`）、详情加载态返回与列表滚动恢复，并本地化观测脚注与状态徽标。

### Added

- 知识条目 `kb/builtin/security/pnpm-reproducible-install.md`（`authority: official`，引用 `WF-007`，8 个 pnpm 官方来源）：`pnpm-lock.yaml` 与 `--frozen-lockfile` / `pnpm ci`、`packageManager`/`devEngines.packageManager`、内容寻址 store 与 symlinked `node_modules`/`nodeLinker: hoisted`、workspace + `catalog:`/`catalogs`、配置放 `pnpm-workspace.yaml`（`package.json.pnpm` 被忽略并告警）、认证仅放 `.npmrc`/`auth.ini`/env、`pnpm_config_*` 与 `npm_config_*` 差异、禁止混用包管理器、CI 缓存绑定锁文件。
- 知识条目 `kb/builtin/security/pnpm-supply-chain.md`（`authority: mixed`，引用 `WF-001`/`WF-004`/`SEC-002`，6 个 pnpm 官方来源）：默认阻止依赖构建脚本、`allowBuilds`/`strictDepBuilds` 与 pnpm 10.x `onlyBuiltDependencies`/`ignoredBuiltDependencies` 版本差异提醒、`minimumReleaseAge` 默认 1440 分钟与排除项、`blockExoticSubdeps`、`trustPolicy: no-downgrade` + `trustPolicyExclude`/`trustPolicyIgnoreAfter`、双文档 `pnpm-lock.yaml` 对扫描器/SBOM 工具的提示、`namedRegistries`、`pnpm audit` 与最小权限 CI；正文分段区分官方规范与团队实践。
- 客户端交互：反馈分组 `entryId` 改为可点击 `button.gitkb-entry-link`，经 Panel `entryRequest` 跨标签直达知识库 `EntryDetail`；标签栏键盘导航补 `Home`/`End` 与焦点跟随；`EntryDetail` 加载态也渲染返回按钮并 `autoFocus`；打开/跨标签直达详情滚动到顶部，返回列表恢复先前滚动位置；新增 `chevronRight` 图标与 `.gitkb-entry-link` 样式。
- 客户端词条：`badge.cached` / `badge.degraded` / `status.on` / `status.off`、`feedback.group.openEntry` 与观测脚注 `feedback.obs.{emptyStat,gateStat,degradedStat,updatedStat}` 中英双语。
- 测试：新增 `tests/unit/client-ui-interaction.test.mjs`（3 条）与共享夹具 `tests/unit/helpers/client-ui-harness.mjs`；`web-api.test.mjs` 补 Host 端口 `0/65536/00080/99999` 拒绝与 `65535` 同源放行、空查询 `authority` 过滤/非法值 400、搜索命中 `layer`、新 pnpm 条目可见性、预发布不覆盖 `latestRelease` 断言；`client-ui-render.test.mjs` 断言观测脚注本地化与预发布不误标 `latest`。

### Changed

- `kb/builtin/security/dependency-updates.md` 升 1.1.0：标题/标签/来源/P0 规则关联补 pnpm，新增 pnpm 项目冻结安装与交叉引用段落、Dependabot 对 pnpm 锁文件的验证提醒；`kb/meta/topics.md` §11/§12 与 `kb/README.md` 同步 pnpm 导航。
- 版本统一 0.17.0；重建 KB 索引/搜索索引/覆盖报告/规则图（34 条，official 21 / practice 4 / mixed 9）与客户端 bundle `lib/client.js`（102,983 bytes，10 模块，CSS 22,712 bytes）。
- 文档与基线：需求分析、追溯矩阵、附录、总体设计、详细设计（新增 §25）、内部架构、测试与验收、发布流程、PROVENANCE、README(.en).md 同步为 34 条知识、342 条测试（340 通过 / 2 跳过）、152 手写文件 + 1 豁免、EOL 251 文件、88 项离线冒烟、16 项 SHA256SUMS。

### Fixed

- **空查询忽略 `authority`**：`lib/web/kb.js` 的 `searchKb` 原空查询分支未校验/过滤 `authority`，面板筛选按钮在空搜索时失效且非法值不返回 400；现在校验移至分支前，空查询列表同样按 `authority` 过滤。
- **搜索命中缺 `layer`**：关键词检索命中只补 `type/tags/last_reviewed`，缺少列表与详情都有的 `layer` 字段；现统一补 `layer`（缺省 `builtin`）。
- **Host 端口校验过宽**：`lib/web/guard.js` 的 `parseHostHeader` 原仅匹配 `^\d{1,5}$`，允许 `:0`、`:65536`、`:99999` 与前导零；现收紧为 1–65535 且拒绝前导零。
- **预发布误标 `latest`**：`lib/web/github.js` 的 `latestRelease` 原直接取 `releases[0]`，预发布可能被标成最新正式版；现取首个非 `prerelease`，客户端仅对 `!prerelease && tag === latestRelease.tag` 显示 `latest`。
- **详情加载态无法返回 / 滚动丢失**：`client/src/knowledge-tab.cjs` 的 loading 态原本只有骨架屏、无返回按钮，且列表滚动未记忆；现返回按钮在 loading/error/content 前统一渲染并自动聚焦，打开详情滚到顶部、返回恢复滚动位置。
- **标签键盘焦点未跟随**：`client/src/panel.cjs` 原 `ArrowLeft/Right` 只切换状态不移动焦点且无 `Home`/`End`；现切换后聚焦目标标签按钮，无 DOM 环境安全降级。
- **观测脚注与徽标硬编码英文**：`client/src/feedback-tab.cjs` 的 `empty/hits/pass/ask/fail-open/fail-closed/degraded/updated` 与 `on/off/cached/degraded` 迁入 i18n 词条。

### Security

- `lib/web/kb.js` 的 `safeUrls` 仅保留 `https:` 来源链接，与 `lint-kb` 来源校验及客户端 GitHub-only HTTPS 外链白名单一致。
- Host 端口边界收紧阻塞畸形 `Host` 头绕过探测，保持回环 + 同源 + 令牌桶 + 安全头契约不变；本轮不新增权限、不新增出站或写盘行为。

### 受影响规则（0.17.0）

> 差异范围 `v0.16.0..HEAD`；新增 0 / 修改 0 / 删除 0；未改动 `rules/registry.yaml` 与 `lib/check/*` 检查器实现，规则总数保持 44、规则图 0 问题。新增知识条目 `security/pnpm-reproducible-install`（引用 `WF-007`）与 `security/pnpm-supply-chain`（引用 `WF-001`/`WF-004`/`SEC-002`）；受影响面为依赖/供应链知识与规范导航、客户端面板只读接口与交互体验。

### 迁移提示

- 无规则编号变化、无配置键变化与权限变化；`ui.*`、`observability.*` 行为与 0.16.0 兼容。
- 使用 pnpm 的仓库可参考两条新条目：CI 用 `pnpm install --frozen-lockfile`（或 `pnpm ci`），设置写入 `pnpm-workspace.yaml` 而非 `package.json.pnpm`；pnpm 10.x 与 12/13 的构建脚本白名单设置名不同，升级主版本前需同步核对。
- 反馈分组“相关条目”现可点击跳转知识库详情；若宿主环境不提供 DOM，键盘焦点逻辑自动降级为仅切换选中态。

## 0.16.0 (2026-12-26)

客户端面板闭环（FR-DSH-12）：新增 DSH 左侧边栏入口（`sidebar.panellist`）与主面板三标签（项目知识库 / 反馈与观测 / GitHub 只读信息），Host 经 `webServer` 注册 `/api/git-dev-kb` 只读 GET 路由并叠加回环/同源/令牌桶/安全头守卫；新增 `ui.enabled` / `ui.github` / `ui.repo` 配置与 `network-local` / `network-outbound` 最小权限；新增 official 知识条目 `engineering/dsh-client-panel`（知识条目 31→32，规则保持 44 条不变）；`webServer` 纳入能力探测（10→11 项）。规则与检查器未变，修复令牌桶不扣减与 dispose 后请求不响应两处路由缺陷。

### Added

- 客户端面板源码 `client/src/{messages,i18n,format,api,primitives,knowledge-tab,feedback-tab,github-tab,panel,index}.cjs` 与 `client/styles/panel.css`（全 `.gitkb-*` 命名空间，基于宿主 `--dsw-*` 变量带 fallback，深浅色/响应式/`prefers-reduced-motion`）；零依赖构建器 `scripts/build-client.mjs` 打包为 `lib/client.js`（约 98 KB，10 模块 + 22 KB CSS），`--check` 防漂移并纳入 `verify`，`prepack` 自动重建。
- 客户端接入：`ctx.slots.inject('sidebar.panellist')` + `main` 双插槽注册、`ctx.locale` 中英注册/订阅与不可用回退、`window.__ModuleLoader__.load` + `meta.stylesheets` 宿主托管样式（无 `document.head` 注入、无 `dangerouslySetInnerHTML`）、`safeExternalUrl` 仅 HTTPS 白名单外链、Markdown 仅生成 React 节点、逆序幂等清理 disposer、无宿主服务静默 noop。
- Host 只读接口 `lib/web/{mount,routes,guard,kb,github,overview}.js`：`GET /api/git-dev-kb/overview`（聚合版本/知识库/反馈/可观测性/GitHub 开关，不联网）、`/kb/search`（列表、检索、authority 校验、topK≤40、query 上限）、`/kb/entry`（id 正则、原文最多 400 行 / 256 KiB 截断）、`/github`（`ui.github=false` 返回 `enabled:false` 且零出站，`?refresh=1` 受 15s 节流）；统一 `{ ok, data | error:{ code, message } }` 信封与 `x-request-id`。
- GitHub 只读客户端：仅匿名 GET `api.github.com/repos/{repo}`、`/releases?per_page=3`、`/commits?per_page=5`，不携带任何凭证；10 分钟 TTL、15 秒强刷节流、6 秒超时、256 KiB 响应封顶、ETag/304、并发合并、8 类错误分类、stale 回退、`dispose` 中止在途请求；`resolveGithubRepo` 白名单解析并默认回退 `package.json.repository`。
- 本地反馈只读聚合 `lib/feedback/{zstd,aggregate,reader}.js`：多帧 zstd 解压、有界扫描（跳过备份/符号链接/超大文件，mtime 预算）、按 kind×entry 分组、TTL 30s + 刷新节流 2s + fail-soft + dispose；`scripts/repair-session-log.mjs` 与 `scripts/feedback-report.mjs` 改为复用共享模块。
- 配置新增 `ui: { enabled, github, repo }`（volatile，可经设置页热更新）；`lib/kb/store.js` `readEntry({ raw: true })` 返回无行号原文（默认行为不变，供只读详情接口使用）。
- 权限与清单：`dsh-plugin.json` 新增 `facets.client`、`network-local`、`network-outbound`、`x-components.slots=["main","sidebar.panellist"]`、`x-routes` 四条只读 GET；`package.json` 新增 `dsh.client`、`exports["./client"]`、`files` 增加 `client`、`build:client`/`verify:client` 脚本。
- 知识库：新增 `kb/builtin/engineering/dsh-client-panel.md`（`authority: official`，来源为 DSH 官方 `client-modules` / `slots` / `web-server` / `remote-and-api` 四个中文文档 URL，均经 HTTP 200 核对）；`engineering/code-boundaries` 升级 1.1.0（扫描范围扩至 `client/` 的 `.cjs/.css`，豁免仅限带生成器首行标记的 `lib/client.js`）。

### Changed

- 宿主能力探测新增 `webServer`（10→11 项），`/gitkb-status` 的 `caps=` 口径同步；`lib/index.js` 末尾挂载 `mountWebApi`。`webServer` 为可选服务：不在顶层 `inject` 硬依赖，而经 `ctx.inject(['webServer'], …)` 可选子 fiber 等待服务激活/重建并自动注销，缺失或 `register` 抛错仅日志降级，不影响核心八工具/门禁/命令/技能。
- `scripts/validate-manifest.mjs` 重写：保留版本/工具集一致性，新增客户端 facets/产物/`exports["./client"]`/`dsh.client.inject`/bundle 关键标记/插槽/四条路由校验；权限改为四项白名单并校验各 scope reason 关键字，禁止 credential 与通用写权限。
- `scripts/check-boundaries.mjs` 扫描 `lib/`、`scripts/`、`tests/`、`client/` 下 `.js/.mjs/.cjs/.css`，仅精确豁免首行带 `generated by scripts/build-client.mjs` 标记的 `lib/client.js`；`scripts/check-install.mjs`/`selfcheck.mjs`/`check-release.mjs` 增加客户端契约与 `lib/client.js` SHA256 核验（15→16 项）；`scripts/verify-eol.mjs` 跳过 `.dsh`/`.cycles`/`data` 本地工具目录。
- 文档与元数据：版本统一 0.16.0；需求新增 `FR-DSH-12`（FR 100→101，已实现 98→99），需求分析移除客户端 UI / GitHub 列为非目标的旧口径，同步需求追溯矩阵、附录、总体设计、详细设计（新增 §24）、内部架构、测试与验收、发布流程、PROVENANCE、README(.en).md、覆盖/索引产物。
- 基线计数：测试 296→339（337 通过 / 2 跳过）、离线冒烟 84→88、EOL 218→247、知识条目 31→32、规则/实现 44 不变；工具 schema 1158/1200 token、提示段 192/400 token、技能 description 45/250 token 不变。

### Fixed

- **真实宿主下路由漏挂（真机 404）**：`webServer` 服务晚于插件 `apply` 激活，原一次性 `ctx.get('webServer')` 返回 `undefined` 导致 `mountWebApi` 直接跳过；现用 `ctx.inject(['webServer'], …)` 可选子 fiber 等待并跟随服务生命周期，`tests/unit/web-mount.test.mjs` 回归覆盖。真机 DSH Web 验证 `/api/git-dev-kb/*` 四个路由返回 200 与安全头。
- **面板版本号误用宿主版本**：`overview.version` 原透传 `assertHostFloor` 的宿主版本（真机显示 `0.0.0`）；现 `lib/web/mount.js` 自读插件 `package.json.version`，真机显示 `0.16.0`。
- **条目详情重复渲染 YAML frontmatter**：`GET /api/git-dev-kb/kb/entry` 的 `body` 原含 frontmatter，面板把元数据重复当正文显示；现由 `getEntryDetail` 剥离 frontmatter 只返回正文，元数据仍走结构化 `entry` 字段。
- **只读路由令牌桶永不限流**：`lib/web/guard.js` 原 `take()` 未在成功分支扣减令牌，导致 429 限流形同虚设；现已在成功放行时 `tokens -= 1`，`web-api.test.mjs` 41 次请求触发 429 + `Retry-After` 回归。
- **路由 dispose 后在途请求不响应**：`lib/web/routes.js` 原在 `await dispatch` 后发现已释放直接 `return` 导致响应挂起；现返回 503 `plugin_disposed` 并保持幂等清理。
- 客户端入口缺失 `format` 依赖导致面板渲染读取 `safeExternalUrl` 报错；`client-modules.test.mjs` 与 `client-ui-render.test.mjs` 真实 bundle 渲染回归覆盖。
- 本批新增文件末尾缺少换行统一补齐（`verify-eol` 247 文件全绿）；`scripts/smoke.mjs` 增加面板只读路由/bundle/清单 4 项断言（88 项）。

### Security

- 面板只读路由仅允许本机回环（IPv4/IPv6 含 `::ffff:`）+ Host 仅 localhost/127.*/::1 + `Sec-Fetch-Site` 限 `same-origin`/`none` + Origin 同源或 `dsh-app://app`；仅 GET（其余 405 + `Allow: GET`）；令牌桶限流（429 + `Retry-After`）；统一 `Cache-Control: no-store`、`X-Content-Type-Options: nosniff`、CSP、`X-Frame-Options: DENY`。
- 面板外链仅 `https:`（GitHub 域名白名单），`javascript:`/`data:`/相对链接降级为纯文本；Markdown 不使用 `dangerouslySetInnerHTML`；客户端不读不传任何凭证。
- GitHub 出站仅匿名公开 GET、无 `Authorization`/Cookie、仅 `api.github.com`、响应封顶 256 KiB、超时 6s、拒绝意外重定向，`ui.github=false` 零出站；`network-local`/`network-outbound` 权限理由由 `validate-manifest` 校验关键字。
- 本地反馈摘要只读聚合跳过符号链接/备份/超大文件并遵守 mtime 预算；只读路由不写盘、不修改仓库与宿主配置。

### 受影响规则（0.16.0）

> 差异范围 `v0.15.0..HEAD`；新增 0 / 修改 0 / 删除 0；未改动 `rules/registry.yaml` 与 `lib/check/*` 检查器实现，规则总数保持 44、规则图 0 问题。新增官方知识条目 `engineering/dsh-client-panel`（`authority: official`，引用 `WF-001` 最小权限）；受影响面为宿主能力探测（新增 `webServer`）、清单权限（新增 `network-local`/`network-outbound`）、客户端 bundle 构建与只读 API 安全契约。

### 迁移提示

- 无规则编号变化。`ui.*` 配置默认开启：`ui.enabled=false` 可关闭左侧面板入口与 `/api/git-dev-kb` 全部路由（返回 503 `ui_disabled`）；`ui.github=false` 可禁止任何 GitHub 出站请求（面板显示停用态）；`ui.repo` 可覆盖默认仓库。
- 新增 `lib/client.js` 客户端产物随包发布；若直接引用包内文件需保留 `exports["./client"]` 与 `client/` 目录；运行 `npm run build:client` 可重生成，`npm run verify:client` 检查不漂移。
- `webServer` 能力探测新增后，旧宿主不提供该服务时仅跳过面板路由并 info 记录，工具/门禁/命令行为不变；宿主提供 `webServer` 且版本较新时按官方 `register({ kind:'prefix' })` 约定挂载。
- `scripts/verify-eol.mjs` 本地默认跳过 `.dsh/`、`.cycles/`、`data/` 目录（仓库不入库的本地工具工作目录）；CI 检出不受影响。

## 0.15.0 (2026-12-26)

开发边界与安全加固：新增工程实践知识条目 `engineering/code-boundaries` 与单文件行数门禁 `npm run boundaries:check`（硬上限 400 行 / 预警 300 行，接入 `verify`）；按领域/职责边界拆分检索、工具、配置、可观测性与扫描五个超长模块（保留薄门面与全部既有公共导出）；新增输入资源上限 `GITKB_4003` 并在工具与命令统一记录非法参数/配置降级；拒绝配置、`.git`、`.github/workflows` 符号链接越界读取。规则与检查器保持 44 条不变，知识条目 30→31。

### Added

- 知识条目 `kb/builtin/engineering/code-boundaries.md`（id `engineering/code-boundaries`，`authority: practice`）：明确「无统一官方强制行数标准」，把社区常见 300–500 行区间落为团队预算——硬上限 400 行、预警线 300 行；要求按领域边界/职责边界拆分，保留薄门面与既有公共 API，禁止 `utils.js` 杂物间与机械对半切；含规则、正例、反例、判定方法四段正文。同步新增场景导航（`kb/meta/topics.md` 第 14 节）、`kb/README.md` 的 `engineering/` 目录、`scripts/kb-coverage.mjs` 的 L4 `engineering` 分类。
- 行数门禁 `scripts/check-boundaries.mjs`（`--json` / `--max-lines` / `--warn-lines` / `--root`；扫描 `lib/`、`scripts/`、`tests/` 下 `.js/.mjs`，跳过符号链接与非 JS 文件），接入 `package.json` 的 `boundaries:check` 与 `verify`；新增 `tests/unit/boundaries.test.mjs`（3 条）。
- 输入资源上限模块 `lib/input-limits.js`：`MAX_QUERY_CHARS=1000`、`MAX_CHECK_CONTENT_BYTES=512 KiB`、`MAX_FEEDBACK_NOTE_CHARS=500`；`gitkb_search` / `gitkb_check` / `gitkb_feedback` 与对应斜杠命令超限统一返回 `GITKB_4003` 并计入 `invalidArgs`（只记工具名与错误类别，不记原文）。
- 安全边界测试 `tests/unit/security-boundaries.test.mjs`（7 条，Windows 无文件符号链接权限时 1 条跳过）覆盖：仓库 `.dsh` 越界、配置文件符号链接、用户 Profile 越出 home、`.github/workflows` 目录符号链接、`.git` 符号链接、扫描链路不产生越界分支信号、用户 Profile 未知顶层键告警。
- 输入与命令观测测试 `tests/unit/input-limits.test.mjs`（7 条）：超长入参、非法 target/kind/variant/字段类型、命令缺参/未知子命令、损坏配置降级、命令关闭 info / 缺失 warn。

### Changed

- 检索按领域拆分：`lib/kb-search.js` 保持薄门面与全部旧公共导出；新增 `lib/kb/filters.js`（过滤枚举/校验/匹配）、`text.js`（分词/归一化/概念/语义扩展）、`scoring.js`（概念覆盖率门槛/BM25/评分/hit 整形/主题折叠，无 IO）、`store.js`（索引加载缓存、team 层合并与条目读取，唯一 IO；team 读取异常 fail-soft）。
- 工具按职责拆分：`lib/tools.js` 保持 `{ tools, FEEDBACK_KINDS, truncateByBytes }`；新增 `lib/tools/{shared,inject,search,read,check,repo-scan,audit,template,generate,feedback,index}.js`。工具入口补齐 `kind/variant` 枚举、反馈字段类型与长度、超长 query/content 校验；配置损坏时记录 `scope=config` 异常并在生成/扫描输出追加降级警告。
- 配置按职责拆分：`lib/repo-config.js` 保持全部旧导出；新增 `lib/repo-config/{schema,load,user,effective}.js`。`assertConfigFile` 拒绝符号链接、非普通文件、超 256 KiB 与真实路径越界（基于 `isInsideRoot`）；用户 Profile 未知顶层键给出 warnings；`USER_CONFIG_CANDIDATES` 复用 `CONFIG_CANDIDATES` 避免漂移。
- 可观测性按职责拆分：`lib/observability/index.js` 保持全部旧常量/函数导出；新增 `lib/observability/{config,stats,store}.js`（常量/留存/日期键、纯函数聚合且旧 stats 缺字段按 0 兼容、全部磁盘 IO 与原子写/裁剪/清理/链接防护）。`tests/unit/observability.test.mjs` 拆为 `observability.test.mjs`（8 条）与 `observability-integration.test.mjs`（6 条）。
- 扫描按领域拆分：`lib/scan/repo.js` 保持 `scanRepo`/`inferFlow`/`planSampling`/`describeSampling`/`applyFlowOverride`/`clearScanCache`/`defaultBranchOf` 等旧导出；新增 `lib/scan/flow.js`（纯推断与采样）、`git-meta.js`（`.git` 元数据，拒绝 `.git` 符号链接）、`workflows.js`（workflow 触发分支，目录/文件 512 KiB/符号链接/越界跳过）。
- 命令侧（`lib/commands/index.js`）：缺参/未知目标/未知子命令与非法超长输入统一记录 `scope=args`；损坏配置记录 `scope=config` 并把降级警告拼入输出；`commands.enabled=false` 改为 info 记录，仅 `ctx.commands` 不可用记 warn。
- 文档与元数据：版本统一 0.15.0；需求新增 `FR-ENG-19`（代码规模与模块边界，工程实践；FR 99→100）；同步需求追溯矩阵、附录、总体设计、详细设计、内部架构、测试与验收、发布流程、PROVENANCE、README(.en).md、覆盖/索引产物。

### Fixed

- `lib/generate-artifacts.js` 非 Git 仓库错误建议从遗留参数名 `repo_path` 修正为 `cwd`（运行时仍兼容旧 `repo_path`）。
- `lib/repo-config/schema.js` 注释拼写；检索索引重建后 31 条条目口径与覆盖/规则图报告一致。

### Security

- 配置读取：`.dsh/git-dev-kb.yml` 若为符号链接、或 `.dsh` 目录联接到仓库外、或用户 Profile 越出 home，一律拒绝并降级为空配置（输出 `GITKB_2001` 语义错误）。
- `.git` 为符号链接时不视为 Git 仓库，`readOriginUrl` 也不读取仓库外 `.git/config`。
- `.github/workflows` 目录/文件为符号链接、真实路径越界或单文件超过 512 KiB 时跳过，不进入 flow 推断。
- 输入资源上限防止超大入参在正则/YAML/分词阶段放大 CPU/内存；`gitkb_check` 非法/空参数分支与命令侧非法参数亦计入 `invalidArgs`。

### 受影响规则（0.15.0）

> 差异范围 `v0.14.0..HEAD`；新增 0 / 修改 0 / 删除 0；未改动 `rules/registry.yaml` 与 `lib/check/*` 检查器实现，规则总数保持 44、规则图 0 问题。新增知识条目 `engineering/code-boundaries`（`authority: practice`，不引用规则编号）；受影响面为工具输入契约、配置与链接读取边界、命令观测口径、模块拆分与开发边界门禁。

### 迁移提示

- 无规则编号变化；`GITKB_4003` 为新增输入资源上限错误码（query >1000 字符、check content >512 KiB、feedback note >500 字），调用方如自行构造超长输入需按 `fallback` 精简后重试。
- 模块拆分保持所有旧入口导出兼容（`lib/kb-search.js`、`lib/tools.js`、`lib/repo-config.js`、`lib/scan/repo.js`、`lib/observability/index.js`），外部调用方无需改动；若直接深层 import 旧内部文件，请改用门面或对应领域模块。
- 仓库/用户配置、`.git`、`.github/workflows` 的符号链接越界现在会被拒绝或跳过；请使用普通文件/目录或仓库内路径。
- `tests/unit/observability.test.mjs` 拆分为 `observability.test.mjs` + `observability-integration.test.mjs`，只跑旧文件名的脚本需同步。

## 0.14.0 (2026-12-17)

治理 DSH 中的无效/浪费工具调用：修复 `gitkb_generate` 输出携带 `undefined` 自有属性触发宿主 `INVALID_TOOL_OUTPUT` 的确定性缺陷；收窄技能触发面并改为按意图最小调用路径；检索增加概念相关性门槛、过滤枚举校验与零命中空结果；可观测性增补空命中/非法参数指标；补齐 schema/技能描述预算与真机安装副本工具契约冒烟。知识条目保持 30 条、规则与检查器保持 44 条不变。

### Added

- 工具输出无损 JSON 契约测试（`tests/contract/tools.test.mjs`）：等价模拟 DSH `snapshotJsonValue`，遍历 8 个工具的成功/错误/空结果分支（含 `gitkb_generate` 四类 workflow、commit/pr、非 git 目录、缺参等 26 个用例）断言无 `undefined` 自有属性、非有限数、`-0` 与非普通对象。
- 检索正负评测集与过滤契约测试：噪声查询（如「完全不存在的中文问题 火星基地 量子咖啡」「测试 覆盖率 门禁 构建」）零误命中；典型自然语言查询 Top1 命中预期条目；过滤非法键/值报错、下划线/大小写归一、`any`/空省略、`authority` 过滤。
- 可观测性增补 `emptySearches`（零命中检索次数，事件带 `empty:true`）与 `invalidArgs`（`scope=args` 非法入参次数，只记工具名与错误类别不记原文）；统计摘要与 `obs:report` 展示，旧 `stats.json` 缺字段按 0 兼容聚合。
- `scripts/host-smoke.mjs` 第 4 步：用独立 Node 进程导入临时 profile 安装副本的 `lib/tools.js`，验证 8 工具 14 个输出分支均为无损 JSON；`scripts/measure-schemas.mjs` 实测技能目录 `description` token（预算 250，当前 45）。

### Fixed

- **`gitkb_generate` 触发 `INVALID_TOOL_OUTPUT`（P0）**：旧输出固定包含值为 `undefined` 的 `variant/blocked/tooMixed/code` 自有属性，DSH 0.3.0-rc.3 `dsh-tools` 经 `snapshotJsonValue` 校验后每次调用都变成工具错误，模型因此重试或回退。现 `textResult` 统一经 `compactJson` 递归剔除普通对象/数组中的 `undefined` 自有属性，`gitkb_generate` 仅输出已定义的可选字段，全工具成功/错误/空结果分支无损 JSON 回归通过。
- **检索排序与误命中**：修复 `scoreEntry` 中标签命中权重误用标题命中计数的缺陷（标题/标签分别计分），新增意图覆盖率（`title+tags+id` 概念命中比例 ×8）使「PR 模板」优先命中 `pr/pr-template`；噪声查询不再因常见二元组打分返回无关条目，零命中不再返回任意兜底 3 条（改为空 `hits` + 查询建议）。
- **技能编排冗余**：旧技能描述过宽且正文要求「固定执行序（不可跳步）」，纯问答也会强制 `repo_scan`/`check`、生成物再次 `check`、每轮登记 `feedback`、后台审计轮询 `job_output`。现技能 description 收窄为「仓库流程需对照团队规范或提交前自检时加载；通用编程问答不用」；正文改为按意图最小路径；硬规则改为「自己编写或改动过的产物用 `gitkb_check`，`gitkb_generate` 未手工改动可沿用内置校验」；仓库上下文注入与后台审计文案明示无需每轮重扫/轮询。

### Changed

- `gitkb_search` schema/运行时：`filters` 增加 `authority` 枚举并收紧 `additionalProperties:false`；`stage/ci_platform/tool/authority` 全部暴露枚举；非法键/值返回 `GITKB_4002` + 可选值 `fallback` 并记录 `exception(scope=args)`；query 空/缺参同样记录；文本输出显示 `相关度 X.XX`，`confidence<0.5` 提示低相关。
- 错误提示与参数契约：`gitkb_read` 缺参/未找到带检索建议；`gitkb_check` 说明各 target 的 `content` 格式；`gitkb_template` 未知 kind 带可选列表；`gitkb_audit` / `gitkb_generate` schema 统一为 `cwd`（运行时继续兼容旧 `repo_path`）；`gitkb_feedback` 明确仅在用户要求或确认误判/过期时调用。
- 精简工具/字段描述并冻结完整 8 工具预算：工具合计 1158 token（预算 1200；旧基线只冻结 6 工具 693 token，本轮首次纳入 `gitkb_read`/`gitkb_generate`），提示段 165→192 token（预算 400），技能 description 实测 45 token（预算 250）；`docs/05-测试/schema-baseline.json` 重新冻结为 8 工具 + 技能描述 + 提示段完整基线。
- 测试与冒烟：测试 268→279（新增工具契约 5、检索 4、可观测性 2），离线冒烟 74→84（检索排序/零命中/过滤归一与非法提示/schema 过滤字段/audit cwd/generate 缺参与无 undefined/template 未知 kind/read 缺参），EOL 保持 186 个文本文件。
- 文档同步：`需求分析`（FR-RT-01/02/03/05、FR-SK-01/02、FR-DSH-04、§6.9 预算与 NFR-OBS 口径）、`需求追溯矩阵`、`总体设计`、`详细设计`、`内部架构`、`测试与验收`、`附录-工程与落地`、`附录-边界与合规`、`README(.en).md`、`PROVENANCE`、`发布流程`。

### 受影响规则（0.14.0）

> 未改动 `rules/registry.yaml` 与 `lib/check/*` 检查器实现，规则总数保持 44、规则图 0 问题；知识条目保持 30 条。受影响面为工具输出契约、检索行为、技能编排、可观测性统计字段与 schema 基线。

### 迁移提示

- `gitkb_search` 零命中现在返回 `hits: []` + `note` 查询建议（不再有 3 条任意兜底）；依赖旧兜底行为的调用方/断言需更新。
- `gitkb_search` 非法过滤键/值现在返回 `GITKB_4002` 结构化错误（旧实现忽略未知键或过滤为 0 后回退任意条目）；`ci_platform: "github_actions"` 等大小写/下划线写法会归一为 `github-actions`。
- `gitkb_audit` / `gitkb_generate` 的 schema 推荐参数由 `repo_path` 改为 `cwd`，运行时仍兼容 `repo_path`；新调用请使用 `cwd`。
- 工具输出不再包含值为 `undefined` 的自有属性（JSON 语义等价，仅影响直接检查对象键的宿主/脚本）；`gitkb_search` 文本命中标记新增相关度，低相关追加提示。
- 可观测性 `stats.json` 新增 `emptySearches`/`invalidArgs` 日桶字段，旧文件读取时自动按 0 补齐；`scripts/measure-schemas.mjs` 现在要求技能 `description` 存在且 ≤250 token。

## 0.13.0 (2026-12-16)

知识库可追溯性与 DSH 插件市场收录闭环：全部 30 条知识条目新增 `authority`（区分官方规范 `official` / 工程实践 `practice` / 两者结合 `mixed`）与 `sources` 官方依据链接；新增 `release/dsh-plugin-marketplace` 并提交 awesome-dsh-plugin 收录 PR（#23649）；同步修正 peerDependencies 的 node-semver 预发布匹配语义。规则编号与检查器实现不变（规则 44 不变）。

### Added

- `release/dsh-plugin-marketplace`（1.0.0，`authority: mixed`）：awesome-dsh-plugin 最新 `contributing.md` 的 fork + PR 收录规范、单文件 `data/plugins/<owner>__<repo>.yml` 字段白名单、`dsh.bundle`/仓库 1 天/`dsh-plugin` topic 前置、CI 与人工审核、npm 发布边界（24h 延迟、`allowBuilds`、`0.0.0-stage`/tarball 404、镜像 `/sync`、`repository` 指回）与 peer 预发布范围写法。
- 知识条目 schema 与展示：`authority` 必填枚举、`official/mixed` 必须带 `https://` `sources`（`scripts/lint-kb.mjs` 强校验）；`kb/INDEX.md` 增加「依据」列；`gitkb_search` 命中与文本格式、`gitkb_read` 头部均显示依据类型，检索内部支持 `authority` 过滤；`kb/README.md` 与 `kb/meta/topics.md` 增加官方规范 vs 工程实践说明与场景 13。
- 官方来源逐条溯源：为 30 条条目补齐 `sources`（Git SCM、GitHub Docs、npm Docs、Conventional Commits、SemVer、Keep a Changelog、SLSA、awesome-dsh-plugin），并在 `docs/01-需求/附录-工程与落地.md` 官方依据矩阵补齐 marketplace、SemVer/Keep a Changelog 与研究依据；覆盖矩阵补齐 4 条遗漏/新增条目（共 30 条）。

### Changed

- **宿主兼容边界**：`lib/semver-mini.js` 新增 `satisfiesStrict` 实现 node-semver 默认预发布匹配规则（仅同 `major.minor.patch` 元组且带预发布标签的 `||` 分支可用）；`scripts/check-install.mjs` 对 peerDependencies 改用严格口径并断言已验证宿主与未来稳定版。`package.json` peer 范围更新为 cordis `>=4.1.0 || >=4.2.0-0`、dsh / dsh-session `>=0.2.2-rc.1 || >=0.2.3-0 || >=0.3.0-0`（schemastery 保持 `>=3.20.0-alpha.1`），仍无 `<` 上界。
- 文档同步：`README.md` / `README.en.md`（30 条、依据口径、peer 预发布说明）、`docs/02-总体设计/总体设计.md`、`docs/03-详细设计/详细设计.md`（内容模型、检索字段、双语义）、`docs/04-开发/内部架构.md`、`docs/05-测试/测试与验收.md`、`docs/06-发布/发布流程.md`（市场收录流程与 PR #23649）、`docs/06-发布/PROVENANCE.md`（0.13.0 复核）、`docs/01-需求/需求追溯矩阵.md` 与 `附录-工程与落地.md` 全部同步（EOL 185→186，测试 264→268，规则/冒烟/工具数不变）。
- 测试新增：`semver-mini.test.mjs` 增加 node-semver 预发布严格语义与 peer 分支覆盖用例；`kb-search.test.mjs` 增加 `authority` 返回、过滤与团队覆盖保留用例。

### 受影响规则（0.13.0）

> 未改动 `rules/registry.yaml` 与 `lib/check/*` 检查器实现，规则总数保持 44、规则图 0 问题；新增条目 `release/dsh-plugin-marketplace` 引用既有 WF-001、WF-002、WF-008。受影响知识条目：全部 30 条新增 `authority/sources` 元数据，新增 `release/dsh-plugin-marketplace`。

### 迁移提示

- 无运行时配置或数据迁移；`gitkb_search` / `gitkb_read` 文本输出新增依据标注（官方规范 / 工程实践 / 官方+实践），JSON 命中新增 `authority` 字段。
- 若已有客户端快照依赖 `gitkb_search` 输出格式，请按新标注更新断言；`gitkb_search` 额外支持内部 `filters.authority` 过滤。
- 预发布宿主安装兼容性提升：peer 范围显式补充 `||` 预览分支且保留所有未来稳定版；未来新的预发布元组需随宿主发布列车追加分支（node-semver 语义边界，不能靠上界解决）。

## 0.12.0 (2026-12-16)

检索 GitHub / Git / npm 官方文档补齐知识库缺口：新增 **3 条**内置条目（知识条目 26→29，L1 5→6、L2 4→5、L4 10→11），并更新 5 条既有条目；不改规则与检查器（规则 44 不变）。

### Added

- `branch/rulesets`（1.0.0）：GitHub Rulesets 分支/标签/推送规则叠加（全部生效、冲突取最严格版本）、状态检查预期来源 App、最小 bypass、push ruleset 路径/扩展名/大小与 fork 网络、`v*` 标签冻结。
- `commits/hooks`（1.0.0）：Git 客户端/服务端钩子、`core.hooksPath` 版本化目录、pre-commit / commit-msg / pre-push 分工、`--no-verify` 绕过与 CI/分支保护兜底。
- `security/dependency-updates`（1.0.0）：lockfile 与 `npm ci` 可复现安装、`--ignore-scripts` / `allowScripts`、`npm audit --audit-level=high`、`.github/dependabot.yml`（schedule、groups、open-pull-requests-limit、安全更新）。

### Changed

- 更新 `ci/actions-permissions`（1.2.0：日志 `::add-mask::`/结构化 secret/派生值、`pull_request_target` 与 `workflow_run` 不可信代码风险、action SHA 来源、checkout `persist-credentials: false`）；`release/tag-driven-pipeline`（1.1.0：受保护 GitHub Environment 审批与标签 ruleset 冻结）；`security/secret-scanning`（1.1.0：脱敏边界、日志删除与轮换、secret scanning 告警合并规则）；`security/supply-chain`（1.2.0：依赖安装入口与安装脚本）；`branch/protected-baseline`（1.1.0：ruleset 叠加与状态检查来源）。
- 更新 `kb/meta/topics.md`（新增场景 12 依赖更新）、`kb/README.md` 目录树、`docs/01-需求/附录-工程与落地.md` 官方依据/覆盖矩阵（GitHub Secure use、Rulesets、Git Hooks、Dependabot、npm ci/config、Environments）、`docs/06-发布/PROVENANCE.md` 复核记录，以及 README/设计/测试文档计数（26→29、EOL 182→185）。

### 受影响规则（0.12.0）

> 未改动 `rules/registry.yaml` 与 `lib/check/*` 检查器实现，规则总数保持 44、规则图 0 问题；新增条目引用既有 BR-004、CC-001/002/006、SEC-001/002、WF-002/007。受影响知识条目：`branch/rulesets`、`branch/protected-baseline`、`commits/hooks`、`ci/actions-permissions`、`security/dependency-updates`、`security/secret-scanning`、`security/supply-chain`、`release/tag-driven-pipeline`。

### 迁移提示

- 知识库内容更新，不改变运行时行为与判定规则；升级后 `gitkb_search` 可按「rulesets」「git hooks」「dependabot」「npm ci」「allowScripts」等关键词检索到新内容。无需迁移配置或数据。

## 0.11.0 (2026-12-16)

本轮把 0.10.0/0.10.1 发布闭环经验沉淀入知识库：新增 **npm Trusted Publishing** 与 **标签驱动发布流水线** 2 条内置条目（知识条目 24→26，L4 8→10），并修订发布/版本/CI 权限/供应链 4 条既有条目；不改检查器与规则编号（规则 44 不变）。

### Added

- `release/npm-trusted-publishing`（1.0.0）：npm Trusted Publishing OIDC 配置（GitHub Actions、workflow 文件名、`id-token: write`、Node ≥22.14 + npm CLI ≥11.5.1、`package-manager-cache: false`）、新连接 2 天内首次成功发布验证、Staged Publishing `0.0.0-stage` 占位与 2FA 审批、provenance/SLSA v1 复核、`.npmrc` 官方 registry 与 `${ENV}` 令牌占位、验证后禁用 bypass 2FA 令牌建议。
- `release/tag-driven-pipeline`（1.0.0）：标签驱动发布流水线职责分离（ci/release/publish 各自最小权限）、`tag == v<package.json version>` 门禁、`workflow_dispatch` + `dry_run`、tag 不可变、已有版本幂等跳过与 Release 只追加资产、预发布 `next` dist-tag、`concurrency` 不可取消发布、`--verify-tag` 与 registry 可见性轮询。
- `kb/meta/topics.md` 场景 6/7/8 与 `kb/README.md` 目录树同步接入新条目。

### Changed

- 修订 `release/tags-releases`（1.1.0：附注/签名标签、`--verify-tag`、只追加资产）；`release/semver-changelog`（1.1.0：预发布 `next`/`latest` 通道、CHANGELOG↔版本↔tag 对齐）；`ci/actions-permissions`（1.1.0：job 级最小权限分层、发布不可取消、发布缓存禁用）；`security/supply-chain`（1.1.0：npm OIDC provenance 与复核命令）。
- `docs/01-需求/附录-工程与落地.md`、`需求追溯矩阵.md`、`总体设计.md`、`详细设计.md`、`测试与验收.md`、`README(.en).md`、`docs/06-发布/PROVENANCE.md` 同步知识条目计数（24→26）、EOL 文件计数（180→182）、官方依据与复核记录。

### 受影响规则（0.11.0）

> 未改动 `rules/registry.yaml` 与 `lib/check/*` 检查器实现，规则总数保持 44、规则图 0 问题；新增条目引用既有 WF-001/WF-002/WF-003/WF-004/WF-005/WF-008、CC-006、SEC-002，受影响知识条目：`release/tags-releases`、`release/semver-changelog`、`release/npm-trusted-publishing`、`release/tag-driven-pipeline`、`ci/actions-permissions`、`security/supply-chain`。

### 迁移提示

- 知识库内容升级不改变运行时行为与判定规则；升级后 `gitkb_search` 可按「npm 可信发布」「标签发布流水线」「provenance」等关键词检索到新条目。无需迁移配置或数据。

## 0.10.1 (2026-12-16)

发布工程闭环补丁：不改运行时行为、规则或知识条目，仅补齐 npm / GitHub Release 运维闭环与发布文档，并通过首个 npm Trusted Publishing（OIDC）自动发布验证连接。

### Changed

- **发布配置落地**：npm 包 `dsh-plugin-git-dev-kb` 已公开 `0.10.0`（`latest`）；npmjs Trusted Publisher 已绑定 `xuanyuanchumo/dsh-plugin-git-dev-kb` 的 `publish.yml`（允许 `npm publish`）；GitHub 仓库变量 `NPM_PUBLISH_ENABLED=true` 已设置，后续推送 `v*` 标签将自动触发 `release.yml` 与 `publish.yml`。
- **发布工作流加固**：`release.yml` / `publish.yml` 的 `actions/setup-node` 显式设置 `package-manager-cache: false`，禁止发布构建使用包管理器缓存（对齐 npm Trusted Publishing 官方安全建议）。
- **文档同步**：`README.md` 与 `docs/06-发布/发布流程.md` 更新 `v0.10.0` 实际发布记录、`0.10.0` Staged Publishing 审批事实、Trusted Publisher 2 天验证时限与后续 `v*` 标签自动发布流程；`docs/01-需求/附录-工程与落地.md`、`docs/04-开发/内部架构.md` 的版本引用同步至 `0.10.1`。

### 受影响规则（0.10.1）

> 本轮未改动任何规则、检查器实现或知识条目；规则总数保持 44、知识条目 24 条不变。

### 迁移提示

- 无运行时行为变更。后续发布按 `docs/06-发布/发布流程.md` 推送 `v*` 标签即可自动创建 GitHub Release 与 npm 发布（OIDC provenance）；本地 `NPM_TK` 仅作兜底，不再作为自动发布前提。

## 0.10.0 (2026-12-16)

本轮单独落地 **0.10.0 本地可观测性（NFR-OBS-01/02/03）**：在“仓库与宿主配置只读、零网络、零外发”的前提下，新增仅写用户目录自有目录的本地日志与统计，支持脱敏、30 天留存、手动清理与可配置关闭（关闭后零本地持久化）。无新增运行时依赖，无规则/知识条目改动。

### Added

- **本地日志（NFR-OBS-01）**：新增 `lib/observability/`（`index.js` / `privacy.js` / `format.js`）。`events-YYYY-MM-DD.jsonl` 按 UTC 日切分，记录 `search`（脱敏关键词、topK、命中条目 ID、stale/废弃计数）、`check`（target/ok/规则 ID/最高严重度，不记原文）、`gate`（pass/ask/fail-open/fail-closed）与 `exception`（作用域/错误码/脱敏短原因）；单日文件 512 KiB 封顶，超限停写不轮转。
- **本地统计（NFR-OBS-02）**：`stats.json` 按日分桶原子写入（上限 256 KiB，超限丢最旧桶），聚合检索次数、命中/stale 命中占比、校验通过率、高频违规规则、降级/异常次数与门禁决策计数；仅本地存储、默认不上报。
- **可配置关闭（NFR-OBS-03）**：插件配置新增 `observability.enabled`（默认 true，volatile）与 `observability.retentionDays`（默认 30，夹取 1–365，volatile）。关闭后不创建目录、不写任何事件/统计，并清理已有可观测目录（零本地持久化）；经 `live()` 每次取值，设置页保存即生效。
- **留存与清理**：默认保留 30 天，写入/挂载时按 UTC 日键裁剪过期日志文件与统计桶；新增 `/gitkb-observability [status|stats|clean]` 命令与 `scripts/observability-report.mjs`（`npm run obs:report` / `npm run obs:clear`），手动清理幂等。
- **脱敏层**：`lib/observability/privacy.js` 统一脱敏 URL、内网域名（`.local/.internal/.corp/.lan/.intranet/.localdomain`）、IPv4/IPv6、凭证/Bearer/JWT/常见令牌、邮箱、绝对路径与 ≥32 位长令牌，并截断关键词（≤120）与异常原因（≤160）。
- **清单权限**：`dsh-plugin.json` 新增受限 `plugin-data-write` 权限（reason 写明仅 `~/.dsh/git-dev-kb/observability/`）；`validate-manifest` 放宽该受限写 scope，同时继续禁止通用 `filesystem-write` / `network` / `credential`，并校验 reason 含受限目录。`selfcheck` 补新模块与脚本存在性。
- **测试与冒烟**：新增 `tests/unit/observability.test.mjs` 12 条（脱敏、聚合、关闭零持久化与 volatile 翻转、留存裁剪、清理/只读、损坏/超限/阻塞容错、符号链接拒绝、工具/命令/CLI 接入、清单权限）；`scripts/smoke.mjs` 新增 11 项可观测性冒烟（63 → 74 项）；测试/冒烟改用系统临时目录作为 `GITKB_HOME`，不污染仓库与真实用户目录。
- **发布工程配置**：新增 `.npmrc`（官方 `https://registry.npmjs.org/`，令牌只允许 `${NPM_TK}` 环境变量注入、禁止明文）、`package.json.publishConfig.registry` 与 `prepublishOnly` 发布闭包守卫；新增 `.github/workflows/release.yml`（`v*` 标签 / `workflow_dispatch` 生成 GitHub Release，附 tarball 与 `SHA256SUMS`，只追加补缺）与 `.github/workflows/publish.yml`（npm Trusted Publishing OIDC / `NPM_TK` 兜底、provenance、已发布版本幂等跳过、预发布发 `next`）；`scripts/check-release.mjs` 新增 `--tag` / `--notes` 及 CHANGELOG 版本段、`.npmrc` 明文令牌、发布工作流要素（SHA 固定/最小权限/标签触发）校验。

### Changed

- **权限口径精确化**：需求分析、边界合规附录、总体设计、内部架构、详细设计、README 中“永不写盘”更新为“仓库与宿主配置永不写、不联网/不读凭证；唯一写权限为受限 `plugin-data-write`，仅写用户目录自有可观测目录，可关闭且关闭即清理”。
- **配置与状态可见**：`/gitkb-status` 追加 `observability=on|off retentionDays=N`；`lib/index.js` 挂载时创建并注入可观测实例，门禁 `onDecision`、宿主能力缺失、Schema 降级、后台任务降级、配置失效均接入对应事件/降级计数。
- **文档同步**：详细设计新增 §22（边界与权限、数据模型、脱敏规则、留存/关闭/清理语义、接入点与性能/健壮性、测试）；需求追溯矩阵 §14 将 NFR-OBS-01/02/03 标为已实现并更新 §13 排期；测试文档、发布流程（新增 CI/CD 发布编排与一次性配置清单）、附录工程计数同步（264 测试 / 74 冒烟 / 180 EOL / 10 命令）。

### Fixed

- **CI/CD 发布闭环**：`ci.yml` 专注 `main`/PR 双平台门禁（`verify` + `check:release`）；补齐原 `on.push` 未含 `tags` 导致 `v*` 标签不触发发布门禁的缺口——标签发布由 `release.yml`（GitHub Release）与 `publish.yml`（npm 发布）接管，权限按 job 最小化（`contents: write` 仅 Release、`id-token: write` 仅 npm 可信发布）。

### 计数

- 测试 252 → 264（新增可观测性 12 条）；离线冒烟 63 → 74（+11）；EOL 文本 172 → 180（+8 新文件：可观测性 5 + `.npmrc` + `release.yml` + `publish.yml`）；命令 9 → 10；工具 8、模板 9、知识条目 24、规则 44、schema 1161 tokens 不变。

### 受影响规则（0.10.0）

> 差异范围 `HEAD..工作区`（HEAD 为 0.8.0 提交，累计覆盖尚未单独提交的 0.9.0 / 0.9.1 / 0.10.0）；0.10.0 本身未改动规则与知识条目，规则总数保持 44，累计差异如下。

新增（0.9.0）：`WF-007`（actions/cache key）、`WF-008`（job needs 成环/悬空）。

复核/同编号实现修改：`AUD-001`、`AUD-003`、`AUD-004`、`AUD-005`、`AUD-006`、`AUD-009`、`AUD-010`；`BR-000`、`BR-001`、`BR-002`、`BR-003`、`BR-004`；`PR-000`、`PR-001`、`PR-002`、`PR-003`、`PR-004`；`SEC-001`、`SEC-002`、`SEC-003`；`WF-001`、`WF-002`、`WF-003`、`WF-004`、`WF-005`、`WF-006`。`WF-000` 已登记于 0.8.0，仅因检查器实现 diff 被脚本保守标为新增，总表未变。受影响知识条目：`ci/actions-permissions`。

### 迁移提示

- 升级后默认开启本地可观测性，数据只落在 `~/.dsh/git-dev-kb/observability/`（每日本地日志 + `stats.json`）；不需要可在设置页或 `cordis.patch.yml` 设 `observability.enabled: false`，已有数据会在下次挂载/操作时被清理。
- 需要用临时目录隔离运行/测试时，可设 `GITKB_HOME`（或 `GITKB_OBS_DIR` 直接指定可观测目录）。
- 若安全评审要求“零写权限”，可将 `observability.enabled` 置 false 并移除清单中的 `plugin-data-write` 项；仓库与宿主配置读取/门禁功能不受影响。
- 维护者首次发布到 npm：按 `docs/06-发布/发布流程.md` 配置 Trusted Publishing（或仓库 Secret `NPM_TK`）并设置仓库变量 `NPM_PUBLISH_ENABLED=true`；既有 tag 可通过 Actions → Release / Publish 手动触发补发 GitHub Release 与 npm 包。新包首个版本会进入 npm Staged Publishing：registry 先出现 `0.0.0-stage` 占位，真实版本需在 npmjs.com 的 Staged Packages 经 2FA 批准后上线。

## 0.9.1 (2026-12-14)

本轮聚焦**边界研究与加固**：修正“包已经无上界、文档仍写有限上界”的声明漂移，给知识库/配置/审计读取补上符号链接与超大文件边界，并让配置覆盖冲突可见。无新增运行时依赖，无规则新增/删除。

### Added

- **路径边界**：新增 `lib/path-boundary.js`，`readEntry` 与门禁 `-F` 消息文件读取在词法校验后再做 `realpath` 判定，阻止 `kb/team/link.md -> 包外文件` 这类符号链接越界；`collectEntries` / `teamSignature` 直接用 `lstat` 跳过符号链接。
- **资源上限**：单条知识 2 MiB、仓库/用户配置 256 KiB、审计文本 1 MiB、workflow 触发分支文件 512 KiB；超限按不可读或降级处理，不把异常大输入带进解析器。
- **配置冲突可见**：同一 `rule_id` 的 `check.severity` 跨层覆盖时生成 `configWarn`（user-default → profile → repo），`/gitkb-status` 直接展示，不再静默覆盖。
- **回归守卫**：`tests/unit/docs.test.mjs` 断言 `engines.dsh` / peer 无 `<` 上界、README 明确无上界、边界附录工具数等于运行时 8 个，防止兼容声明再次退回有限上界。

### Changed

- **兼容声明统一**：README / README.en / 需求分析 / 详细设计 / 追溯矩阵 / 发布流程 / 边界附录统一为 `engines.dsh = >=0.2.2-rc.1`“只设下限、不设上界”，已验证宿主更新到 `0.3.0-rc.2`；详细设计的 peer 范围同步为实际的无上界范围。
- **边界文档纠偏**：删除“自定义规则脚本超时”旧口径（实际为声明式正则，坏规则/ReDoS 逐条跳过）；工具数 7 → 8；缓存新鲜度改为“内置条目 verify 重建、team 层签名失效即时生效”。
- **`check.enabled` 表述精确化**：明确删除的是仓库级配置中的死键，插件级 `check.enabled` 仍用于注册校验工具。
- **规则文件缓存**：`loadRules` 进程内缓存 `rules.json`，门禁高频调用不重复解析；`clearRulesCache` 供测试/热更新。
- **生成器默认分支**：`defaultBranchOf(cwd, { fallbackCurrent: false })` 不再把当前 feature 分支当默认分支；只有 main/master/trunk 或 origin/HEAD 才作为模板 `DEFAULT_BRANCH`，否则回退 main。

### Fixed

- 默认分支探测在“只有当前 feature 分支、无 origin/HEAD”时，生成器不再生成以 feature 分支为触发条件的 workflow。
- 审计 `.gitattributes` / `CODEOWNERS` / workflow 读取不再跟随符号链接，避免审计报告把仓库外文件当成仓库设施。
- 超大输入不再进入 YAML/审计解析器；配置超限返回明确的 256 KiB 错误并降级为空配置。

### 计数

- 测试 246 → 252（新增路径边界 3、配置边界 2、文档声明 1；Windows 无符号链接权限时 1 条跳过）；EOL 文本 170 → 172；工具 8、命令 9、模板 9、规则 44、离线冒烟 63、schema 1161 tokens 不变。

### 受影响规则（0.9.1）

> 差异范围 `HEAD..工作区` 同时包含尚未提交的 0.9.0 规则变更；0.9.1 本身无规则新增/删除，规则总数保持 44。

新增：`WF-007`（缓存 key）、`WF-008`（needs 成环/悬空）。

复核（因审计/边界代码改动进入差异）：`AUD-001`、`AUD-003`、`AUD-004`、`AUD-005`、`AUD-006`、`AUD-009`、`AUD-010`；`BR-000`、`BR-001`、`BR-002`、`BR-003`、`BR-004`；`PR-000`、`PR-001`、`PR-002`、`PR-003`、`PR-004`；`SEC-001`、`SEC-002`、`SEC-003`；`WF-000`、`WF-001`、`WF-002`、`WF-003`、`WF-004`、`WF-005`、`WF-006`。上述规则语义以 0.9.0 段为准。

### 迁移提示

- 若 `kb/team/**` 或仓库规范文件使用符号链接指向包外/仓外，0.9.1 起会跳过该文件；请把内容复制到知识库或仓库内。
- 仓库/用户配置文件超过 256 KiB 会降级为空配置并给出错误；正常配置远小于该阈值。
- 同一规则 severity 被多层配置覆盖时，`/gitkb-status` 会多出 `configWarn:` 行；这是提示，不是失败。
- 生成器在无法确定默认分支时回退 `main`；GitFlow 仓库可通过仓库级 `flow` 与模板变量显式指定。

## 0.9.0 (2026-12-14)

本轮做的是**闭环审计**：把文档声称已实现、代码只走了一半的接缝补齐，并清理未消费的配置键。没有新增运行时依赖，仍然离线、只读。

### Added

- **团队层同 id 覆盖与运行期热更新（FR-KB-08）**：`collectEntries` / `loadIndex` / `rebuild-index` 统一按 id 合并，`kb/team/**` 覆盖 `kb/builtin/**`；索引解析后仍合并当前团队层，安装后新增/修改/删除团队条目即时生效，缓存签名覆盖团队层逐文件 mtime+size。
- **WF-007 缓存 key / WF-008 needs 成环（FR-CK-04）**：workflow 7 类问题补齐；`needs` 支持字符串/数组，环只报一次，悬空依赖报 error。
- **`gitkb_search.include_deprecated`（FR-KB-07）**：显式返回废弃条目并带警示；`top_k` 在工具层与 `search()` 双层夹取 1–20。
- **门禁支持 `git commit -F/--file`**：相对 `arguments.cwd`/`exec.cwd` 解析，64 KiB 上限，只读；`-F` 与 `-m` 并存时按 Git 语义以文件为准。
- **后台审计结束摘要（FR-HOST-07）**：job `done` 后经 `agent.inject` 追加评分/error-warn/jobId，不唤醒、只注入一次；inject 不可用静默降级。
- **workflow 默认分支探测**：读 loose `origin/HEAD` 与 packed-refs，`templates/workflows/ci.yml` 改用 `{{DEFAULT_BRANCH}}`，master/trunk 仓库不再生成 main。
- **真实宿主版本核实**：`check-install --detect-host` 从桌面 app.asar 读取 dsh / dsh-session / cordis / schemastery 四个版本并逐一断言 peer 覆盖；已验证 0.3.0-rc.2 / 4.2.0 / 3.20.0。

### Changed

- **敏感信息严重度与 `rules/registry.yaml` 对齐**：SEC-001/002 改为 error（`ok=false`），SEC-003 保持 warn；`doc_ref` 从错误的 `anti-patterns/direct-push-main` 修正为 `security/secret-scanning`；新增 ghu/ghs/ghr、`github_pat_`、AWS `ASIA`、Google API key、Slack token 模式；同规则多模式去重。
- **WF-004 改为逐行扫描**：不再因为文件某处出现 `${{ secrets.* }}` 就跳过整份文件；注释与 secrets 行跳过，其余行照常判明文。
- **配置卫生**：删除**仓库级**配置中未消费的 `language` 与 `check.enabled`（插件级 `check.enabled` 仍用于注册校验工具）；修正需求文档 7.5 的 `branches/rules/limits` 错键示例为实际的 `branch/check/pr` + camelCase；README 去掉不存在的 `kb.language`。
- **计数**：规则 42 → 44、测试 225 → 246、工具 schema 1129 → 1161 tokens（预算 1200 内）；24 条知识条目、8 工具、9 命令、9 模板、63 项冒烟不变。

### Fixed

- `branch.patterns: {}` 不再把所有分支判成未知前缀，空对象回退 flow 预设。
- PR 标题接受 Conventional Commits 的 `feat!:` / `feat(api)!:` 破坏性标记。
- `gitkb_feedback.kind` 按白名单校验，非法值返回 `GITKB_4002`，不再持久化任意字符串。
- `lib/index.js` / `host-probe` / 门禁脚本里误标的 `FR-DSH-13` 统一为需求表真实存在的 `FR-DSH-11`。

### 受影响规则（0.9.0）

> 差异范围 `HEAD..工作区`；新增 3 / 修改 19 / 删除 0。

新增：`WF-007`（缓存 key）、`WF-008`（needs 成环/悬空）；`WF-000`（空内容/解析失败显式规则）。

修改：`BR-000`、`BR-001`、`BR-002`、`BR-003`、`BR-004`（patterns 空对象回退与同文件实现复核）；`PR-000`、`PR-001`、`PR-002`、`PR-003`、`PR-004`（标题破坏性标记与同文件实现复核）；`SEC-001`、`SEC-002`、`SEC-003`（严重度/模式/doc_ref）；`WF-001`、`WF-002`、`WF-003`、`WF-004`、`WF-005`、`WF-006`（WF-004 逐行扫描与同文件实现复核）。

### 迁移提示

- 若仓库级 `.dsh/git-dev-kb.yml` 写过 `language` 或 `check.enabled`，它们本来就不生效，删除即可；插件级 `check.enabled` 仍有效，其余键名不变。
- 私钥/平台令牌现在会让 `gitkb_check target=secret` 返回 `ok=false`；若只想告警，用 `check.severity` 把 `SEC-001`/`SEC-002` 改为 `warn`。
- 新增 `WF-007`/`WF-008` 默认参与 `workflow` 校验与整仓审计；存量 workflow 可能出现新的 warn（缓存 key）或 error（needs 环/悬空），按提示修即可。
- 团队层覆盖从「文档语义」变为实际生效；同 id 条目会优先读取 `kb/team/**`。

## 0.8.0 (2026-12-14)

本轮把生成器从「模板 + 模型自觉」补成**可判定闭环**：新增只读 git 执行器与变更集读取，commit 归纳能给出可执行的拆分命令，PR 描述按模板填满四段，workflow 骨架补齐 CI / Release / PR 标签 / 依赖检查四类；工具与命令共用同一「先校验后输出」编排（FR-GEN-02/03/04/05）。同时把真实宿主挂载段脚本化为 `npm run host:smoke`。仍然离线、只读、零新增运行时依赖。

### Added

- **只读 git 执行器 `lib/git-run.js`**：argv 数组、不经 shell、2s 超时、字节上限；优先宿主 `ctx.subprocess.spawn`，缺失时降级 `node:child_process.execFileSync` 并**只 WARN 一次**；退出码兼容「挂在 handle 上」与「只在 done 结算值里」两种宿主形态；任何失败返回 `{ok:false,error}`，不抛异常。`lib/scan/repo.js` 的 `rev-list --count` 与 `log -n` 采样改为复用它，消除两套 subprocess 逻辑。
- **变更集读取 `lib/scan/changes.js`**：分支（detached 归一为 null）→ base 探测（`origin/main → origin/develop → main → develop`）→ `log base..HEAD` + `diff --name-status base...HEAD`；区间为空回落工作区（`diff HEAD` + `status --porcelain`，含未跟踪文件），输出 `source=range|worktree|none`。
- **生成纯函数 `lib/draft.js`**：按首段目录分组、type/scope 归纳（提交众数优先，无提交时按路径推断）；文件 >12 / 范围 >3 / 类型 >2 判「过杂」，给按目录的 `git add -- <dir>/` 拆分命令（根文件按 92 字符预算切分，保证可执行且不触发 CC-003）；PR 草稿填变更摘要 / 测试说明 / 影响面 / 风险与回滚，测试与风险写**显式占位**；`fillPlaceholders` 报告未定义变量。
- **生成编排 `lib/generate-artifacts.js`**：`generateArtifact({kind,variant,cwd,host,config,base,issue})` 统一「取变更 → 生成 → `check()` → 输出」；error 级不过则 `blocked:true`，只回违规与修法，不输出产物（FR-GEN-05）。
- **`gitkb_generate` 工具（第 8 个）**：`kind` = commit / pr / workflow，`variant` = ci / release / pr-labeler / dependency-ci；支持 `repo_path` / `base` / `issue`；非 git 仓库 `GITKB_1001`、无变更 `GITKB_4002`、生成物不合规 `GITKB_2002`。
- **三类 workflow 骨架**：`templates/workflows/release.yml`（tag 触发、`contents: write`、`gh release create`）、`pr-labeler.yml`（`pull-requests: write`，用 `gh pr view --json files` + 路径规则打标签，**不引第三方 action**）、`dependency-ci.yml`（lockfile 变更触发、`contents: read`、`npm audit --audit-level=high`）；全部含 permissions / concurrency / timeout-minutes，`uses:` 仅用已 pin 的 checkout / setup-node，四类骨架实测零违规。
- **命令 `/gitkb-commit`、`/gitkb-pr`**：与工具同源，直出「校验结论 + 产物」；`/gitkb-pr` 支持 `[base] [#issue]`。
- **真实宿主挂载冒烟 `scripts/host-smoke.mjs` / `npm run host:smoke`**：临时 profile 本地安装 → `--dump-config` 断言恰好 1 个挂载层 → 安装副本版本与仓库一致 → 删除临时 profile；无 dsh CLI 时显式 SKIP 并以 0 退出；`DSH_SMOKE_KEEP=1` 可保留现场（FR-DSH-09 的挂载段）。

### Changed

- `gitkb_template` 扩到 9 类（新增 `release-ci` / `pr-labeler` / `dependency-ci`），并在读取时替换 `{{DEFAULT_BRANCH}}` / `{{NODE_MAJOR}}`，调用方拿到的一定是可直接落盘的文本；残留未定义占位符报 `GITKB_3002`。
- `templates/pull_request.md` 增加 `## 风险与回滚` 段，与 FR-GEN-03 的字段对齐。
- 计数：工具 7 → 8、命令 7 → 9、模板 6 → 9、测试 205 → 225、离线冒烟 57 → 63、EOL 文本 160 → 170；FR 99 条（已实现 94 → 97，部分实现 4 → 1，非目标 1）。schema 固定成本 922 → 1129 tokens（预算 1200），提示段 165 不变。
- `dsh-plugin.json` 的命名空间与组件工具列表同步到 8 个；`subprocess` 权限说明改为「只读 git 查询（rev-parse / log / diff / status）」。

### Fixed

- **PR 草稿吞掉 issue 关联脚注**：`replaceSection` 原先以「下一个 `##` 或文末」为段尾，导致模板最后的 `Closes #<issue>` 被覆盖；改为同时把 `Closes / Fixes / Refs` 视为边界，并在缺 `## 风险与回滚` 的旧模板上自动补段。
- **`git-run` 退出码判定过严**：宿主 stub/旧版本把 `exitCode` 只放在 `done` 结算值里时会被误判失败；改为两处都认，退出码未知时以「有 stdout 且无 stderr」为准。
- **`repo.js` 降级 WARN 丢失**：`countCommits` / `readRecentCommits` 改用统一执行器后，git 不可用时也要能解释「为什么走了 child_process」——WARN 提前到尝试之前，并保持只打一次。
- **生成正文超 100 字符触发 CC-003**：改动范围与根目录拆分命令改为按行预算折叠/切分，生成物 warn=0。

### 受影响规则（0.8.0）

> 差异范围 `d8f7c87..工作区`；新增 0 / 修改 0 / 删除 0。

（未检测到内置规则编号变化；新增 workflow 骨架沿用既有 WF-001~006，不新增规则。）

### 迁移提示

- 若下游脚本按「7 个工具 / 7 条命令」做断言，请改为 8 / 9；工具名与入参保持向后兼容，无破坏性变更。
- 需要固定 base 时给 `gitkb_generate` 传 `base`；不传则自动探测，探测不到会退化为工作区模式（输出里标明 `source=worktree`）。
- `npm run host:smoke` 是独立门（不进 verify）；CI 无宿主，本机无 dsh 时 SKIP 属预期。

## 0.7.0 (2026-12-14)

本轮主线是「宿主升级不再逼迫本项目发版」：把 `engines.dsh` 与宿主 peer 的版本上界拿掉，改由挂载期的能力探测 + 逐面降级承担前向兼容；同时把 FR-CF-03 从「自定义规则脚本」收敛为**声明式规则包**，补上最后两条规划中需求。全部改动仍离线、只读、零新增运行时依赖。

### Added

- **宿主能力探测（FR-DSH-11）**：新增 `lib/host-probe.js`，挂载期检查 10 个面（`effect / on / tools / skills / commands / systemPrompt / settings / subprocess / jobs / logger`）；缺失面只写 WARN，其余功能照常。`/gitkb-status` 新增 `host=<version> caps=n/10 [missing=…]` 行；Schema 降级时追加 `configSchema=degraded`。
- **逐面降级助手**：`safeEffect(ctx)` 在 `ctx.effect` 缺失时立即执行一次注册；`safeRegister(fn, label, logger)` 把单个注册点（工具/技能/设置页/门禁/命令/提示段）的异常收成 WARN，不再让一处失败拖垮整个插件。
- **声明式自定义规则包（FR-CF-03 / FR-EDGE-06）**：`.dsh/git-dev-kb.yml` 新增 `custom.rules[]`，编号限 `X-001…X-999`；字段固定为 `target / severity / pattern / flags / message / fix_hint / maxMatches / enabled`。加载期静态校验编号、目标、长度、`i/m` 标志、正则可编译与 ReDoS 形态（嵌套量词 / 重复通配 / 首字符重叠分支重复），最多 16 条；坏规则逐条跳过并 WARN，内置规则与其余配置键照常。规则在 `check()` 内与内置规则同链路合并，`check.disabled` / `check.severity` 同样生效，自定义 `error` 可真正挡住门禁；命中带行号、同行去重、零宽匹配不死循环、扫描上限 10k 字符。
- **ADR-003**：记录「自定义规则只做声明式、不执行任意脚本」的安全决策与后果边界。

### Changed

- **去掉宿主版本上界**：`engines.dsh` 由 `>=0.2.2-rc.1 <0.4.0` 改为 `>=0.2.2-rc.1`；四个 optional peer 同步收敛为 `>=`（cordis `>=4.1.0`、schemastery `>=3.20.0-alpha.1`、dsh/dsh-session `>=0.2.2-rc.1`）。依据是官方市场文档的本地只读口径：`engines.dsh` 缺省表示任意版本，宿主安装时二次检查。
- **`check-install` 判据反转**：由「必须有有限上界」改为「禁止 `<` 上界、禁止 `*`、下界必须等于 `host-floor` 的 FLOOR」，并断言 `0.4.0 / 0.5.0 / 1.0.0 / 2.0.0` 与未来 peer 大版本仍可安装；同时要求 `lib/host-probe.js` 存在、10 项能力齐全、`tests/unit/host-matrix.test.mjs` 存在。
- **Schema fail-soft**：`lib/config.js` 用 try/catch 构建；宿主 schemastery 链式 API 变化时降级为 `Schema.object({})`（不再 import 期崩溃），`schemaState()` 暴露 `degraded`。
- 工具 schema 补声明 `meta.filesWarn`，团队可在调用时覆盖 `pr.filesWarn`，不再依赖隐藏默认。
- 计数：测试 183 → 205、离线冒烟 50 → 57、EOL 文本 154 → 160、文档 14 → 15 篇、FR 98 → 99 条（已实现 94 / 部分 4 / 规划 0 / 非目标 1）；`verify` 仍为 14 道门，SHA256SUMS 仍 15 项。

### Fixed

- **`formatCheck` 对无 `doc_ref` 的规则渲染 `[kb:undefined]`**：改为「（自定义规则）」；有行号的违规同时显示「第 N 行」。
- **文档计数漂移**：测试文档的用例表漏列 `autofix` / `rule-graph` 两个文件，且 `scan` / `check` / `repo-config` / `semver` 条数与实际不符；本轮按逐文件统计校正到 205，并补齐 `host-matrix`、`custom-rules` 两行。
- **`docs/README.md` 导航表与版本口径停留在 0.2.0**：刷新为 0.7.0，并补「宿主上界=无」一行与 ADR-003 导航。
- **ADR-001 测试映射仍写「待补」**：改为实际的 13 条用例覆盖 1–8 与意图识别。

### 受影响规则（0.7.0）

> 差异范围 `672a41a..工作区`；新增 0 / 修改 0 / 删除 0。

（未检测到内置规则编号变化；自定义规则使用 `X-*` 命名空间，不进入 `rules/registry.yaml`。）

### 迁移提示

- 下游若在 `package.json` 或安装脚本里断言本包的 `engines.dsh` 上界，请改为只校验下限；宿主升级不再需要本项目重新发版。
- 需要团队自定判断时，优先写 `custom.rules[]`（声明式、可静态校验）；不要期待脚本执行能力——按 ADR-003 明确不做。

## 0.6.0 (2026-12-13)

本轮聚焦「配置承诺必须兑现」：把三个被接受却没人消费的配置键接通，并补上多团队 Profile、分支名生成与发布记录三条闭环。全部改动离线、只读、零新增运行时依赖。

### Added

- **多仓库 / 多团队 Profile（FR-CF-02）**：用户级 `~/.dsh/git-dev-kb.yml` 支持 `default` 与 `profiles[]`，按 origin URL 子串或路径前缀匹配；合并序 builtin → user-default → 首个命中 profile → 仓库配置（对象深合并、数组整体替换）。`loadEffectiveConfig()` 返回来源链，`/gitkb-status` 显示 `config=builtin ← user-default ← profile:team-a(remote) ← repo`；用户文件坏只丢用户层，单个 profile 坏只跳过该项（带行号）。
- **分支名生成（FR-GEN-01）**：`lib/generate.js` + `/gitkb-branch <type> <ABC-123|1.4.0> [slug]`。按 flow 限制类型（trunk 仅 feature、github-flow 无 hotfix），issue 大写归一、slug 清洗、release 只认版本号；生成结果再经 `checkBranch` 复验；同名分支（含 `origin/`）顺延 `-2…-9`，并输出 `git switch -c`。
- **变更日志受影响规则（FR-GV-06）**：`scripts/changelog-rules.mjs`（`npm run changelog:rules -- --since <上一版> [--worktree] [--check]`）从检查器 diff、总表增删、severity/summary 变化与条目 `rule_refs` 回收 rule_id，输出规则表与分组迁移提示；`--check` 校验 CHANGELOG 顶部段覆盖，`check-release` 断言该段存在。

### Fixed

- **`pr.filesWarn` 配置不生效**：`checkPr` 原用常量 30，现读取规则/配置的 `filesWarn`（PR-004 文案同步显示实际阈值），并加单测。
- **`flow` 配置不生效**：新增 `applyFlowOverride()`，声明优先于推断；工具、命令与会话注入统一采用，gitflow 目标分支取 develop，其余取默认分支，结论附「flow 由仓库配置固定为 X」。
- **`branch.flow` 无消费方**：新增 `branchPatterns()` 预设——gitflow 全量、github-flow 无 hotfix、trunk 仅 feature；BR-001 按预设判定，并加单测。

### Changed

- 工具、命令、门禁的配置读取统一为 `loadEffectiveConfig()`；仓库配置仍是最高优先级，用户 Profile 只做叠加。
- 命令 6 → 7、测试 157 → 183、离线冒烟 49 → 50、EOL 文本 149 → 154；`verify` 仍为 14 道门，`check-release` 增加「CHANGELOG 顶部段含受影响规则」断言，SHA256SUMS 仍 15 项。
- 文档同步：详细设计 §19（Profile / 生成器 / 变更日志 / 配置生效矩阵）、追溯矩阵（FR-CF-02 / FR-GEN-01 / FR-GV-06 转已实现，统计 91 / 4 / 2 / 1）、测试与验收、发布流程、附录、README 与来源复核。

### 受影响规则（0.6.0）

> 差异范围 `e44f647..工作区`；新增 0 / 修改 10 / 删除 0。

| 规则 | 严重度 | 变更 | 说明 |
| --- | --- | --- | --- |
| BR-000 | error | 修改 | 分支名为空（实现变更（同编号）） |
| BR-001 | error | 修改 | 未知分支前缀或不符合命名正则（实现变更（同编号）） |
| BR-002 | warn | 修改 | 分支名超过 80 字符（实现变更（同编号）） |
| BR-003 | error | 修改 | 分支名含非法字符（实现变更（同编号）） |
| BR-004 | error | 修改 | 直接在受保护分支（main/master/develop）上开发（实现变更（同编号）） |
| PR-000 | error | 修改 | PR 内容为空（实现变更（同编号）） |
| PR-001 | error | 修改 | PR 标题缺少 type 前缀（实现变更（同编号）） |
| PR-002 | error | 修改 | PR 描述缺少必填段落（实现变更（同编号）） |
| PR-003 | warn | 修改 | 未关联 issue 且未标注 no-issue（实现变更（同编号）） |
| PR-004 | info | 修改 | 变更文件数超过阈值，建议拆分（实现变更、实现变更（同编号）） |

### 迁移提示

- 修改（10）：BR-000、BR-001、BR-002、BR-003、BR-004、PR-000、PR-001、PR-002、PR-003、PR-004 —— 按新判定复核历史提交/分支/PR，CI 可能新增失败项。

## 0.5.0 (2026-12-13)

本轮把「规则写了但设施没做、设施做了但文档没写」这类**跨文件断裂**变成可执行门禁，并补齐大仓采样与可机改建议。

### Added

- **规则-设施一致性巡检（FR-GV-02）**：`scripts/kb-rule-graph.mjs`（`npm run kb:rules`）把规则编号当图节点，互校五条边——总表↔检查器实现（RG-001/RG-002）、检查器 `doc_ref`↔条目 id（RG-003）、已实现规则↔条目 `rule_refs`（RG-004）、允许清单↔总表（RG-005/RG-008）、`gitkb_template` 声明↔`templates/**`（RG-007）。产物 `kb/RULE-GRAPH.md` + `kb/meta/rule-graph.json`；`--check` 进 `verify` 第 3 道门，`check-release` 追加规则数/条目数互校，`SHA256SUMS` 13 → 15 项。当前基线 42 规则 / 42 实现 / 24 条目 / 6 模板 / 0 问题。
- **新增条目 `branch/naming`**：分支前缀白名单、slug 字符集、80 字符上限、禁止字符集，补上 BR-002/BR-003 此前「有实现无文档」的缺口；L1 层目录映射扩为 `flows/ + branch/`。
- **大仓采样阈值（FR-EDGE-02）**：`planSampling()` 纯函数——`commit > 50000` → 近 200 条、否则 50 条；分支 > 1000 仍保留控制分支采样。提交数由 `git rev-list --count HEAD` 取得（subprocess 优先、1.5s 超时、失败按未知处理），`describeSampling()` 只在真降级时提示「仓库规模较大，已启用采样模式」，`formatScan` 增加 `提交数=N（采样近 M 条）`。
- **diff 级 autofix（FR-CK-07）**：新增 `lib/autofix.js`，把可机改项数据化为 `replace / replace-line / insert / delete` 四种变换；`formatCheck(res, content)` 渲染 `-旧 / +新` 建议（带上下文、可截断、只建议不改文件）。覆盖面 1 → 8 条规则：CC-001（type 拼写）、CC-002（句末标点）、CC-005（缺空行）、EOL-000/001/002/003、BR-003（非法字符清洗）。
- 测试 138 → 157 条（`rule-graph` 8、`autofix` 8、`scan` +3），冒烟 44 → 49 项（rev-list 计数、阈值内不标采样、超阈值 200 条 + 文案、autofix diff 外露）。

### Changed

- `verify` 由 13 道门变为 14 道（新增 `kb-rule-graph --check`）；`selfcheck` 必检新增两个产物与一个脚本。
- 文档计数与 0.5.0 对齐：24 条条目、157 测试、49 冒烟、149 个 EOL 文件、15 项 SHA256SUMS；`README(.en).md` 与 `kb/README.md` 补 `npm run kb:rules` 与新产物。
- `docs/01-需求/需求追溯矩阵.md`：FR-GV-02 / FR-EDGE-02 / FR-CK-07 转「已实现」并附证据，统计改为 88 / 6 / 3 / 1。

## 0.4.0 (2026-12-13)

本轮聚焦「治理闭环 + 可诊断性 + 新鲜度成本」，把 4 条长期挂在「部分实现 / 规划中」的需求做成可执行门禁。

### Added

- **配置错误行号（FR-EDGE-03）**：`parseYaml(src,{withLines:true})` 记录「键路径 → 行号」，`loadRepoConfig` 的错误信息变成 `第 N 行：<键路径> <原因>`，并返回 `error.line`。错误不再只写日志：`gitkb_check` / `/gitkb-check` 在结论末尾追加降级提示（新增输出字段 `configError`），`/gitkb-status` 的 `config=` 行同步带行号。
- **知识库覆盖报告（FR-KB-08）**：`scripts/kb-coverage.mjs` 生成 `kb/COVERAGE.md`（人读）与 `kb/meta/coverage.json`（机读）：builtin←team 同 id 覆盖表、team 独有条目、去重后生效数、六层计数与短层。`npm run kb:coverage` 刷新，`verify` 第 2 道门 `--check` 比对一致性并断言 L1–L5 每层 ≥3（L6 只统计）。`check-release` 追加「覆盖报告条目数 = 索引条目数、无短层」互校，`SHA256SUMS` 增列两个产物（11 → 13 项）。
- **反馈聚合（FR-GV-04）**：`scripts/feedback-report.mjs`（`npm run feedback:report`）跨会话读取 `plugin:git-dev-kb/feedback` 记录，按 `(kind, entryId)` 计数排序，输出次数 / 最近时间 / 最多 3 条去重备注，支持 `--json` 与 `--limit`。
- **L5 反模式补齐（FR-KB-01）**：新增 `anti-patterns/loosen-checks-to-pass`（为过 CI 放宽权限 / `continue-on-error` / 注释掉检查）与 `anti-patterns/leaked-secret-not-rotated`（泄露后只删文件不轮换），六层每层 ≥3 由门禁断言。
- **双缓存（FR-CTX-04）**：`scanRepo` 按「HEAD 内容 + HEAD/packed-refs/refs-heads 的 mtime:size」指纹 + 10s TTL 缓存（TTL 兜住 `feature/x` 这类只改子目录 mtime 的新增分支），容量 16，`clearScanCache()` 可强制刷新，结果带 `cached:true` 且展示层标注「10s 内复用」；`loadIndex` 按索引文件 mtime 缓存解析结果，`clearIndexCache()` 可清。
- 测试 122 → 138 条（新增 `config-line` 6、`cache` 4、`kb-coverage` 3、`feedback-report` 3），冒烟 42 → 44 项（配置错误行号外露、二次扫描命中缓存）。

### Changed

- **检索排序：反模式分区**。查询不含「反模式 / anti-pattern / 踩坑 / 错误示范」时，`type: anti-pattern` 的候选整体排在正例之后（`rank` 一路带进同主题折叠，避免被分数还原）。新增反模式条目后，「密钥泄露」仍以 `security/secret-scanning` 为首条，反模式退到对照位。
- `scripts/check-trace.mjs` 的「规划中必须写目标版本」由硬编码 `0.3.0` 改为「任意 semver 三元组」——发版不再需要改门禁脚本。
- `kb/README.md`、`README(.en).md`、`docs/**` 的条目数 / 测试数 / 冒烟数 / 验收门顺序与 0.4.0 对齐；`docs/01-需求/附录-术语与规则.md` 新增「附录 D 六层内容结构与主题目录映射」。
- `docs/05-测试/测试与验收.md` 手工验收补 3 条：配置错误行号外露、缓存标注与切分支立即失效、反馈聚合可读。

### Fixed

- `scripts/smoke.mjs` 在扫描缓存引入后复用同一仓库会拿到缓存结果、看不到 `ctx.subprocess` 调用（3 项假失败）：用例前显式 `clearScanCache()`。

## 0.3.0 (2026-12-13)

### Fixed

- **仓库扫描看不到命名空间分支**：`refs/heads` 下 `feature/x`、`release/1.0` 是目录，旧实现只收 `isFile()` 的顶层项，导致 `feature/*` `release/*` 全部丢失、flow 误判（`main + feature/*` 被当成 `trunk`）。改为递归遍历。
- **不读 `.git/packed-refs`**：克隆 / `git gc` 后大多数分支只在打包文件里，现合并 loose + packed 两源。
- **`currentBranch` 取目录首项**：改为解析 `HEAD`；detached 时返回 `detached:true` 与短 SHA，不再谎报分支名。
- **worktree / submodule 的 `.git` 是文件**：按 `gitdir:` 解析，refs 走 `commondir`。
- **EOL-000 / CO-000 不可达**：`check()` 在分发前把空内容一律拒绝，而空 `.gitattributes` / `CODEOWNERS` 本身就是规则结论。现在这两个 target 放行空串，其余 target 保持拒绝。
- **桌面端仓库配置永不生效**：工具与门禁都用 `process.cwd()`（桌面端是应用安装目录）读 `.dsh/git-dev-kb.yml`。新增 `lib/cwd.js`，按 `显式 cwd → session.header.cwd → process.cwd()` 解析；门禁改为每次判定按会话 cwd 解析并做 5s 缓存。
- **结果截断按字符而非字节**：CJK 一字 3 字节，旧实现可超出 64 KiB 近 3 倍；改为 UTF-8 字节级截断且不切坏字符。
- **检索空命中兜底不确定**：改为按 id 排序取前 3，跨平台稳定。
- **语义组子串误命中**：ASCII 词改按词边界（`ci` 不再命中 `decision`），扩展匹配加复数还原。
- **`/gitkb-check` 输出原始 JSON**：`check()` 不产出 `text`，命令现在走与工具同一套格式化。
- **审计 `hasFile` 对断链软链抛异常**：改用 dirent 判断类型，不跟随符号链接。

### Added

- `gitkb_read` 工具 + `/gitkb-read` 命令：按 `id` 或 `relPath` 读条目全文，支持行号窗口，路径越界拒绝。检索只给 500 字片段，此前模型无法读到规则全文（对标成熟插件的 search/read 双工具范式）。
- `lib/format.js`：工具与命令共用校验/检索/扫描/审计文本，消除两处口径漂移。
- `gitkb_search` / `gitkb_check` 新增 `cwd` 入参；`gitkb_repo_scan` 输出补 `currentBranch`、`detached`、`headSha`、`branches` 数量与 `code`。
- 测试 97 → 122 条（分支采集 11、读取/截断 11、空内容规则 3 等），冒烟 38 → 42 项。
- `scripts/repair-session-log.mjs`（`npm run repair:session-log`）：存量会话日志迁移。0.2.0 及更早版本写入的 `git-dev-kb/*` 非 ignorable 事件会让宿主拒绝加载整份历史，本工具就地迁移为 `plugin:git-dev-kb/*` + `ignorable:true`（只重编码受影响帧，seq/time/data 原样、其余帧字节不动），自动生成 `.bak-<时间戳>` 备份，支持 `--dry-run` / `--no-backup`，写入前自校验帧数/行数/seq 序列不变。
- `tests/unit/repair-session-log.test.mjs`（6 条）：迁移口径、幂等、不可解析行拒改、备份与 dry-run、撕裂尾帧保留。

### Changed

- `engines.dsh` 由 `>=0.2.2-rc.1 <0.2.3-0 || 0.2.3-alpha.2` 放宽为 `>=0.2.2-rc.1 <0.4.0`，peer 同步；运行时下限仍由 `lib/host-floor.js` 的 `FLOOR` 兜底，`check-install` 断言「下界=FLOOR」并新增前向覆盖断言（0.2.4-rc.1 / 0.2.5 / 0.3.0-rc.1 / 0.3.9），宿主小版本升级不再被迫发版。
- 分支采样超过 1000 条时保留 `main/master/trunk/develop/dev` 控制分支，只裁剪其余分支。

## 0.2.0 (2026-12-03)

### Added

- 知识库扩充到 15 条：新增 `flows/trunk-based`、`commits/breaking-change`、`commits/signing`、`branch/protected-baseline`、`pr/review-checklist`、`review/codeowners`、`security/secret-scanning`、`release/semver-changelog`、`hygiene/gitattributes-eol`。
- `gitkb_audit` 工具与 `/gitkb-audit` 命令：整仓盘点 `.gitattributes` / CODEOWNERS / CI / 许可证 / 变更日志，复用校验规则并输出 0–100 评分与定位信息。
- 新校验目标 `gitattributes`（EOL-000~003）与 `codeowners`（CO-000~003）。
- `kb/README.md` 总览与 `kb/INDEX.md` 自动索引；`meta/topics.md` 升级为「场景 → 核心/扩展」导航。
- `rules/registry.yaml`：规则编号唯一白名单，lint 拒绝 `rule_refs` 孤链。
- `AUD-*` 审计规则；`CC-006`（破坏性变更声明）、`WF-006`（`pull_request_target`）校验。
- 知识库增至 21 条：新增 `commits/rebase-linear`、`hygiene/gitignore`、`hygiene/large-files`、`release/tags-releases`、`review/merge-queue`、`security/supply-chain`，均以 Git / GitHub 官方文档为依据。
- `scripts/sync-version.mjs`：`--check / --set / --bump` 三种模式，一次同步 `package.json`、`dsh-plugin.json`、`kb/meta/source.json`、`doc-manifest.json` 与全部文档 frontmatter，纳入 `verify`。
- 宿主契约落地（依据 dsh-plugin-dev-kb 1.8.6 内嵌 DSH 官方文档镜像）：`gitkb_audit background:true` 经 `ctx.jobs.start`（owner/toolCall 归因、job 自有取消信号、拒绝/缺失同步降级明示）；提交采样优先 `ctx.subprocess.spawn`（显式 argv/stdio/graceMs，缺失降级 child_process+WARN）；每会话首次扫描经 `agent.inject` 注入仓库上下文（WeakSet 幂等、`context.enabled` 可关）；Config 布尔/数值叶子 `.volatile()` + `settings.configure({auto:true})`，业务经 `lib/live.js` 取当前值。
- `gitkb_feedback` 工具：召回不准/内容过期/规则误判持久化为 `plugin:git-dev-kb/feedback` ignorable 插件记录。
- 会话记录经官方 `appendPluginRecord(session,'plugin:git-dev-kb/*',data)` 接缝（自动 `ignorable:true`）：门禁决策 / 校验结论 / 反馈三类，只存哈希不存原文。
- `gate.targets` 按命令类型开关（插件 Config 与仓库配置均支持）。
- `templates/release-note.md`、`templates/dependency-update.md` 并经 `gitkb_template` 暴露（FR-KB-04 闭环）。
- `scripts/smoke.mjs` 离线冒烟（38 项，假 harness 调 apply + 真实 execute + 门禁 waterfall + volatile 翻转 + ignorable 记录），`npm run smoke` 并入 verify。
- `tests/unit/host-contracts.test.mjs`（9 条）；错误码 `GITKB_6003`（工具挂载后被设置停用）。
- 桌面安装就绪门禁 `scripts/check-install.mjs` + 零依赖 `lib/semver-mini.js`（includePrerelease 口径，并入 verify 第 8 道门）：断言 engines.dsh/peer 覆盖真实桌面宿主 0.2.3-alpha.2、bundle 单挂载、导入宿主包必声明 peer、files/README 安装段齐备；`--detect-host` 可从本机 app.asar 探测。
- 市场收录元数据：GitHub `topics`（dsh/dsh-plugin/deepseek-harness 等）与 homepage；README/README.en 补桌面端三路径安装、配置示例、相关插件、AI 生成声明；`files` 补 `scripts`。
- `tests/unit/ctx-get.test.mjs`（4 条，inject 守卫回归）；契约测试增至 13 条（schema 单一类型 + note 非 null）。

### Changed

- 工具集从 4 个增至 6 个，清单与 `x-components.tools` 同步；新增 `audit.enabled`、`context.enabled` 配置开关。
- 知识条目的 `rule_refs` 全部对齐 registry，移除未落地的编号引用。
- 追溯矩阵：97 条 FR 更新为 79 已实现 / 12 部分实现 / 5 规划中 / 1 非目标；详细设计新增 §14 宿主服务契约。

### Fixed

- 修复会话历史加载失败 `contains event type "git-dev-kb/check-result" ... unknown to this harness and not marked ignorable; refusing to interpret the log`：此前用裸 `session.append(customType,data)` 写非 ignorable 自定义事件，未装本插件的 harness 拒绝加载整个会话。改用官方 `appendPluginRecord`（`@deepseek-ai/dsh-session`，新增 optional peer）写 `plugin:git-dev-kb/*` 命名空间且自动 `ignorable:true` 的插件记录；离线/无会话降级 logger，绝不退回裸 append。冒烟与单测断言记录均为 ignorable 的 plugin: 类型。
- 修复 GitHub/桌面安装后激活崩溃 `cannot get property "hostVersion" without inject`：未在 `inject` 声明的服务（hostVersion/subprocess/jobs/settings/logger/commands/systemPrompt）一律改经 `ctx.get` 拓扑无关读取（新增 `lib/ctx-get.js` 统一封装，对齐官方 dsh-plugin-dev-kb postmortem 0001）；真实宿主 `dsh headless` 启动确证 inject 报错消失。
- 修复工具注册 `JsonSchemaError: unsupported JSON schema ... type arrays are not supported` 导致 `1 entry did not activate`：`gitkb_search` output.schema 的 `note` 由 `['string','null']` 改为单一 `type:'string'`，`textResult` 剔除 null/undefined note；契约测试递归断言所有工具 schema 的 type 均为单一字符串。
- `codeowners` 校验把整行注释误当规则，导致带注释的合法文件被判 error。

### Removed

- `rules/workflow.yaml` 并入 `rules/registry.yaml`（单一事实源）。

### Docs

- `docs/` 按生命周期重组为 `01-需求 / 02-总体设计 / 03-详细设计 / 04-开发 / 05-测试 / 06-发布 / 07-决策`，新增文档中心与 `doc-manifest.json`（版本单一来源）。
- 新增《总体设计》《详细设计》《测试与验收》，补齐「需求 → 总体 → 详细 → 开发 → 测试 → 发布」链条。
- 新增 `scripts/check-docs.mjs`：frontmatter、版本一致、文档链无环、站内链接、`source_of_truth` 可达、未登记文档检查，纳入 `npm run verify`。
- 全部文档版本与插件版本统一为 0.2.0；旧 `v1.x` 仅保留为内容修订轮次。
- 《需求分析》拆分为主文档 + 三篇附录（术语与规则 / 边界与合规 / 工程与落地），主文档由 1767 行降至 1486 行，附录登记 `doc-manifest.json` 并纳入文档链检查。

## 0.1.1 (2026-12-03)

### Fixed

- 门禁改为官方 `{ kind: 'ask' }` 决策，审批完全委托宿主（不再自建 `approval.request`）。
- 门禁 `deny` 补齐 `info.name`，符合 `ToolErrorInfo` 契约。
- 技能正文注入的 KB 路径统一为正斜杠，修复 Windows 反斜杠破坏 Markdown 转义。
- 工具 `output.schema` 统一为「必有 `text`」的容错形状，结构化错误不再触发 `INVALID_TOOL_OUTPUT`。
- 版本横幅改为比较「已验证宿主版本」与「实际宿主版本」，不再混用知识库版本号。
- YAML 子集解析器按 YAML 语义还原双引号转义（修复分支正则 `\\d` 失效）。

### Added

- `scripts/verify-eol.mjs`：把 `.gitattributes` 的 LF/BOM/末换行策略变成可执行门禁，纳入 `npm run verify`。
- `.github/workflows/ci.yml`：ubuntu + windows 双平台验证，最小权限、SHA 固定、concurrency、timeout。
- 门禁单元测试（14 条）、仓库扫描测试、YAML 解析测试。
- 清单改为最小权限：只保留 `filesystem-read`，移除未使用的 `subprocess`。

## 0.1.0 (2026-12-03)

- 初始脚手架：4 个 `gitkb_*` 工具、技能、`/gitkb` 命令、硬规则提示段、可选门禁。
- 知识库种子条目 6 条（commit/branch/pr/ci/anti-pattern）+ 规则编译 + 本地检索索引。
- 工程化：声明式清单 `dsh-plugin.json`、发布闭包校验、schema/token 预算、prepack 守卫。
- 零运行时依赖；脚本/测试离线可跑；仓库 LF 由 `.gitattributes` 固化。
- 配套需求文档 v1.4（工程化与发布闭包版）。
