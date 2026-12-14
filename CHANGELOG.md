# Changelog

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
