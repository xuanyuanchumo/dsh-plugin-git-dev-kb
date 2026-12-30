# dsh-plugin-git-dev-kb

团队 Git/GitHub 工程规范知识库 + 只读前置校验 + 可选提交门禁 + 客户端只读面板。DSH（DeepSeek Harness / Cordis）内容型插件，核心**离线、零运行时依赖、可溯源**。

## 能力

- `gitkb_repo_scan`：只读识别仓库 flow 与目标分支；每会话首次扫描后经 `agent.inject` 注入仓库上下文（可关）。
- `gitkb_search`：三路融合检索（上下文过滤 / 离线语义组 / BM25 + 标题/标签/意图覆盖率），结果带适用条件、置信度、相关度与 `[kb:id@version]` 溯源；过滤枚举受控（`flow/stage/ci_platform/tool/authority`，非法键/值报错带可选值），概念覆盖率不足的噪声查询返回空 `hits` + 查询建议而不是无关兜底条目。
- `gitkb_read`：按 id 或 relPath 读取条目全文（支持行号窗口）——检索给片段，读全文靠它，路径越界拒绝。
- `gitkb_check`：对 commit / branch / pr / workflow / secret / .gitattributes / CODEOWNERS / package.json / .npmrc 做前置校验；可机改项给 diff 级 `autofix` 建议（只建议、不改文件）；结论落会话事件。
- `gitkb_audit`：整仓盘点规范设施（行尾策略、属主、CI、许可证、变更日志、package.json 打包卫生与 .npmrc 安全），输出 0–100 评分与定位；`background:true` 经宿主 `ctx.jobs` 后台执行，不可用时同步降级并明示。
- `gitkb_template`：产出 9 类模板（commit / PR / CODEOWNERS / CI / Release 说明 / 依赖更新 / Release CI / PR 标签 / 依赖检查）。
- `gitkb_generate`：归纳当前变更生成 commit message（过杂时给可直接执行的拆分命令）、PR 四段描述、四类 workflow 骨架；产物**先过校验再输出**，error 级不过只回违规与修法。
- `gitkb_feedback`：登记召回不准 / 内容过期 / 规则误判，持久化为会话事件供修订聚合。
- 客户端面板（0.16.0 起，FR-DSH-12；0.17.0 交互增强、0.18.0 可访问性与错误态完善）：DSH 左侧边栏入口 + 主面板三标签——**项目知识库**（统计、搜索 220ms 防抖、authority 过滤、条目卡片与 Markdown 原文详情；加载态可返回、自动聚焦返回按钮、进出详情恢复列表滚动，结果数量经 `role=status`/`aria-live=polite` 播报）、**反馈与观测**（本地反馈摘要 + 可观测性统计，反馈分组的「相关条目」可跨标签直达知识库详情）、**GitHub 仓库信息**（匿名只读公开元数据：星标/分叉/Issue/Release/最近提交，断网降级离线态，预发布不误标 `latest`，部分缺失/归档/刷新失败中英文提示并可重试）；GitHub 出站流式读取并超限立即取消、拒绝 3xx 重定向、失败 30s 退避；`ctx.locale` 中英、宿主托管样式（`meta.stylesheets`，支持 HMR/卸载清理）、响应式深浅色、外链仅 HTTPS 白名单且 Markdown 只生成 React 节点；Host 经 `webServer` 注册只读 `GET /api/git-dev-kb/{overview,kb/search,kb/entry,github}`（仅本机回环 + 同源 + 令牌桶限流 + 安全头）；`ui.enabled` / `ui.github` / `ui.repo` 可配置，`ui.github=false` 零出站。
- 41 条知识条目（提交/历史/本地钩子/分支命名/规则集/PR/评审/合并队列/CI/供应链/依赖更新/pnpm 可复现安装/pnpm 供应链安全/发布/npm 可信发布/标签发布流水线/npm 发布包卫生/.npmrc 加固/Git SSH 凭据治理/Git 配置分层/DSH 插件市场收录/GitHub 源码安装/行尾/忽略/大文件/反模式/代码边界/DSH 客户端面板/Web 可访问性/出站请求加固）；每条用 `authority` 区分官方规范（official）、工程实践（practice）或两者结合（mixed），official/mixed 附 `sources` 官方依据链接 + 场景导航 `kb/meta/topics.md` + 全量索引 `kb/INDEX.md` + 覆盖报告 `kb/COVERAGE.md` + 规则-设施图 `kb/RULE-GRAPH.md`。其中 `engineering/code-boundaries` 明确标注为工程实践：单文件硬上限 400 行 / 预警 300 行，按领域与职责边界拆分，`npm run boundaries:check` 自动门禁（并入 `verify`，仅带生成标记的 `lib/client.js` 精确豁免）；`engineering/dsh-client-panel` 为 official，依据 DSH 官方文档总结客户端面板、插槽、样式托管与只读路由规范；`engineering/web-accessibility`（official）依据 WAI-ARIA APG 与 WCAG 2.2 总结键盘/焦点/动态播报规范；`security/outbound-fetch-hardening`（mixed）总结插件出站白名单、流式上限与失败退避；`release/github-source-install`（mixed）总结 GitHub 源码安装的 SSH over 443、Git `insteadOf` 重写、主机指纹与 pnpm Git 拉取/`allowBuilds` 规范；`release/npm-package-hygiene`（official）总结 package.json 元数据、`files` 白名单与生命周期脚本；`security/npmrc-hardening`（mixed）区分 npm 与 pnpm 的 `.npmrc` 凭据/变量展开边界；`security/git-ssh-credentials` 与 `hygiene/git-config-scopes`（official）总结 SSH/PAT/deploy key 治理及 Git 配置分层。
- 团队层 `kb/team/**` 同 id 覆盖内置条目，安装后增删改即时生效，无需重建索引。
- 技能 `git-dev-kb`（description 收窄触发面，按意图走最小调用路径：纯知识问答只检索；生成物未手工改动不重复 `gitkb_check`）+ `/gitkb-check|search|read|scan|branch|commit|pr|audit|observability|status` 共 10 条命令 + 硬规则提示段。
- 仓库配置 `.dsh/git-dev-kb.yml` 按**会话工作目录**解析（桌面端进程 cwd 是应用目录，不能用它找仓库）。
- 仓库级 `.dsh/git-dev-kb.yml`：flow / type 白名单 / 分支正则 / 规则开关与 severity / 门禁参数（解析失败降级，不阻断）。
- 多团队配置：用户级 `~/.dsh/git-dev-kb.yml` 的 `default` + `profiles[]`（remote 子串 / 路径前缀匹配），合并序 builtin→user→profile→repo，`/gitkb-status` 显示来源链。
- 分支名生成：`/gitkb-branch <type> <ABC-123|1.4.0> [slug]` 按 flow 产出合规名，同名自动顺延并附 `git switch -c`。
- 发布可追溯：`npm run changelog:rules -- --since <上一版>` 生成受影响 rule_id 与迁移提示，`--check` 防漏标。
- 自定义规则：`.dsh/git-dev-kb.yml` 的 `custom.rules[]` 声明 `X-001…X-999`（正则 + 固定字段，不执行脚本）；坏规则逐条跳过，规则随 check 与门禁生效。
- 宿主前向兼容：`engines.dsh` 与宿主 peer **不设版本上界**；peer 用显式 `||` 预发布分支覆盖已验证宿主元组（node-semver 同元组预发布规则），挂载期探测 11 项能力（含 `webServer`），缺失面只降级，`/gitkb-status` 显示 `host=… caps=…`。
- 真实宿主冒烟：`npm run host:smoke` 用临时 profile 安装并断言单挂载层、版本一致，并用独立进程验证安装副本 8 工具 16 个分支输出均为无损 JSON（防宿主 `INVALID_TOOL_OUTPUT`），结束自动清理；无 dsh 时显式 SKIP。
- 可选提交门禁（默认关闭，fail-open）：支持按命令类型 `gate.targets` 开关；违规走官方 `ask` 委托宿主审批。
- 设置表单：可调参数 `.volatile()` 投影到宿主设置页，保存即生效（revision 乐观锁由宿主执行）。
- 输入与链接边界：超长 query（>1000 字符）、校验正文（>512 KiB）、反馈说明（>500 字）返回 `GITKB_4003`（计入 `invalidArgs` 且不落原文）；配置 / `.git` / `.github/workflows` 若为符号链接或真实路径越界则拒绝或跳过，不读取仓库外文件。
- 本地可观测性（0.10.0 起，NFR-OBS-01/02/03）：脱敏本地日志（检索关键词/命中条目 ID/校验结论/门禁决策/异常）与按日统计（检索次数、空命中 `emptySearches`、校验通过率、stale 命中占比、高频违规、降级/非法参数 `invalidArgs` 次数）仅写用户目录 `~/.dsh/git-dev-kb/observability/`，默认留存 30 天（`observability.retentionDays` 1–365 可配）；`/gitkb-observability [status|stats|clean]`、`npm run obs:report`、`npm run obs:clear` 查看/清理；`observability.enabled=false` 时不写任何本地数据并清理已有数据（零本地持久化）；默认不上报、不联网。
- 最小权限：清单白名单四项——`filesystem-read`（只读仓库/模板）、受限 `plugin-data-write`（仅上述用户目录可观测数据）、`network-local`（仅本机回环 + 同源 GET `/api/git-dev-kb` 只读路由）、`network-outbound`（仅匿名只读 GET `api.github.com` 公共元数据，不携带任何凭证，`ui.github=false` 可关闭）；不写仓库、不写宿主配置、不读凭证。
- 需求追溯：`docs/01-需求/需求追溯矩阵.md`，`npm run docs:trace` 强制每条 `FR-*` 有归属。

## 安装

兼容 DSH `0.2.2-rc.1` 及以后版本（`engines.dsh` = `>=0.2.2-rc.1`，**只设下限、无上界**；peer 通过显式 `||` 分支覆盖已验证预发布宿主，稳定版永远开放；已对桌面宿主 `0.3.0-rc.3` 验证；`npm run install:check` 按 node-semver 严格规则断言 peer 与未来 `1.0.0` / `2.0.0` 仍可安装，运行期由能力探测逐面降级）。零运行时依赖、离线可用。

```bash
# CLI：转发到 pnpm，在 profile 目录安装并自动追加进 bundles
dsh plugin --profile web add dsh-plugin-git-dev-kb
```

桌面端（Desktop）三种路径任选：

```bash
# 1) 已发布到 npm 后，按包名加入桌面 profile
dsh plugin --profile desktop add dsh-plugin-git-dev-kb

# 2) 本地源码 checkout：link 进桌面 profile（开发推荐）
dsh plugin --profile desktop add D:/Projects/TraeProjects/dsh-plugin-git-dev-kb

# 3) 直接从 GitHub 安装（需 pnpm>=10；若包执行 prepare 等构建脚本，profile 需按精确 Git 来源 allowBuilds 授权）
dsh plugin --profile desktop add github:xuanyuanchumo/dsh-plugin-git-dev-kb
```

安装后不报 `installation rejected: incompatible`、启动日志无 `skipping profile bundle "dsh-plugin-git-dev-kb"` 即为挂载成功。开发期临时挂载：`dsh web --patch ./cordis.patch.yml`。

**GitHub 源码安装网络排障（SSH over 443）**：若本机 `github.com:443` 的 HTTPS 出现 20–21s 超时或连接重置、而 SSH 443 可用，仅在用户级 `~/.gitconfig` 为本仓库添加重写（不要写进仓库配置或 CI；SSH 拉取公开仓库也需账号已登记公钥）：

```ini
[url "ssh://git@ssh.github.com:443/xuanyuanchumo/dsh-plugin-git-dev-kb.git"]
    insteadOf = https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb.git
    insteadOf = https://github.com/xuanyuanchumo/dsh-plugin-git-dev-kb
```

先运行 `npm run install:github:check`（只读、零外网）查看当前生效传输，再加 `--probe` 执行真实 `git ls-remote`（Git 会应用 `insteadOf`），验证与 pnpm 的 Git fetch 相同的链路；只靠 HTTPS 预检通过不能证明 pnpm 拉取成功。首次 SSH 连接请对照 GitHub 官方指纹核对主机密钥，禁止 `StrictHostKeyChecking=no`。生产/CI 优先 npm tarball 或固定到 tag/commit 的源码包；完整依据与边界见 `kb/builtin/release/github-source-install.md`。

## 配置

插件配置写在 profile 的 `cordis.patch.yml`（按 id 覆盖，升级不触碰用户配置）；仓库级规范走 `.dsh/git-dev-kb.yml`（见「开发」段示例）。插件级示例：

```yaml
# profile cordis.patch.yml —— 启用提交门禁并放宽到 warn
- id: dsh-plugin-git-dev-kb
  config:
    gate:
      enabled: true
      minSeverity: warn
    observability:
      enabled: true      # 设为 false 关闭本地日志/统计并清理已有可观测数据
      retentionDays: 30  # 1–365，按 UTC 日裁剪
    ui:
      enabled: true      # 设为 false 关闭左侧面板入口与 /api/git-dev-kb 路由（返回 503 ui_disabled）
      github: true       # 设为 false 停止匿名只读访问 api.github.com，面板显示停用态
      repo: ""           # 可选 owner/repo 或 GitHub URL；留空回退 package.json.repository
```

完整字段与默认值见 `lib/config.js` 的 Schemastery Schema 与 [详细设计](docs/03-详细设计/详细设计.md)。

## 开发

```
npm run rebuild-index   # 重建索引与规则编译产物（可复现，--touch 才刷新时间戳）
npm run verify          # rebuild + kb-coverage + kb-rules + selfcheck + lint-kb + client 漂移 + manifest + version + docs + trace + install + eol + boundaries + test + smoke + budget（16 道门）
npm run build:client    # 由 client/src/*.cjs + client/styles/panel.css 零依赖打包 lib/client.js（--check 校验不漂移）
npm run boundaries:check # 单文件行数门禁：lib/ scripts/ tests/ client/ 下手写 .js/.mjs/.cjs/.css 硬上限 400 行（>300 预警），仅带生成标记的 lib/client.js 精确豁免
npm run smoke           # 离线冒烟：假 harness 调 apply + 真实 execute + 门禁 waterfall + 工具/面板契约回归（88 项）
npm run install:check   # 桌面安装就绪门禁：兼容范围覆盖宿主 + bundle 单挂载 + peer/files 齐备
npm run install:github:check -- --probe  # GitHub 源码安装诊断：只读查看 insteadOf/ssh -G；--probe 用真实 git ls-remote 验证 pnpm 拉取链路
npm run repair:session-log -- <会话目录> [--dry-run]   # 修复 0.2.0 旧日志（见下）
npm run kb:coverage     # 重生成 builtin/team 覆盖报告与六层计数（改知识库后必跑）
npm run kb:rules        # 重生成规则-设施一致性图（改规则/检查器/doc_ref 后必跑）
npm run feedback:report # 汇总会话里的 gitkb_feedback 记录（按类型×条目计数排序）
npm run obs:report      # 查看本地可观测统计（-- --json 接看板）
npm run obs:clear       # 手动清理本地可观测日志与统计
npm run check:release
```

发布：仓库已配置 npm Trusted Publishing（GitHub OIDC）与仓库变量 `NPM_PUBLISH_ENABLED=true`；推送 `v*` 标签自动触发 `.github/workflows/release.yml`（全量门禁 + 生成 GitHub Release，附 tarball 与 `SHA256SUMS`）与 `.github/workflows/publish.yml`（npm 发布，OIDC + provenance；保留 `NPM_TK` Secret 兜底，已发布版本幂等跳过）；既有 tag 可在 Actions 手动补发。完整步骤见[发布流程](docs/06-发布/发布流程.md)（含 `0.10.0` 首次发布在 npmjs.com Staged Packages 完成 2FA 审批的记录与后续 `v*` 标签自动发布说明）。

**存量会话修复**：0.2.0 及更早版本把插件记录写成了非 ignorable 的 `git-dev-kb/*`，卸载插件后宿主会拒绝加载那些会话（`unknown to this harness and not marked ignorable`）。新版本写入已修正（`plugin:` 命名空间 + ignorable），旧日志用下面这条就地迁移（自动备份 `.bak-<时间戳>`，只改事件类型与 ignorable 标记，seq 与其余内容不变）：

```
node scripts/repair-session-log.mjs ~/.dsh/sessions --dry-run   # 先看有多少
node scripts/repair-session-log.mjs ~/.dsh/sessions             # 再执行
```

仓库级配置示例（放在目标仓库 `.dsh/git-dev-kb.yml`）：

```yaml
flow: trunk
commit:
  types: [feat, fix, docs, chore]
  subjectMax: 72
check:
  disabled: [CC-004]
  severity:
    CC-003: info
gate:
  enabled: false
  targets: [commit, branch, pr]
```

运行时零第三方依赖；`cordis` / `schemastery` / `dsh` 为宿主提供的 optional peer。
脚本与测试只 import 纯核心 + node 内置，可离线运行。

## 文档

- 文档中心（导航 + 版本矩阵 + 治理规则）：[`docs/README.md`](docs/README.md)
- 主链：需求 → 总体设计 → 详细设计 → 开发 → 测试 → 发布 → ADR
- 架构与流程：[内部架构](docs/04-开发/内部架构.md) / [贡献指南](docs/04-开发/贡献指南.md) / [发布流程](docs/06-发布/发布流程.md) / [PROVENANCE](docs/06-发布/PROVENANCE.md)

## 换行约定

仓库统一 LF；Windows 专用 `.bat/.cmd` 用 CRLF；由 `.gitattributes` 固化。UTF-8 无 BOM。

## 相关插件

- [`dsh-plugin-dev-kb`](https://github.com/xuanyuanchumo/dsh-plugin-dev-kb)：DSH 官方插件开发知识库（本插件的规范参考来源）。
- 更多社区插件见 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)（`dsh-plugin` topic）；本项目收录 PR：[#23649](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/23649)，投稿规范已沉淀为知识条目 `release/dsh-plugin-marketplace`。

## AI 生成声明

本插件的知识库条目、规则与部分文档由 AI 辅助生成，并经人工对照 Git / GitHub / npm / Standard / awesome-dsh-plugin 官方来源逐条溯源（每条用 `authority` 标注 `official` / `practice` / `mixed`；official 与 mixed 条目的 `sources` 附官方 URL，复核日期见 `last_reviewed`）；代码与门禁经离线冒烟与 CI 双平台验证。内容仅供工程参考，关键决策请以官方文档与团队规范为准。

## 许可

MIT（见 LICENSE）。第三方参考见 NOTICE。
