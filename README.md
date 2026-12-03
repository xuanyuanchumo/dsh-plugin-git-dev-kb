# dsh-plugin-git-dev-kb

团队 Git/GitHub 工程规范知识库 + 只读前置校验 + 可选提交门禁。DSH（DeepSeek Harness / Cordis）内容型插件，**离线、零运行时依赖、可溯源**。

## 能力

- `gitkb_repo_scan`：只读识别仓库 flow 与目标分支。
- `gitkb_search`：本地打分检索规范条目，结果带 `[kb:id@version]` 溯源。
- `gitkb_check`：对 commit / branch / pr / workflow / secret / .gitattributes / CODEOWNERS 做前置校验。
- `gitkb_audit`：整仓盘点规范设施（行尾策略、属主、CI、许可证、变更日志），输出 0–100 评分与定位。
- `gitkb_template`：产出 commit / PR / CODEOWNERS / workflow 模板。
- 21 条知识条目（提交/历史/分支/PR/评审/合并队列/CI/供应链/发布/行尾/忽略/大文件）+ 场景导航 `kb/meta/topics.md` + 全量索引 `kb/INDEX.md`。
- 技能 `git-dev-kb` + `/gitkb-check|search|scan|audit` 命令 + 硬规则提示段。
- 可选提交门禁（默认关闭，fail-open）。

## 安装

```
dsh plugin add dsh-plugin-git-dev-kb
```

或本地挂载：`dsh web --patch ./cordis.patch.yml`。

## 开发

```
npm run kb:rebuild   # 重建索引与规则编译产物（可复现，--touch 才刷新时间戳）
npm run verify       # rebuild + selfcheck + lint-kb + validate-manifest + verify-eol + test + measure-schemas
npm run check:release
```

运行时零第三方依赖；`cordis` / `schemastery` / `dsh` 为宿主提供的 optional peer。
脚本与测试只 import 纯核心 + node 内置，可离线运行。

## 文档

- 文档中心（导航 + 版本矩阵 + 治理规则）：[`docs/README.md`](docs/README.md)
- 主链：需求 → 总体设计 → 详细设计 → 开发 → 测试 → 发布 → ADR
- 架构与流程：[内部架构](docs/04-开发/内部架构.md) / [贡献指南](docs/04-开发/贡献指南.md) / [发布流程](docs/06-发布/发布流程.md) / [PROVENANCE](docs/06-发布/PROVENANCE.md)

## 换行约定

仓库统一 LF；Windows 专用 `.bat/.cmd` 用 CRLF；由 `.gitattributes` 固化。UTF-8 无 BOM。

## 许可

MIT（见 LICENSE）。第三方参考见 NOTICE。
