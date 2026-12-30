---
id: release/npm-package-hygiene
title: npm 发布包卫生：package.json 元数据、files 白名单与生命周期脚本
type: rule
flow: [any]
stage: [review, release]
tool: [npm, pnpm]
ci_platform: [github-actions]
priority: P1
version: 1.0.0
last_reviewed: 2026-12-30
owner: devops-team
authority: official
sources: [https://docs.npmjs.com/cli/v11/configuring-npm/package-json, https://docs.npmjs.com/cli/v11/commands/npm-publish, https://docs.npmjs.com/cli/v11/commands/npm-pack, https://docs.npmjs.com/cli/v11/using-npm/scripts]
tags: [npm, pnpm, package.json, pack, files, lifecycle, provenance, release]
rule_refs: [PKG-001, PKG-002, PKG-003, PKG-004, PKG-005, PKG-006, PKG-007, PKG-008]
deprecated_by: null
applies_when: 发布 npm/pnpm 包前审阅 package.json、打包白名单、元数据与生命周期脚本时
---

## 规则

**官方规范（npm Docs v11）**：

- `package.json` 必须是合法 JSON 对象；`name` ≤214 字符、新包小写、不得以 `.`/`_` 开头、只含 URL 安全字符，可带 `@scope/`；`version` 必须是 SemVer（`X.Y.Z[-pre][+build]`）。`license` 用 SPDX 标识或 `SEE LICENSE IN <file>`，私有包用 `UNLICENSED`。
- 发布内容：同时存在 `.gitignore` 与 `.npmignore` 时**只使用 `.npmignore`**，`.gitignore` 被忽略；`files` 是白名单（目录递归且仍受忽略规则约束），未列入 `files` 时默认打包目录内几乎全部文件；`package.json`、`README*`、`LICENSE*`、`main` 等总是包含；**符号链接永远不会被打包**。发布前用 `npm pack --dry-run`（可加 `--json`）核对实际文件清单。
- 生命周期顺序：`npm publish` 为 `prepublishOnly → prepack → prepare → postpack → publish → postpublish`；`npm pack` 为 `prepack → prepare → postpack`；`prepare` 还会在本地 `npm install` 及 Git 依赖安装时运行（安装 Git 包会先装其 dependencies+devDependencies 再执行 `prepare`）。`preinstall/install/postinstall` 在消费者安装时运行；官方建议除原生模块编译外几乎不应显式写 `install/preinstall`；`prepublish` 已弃用且会在 `npm install/ci` 运行。
- `repository.url` 应指向真实源码仓库（Trusted Publishing/provenance 要求与 GitHub 仓库精确匹配）；`publishConfig` 可声明发布期 `access`/`registry`。已发布的 `name@version` 永不复用。

## 正例

```json
{
  "name": "@scope/example",
  "version": "1.2.0",
  "license": "MIT",
  "repository": { "type": "git", "url": "git+https://github.com/owner/repo.git" },
  "files": ["lib", "client", "README.md"],
  "scripts": { "prepare": "node scripts/build.mjs", "prepublishOnly": "npm test" },
  "publishConfig": { "access": "public", "registry": "https://registry.npmjs.org/" }
}
```

## 反例

- 不写 `files`、同时提交 `.npmignore` 与 `.gitignore` 却以为 `.gitignore` 仍生效，导致源码/测试/临时文件进入 tarball。
- 在包根放 `postinstall: "curl ... | sh"` 或保留已弃用的 `prepublish` 做发布逻辑。
- 用 `npm publish --dry-run` 代替 `npm pack --dry-run` 核对文件清单，或依赖符号链接携带资产。

## 判定方法

发布前执行 `npm pack --dry-run --json` 核对文件数与体积；`gitkb_check target=package` 校验 PKG-001~008（JSON/名称/SemVer/files/安装期脚本/prepublish/repository/license）；`gitkb_audit` 对存在 `package.json` 的仓库复用同一规则集；CI 将 `npm pack --dry-run` 纳入发布门禁。
