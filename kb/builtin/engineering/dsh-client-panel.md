---
id: engineering/dsh-client-panel
title: DSH 插件客户端面板：插槽注册、模块加载、样式托管与只读路由
type: rule
flow: [any]
stage: [review, ci]
tool: [npm, github]
ci_platform: [github-actions]
priority: P1
version: 1.2.0
last_reviewed: 2026-12-29
owner: devops-team
authority: official
sources: [https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/client-modules.zh.md, https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/slots.zh.md, https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/web-server.zh.md, https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/defensive-patterns/remote-and-api.zh.md]
tags: [dsh, client, plugin, slots, sidebar, react, web-server, 只读路由, 面板]
rule_refs: [WF-001]
deprecated_by: null
applies_when: 为 DSH 插件增加浏览器端界面、左侧边栏入口、主面板，或通过宿主 webServer 暴露只读 HTTP 接口时
---

## 规则

**官方规范（DSH 官方文档：client-modules / slots / web-server / remote-and-api）**：

1. **清单与打包**：`package.json` 用 `dsh.client`（`platform: "web"`、`inject` 声明客户端服务依赖）声明浏览器端，`exports["./client"]` 指向客户端 bundle；`dsh-plugin.json` 在 `facets.client` 声明 `entry` 与 `platforms: ["web"]`，并在 `x-components.slots` 列出占用插槽。
2. **bundle 由宿主模块加载器装载**：入口用 `window.__ModuleLoader__.load({ id, factory, meta })`，依赖（如 `react`）经 `factory(require)` 获取；样式放进 `meta.stylesheets` 交宿主安装/热替换，禁止操作 `document.head` 或手写 `<style>`。
3. **插槽注册与清理**：左侧入口注册 `sidebar.panellist`（唯一 `id`/`label`/`order`，次参为图标组件），主面板注册 `main`（`key` 与组件）；均包在 `ctx.slots.inject(name, fn)` 中，卸载/HMR 时按逆序幂等调用 disposer。
4. **客户端 locale**：用 `ctx.locale.register(namespace, { zh, en })` + `bind` 注册与订阅文案，`getSnapshot()?.active` 判断语言；不可用时回退内置中英文，不阻塞挂载。
5. **Host 路由最小暴露**：经 `getService(ctx, 'webServer')` 安全获取服务并 `register({ kind: 'prefix', path: '/api/<plugin>', auth, handler })`；只读接口仅允许 GET，`auth: 'anonymous'` 必须叠加自守卫（回环 peer、本机 Host、同源 Origin、令牌桶限流、`Cache-Control: no-store`、`X-Content-Type-Options: nosniff`、CSP、`X-Frame-Options: DENY`），统一 `{ ok, data | error: { code, message } }` 信封；`webServer` 缺失只降级记录，不影响核心工具。**可选服务生命周期**：`webServer` 不写进顶层 `inject`，也不能只在 `apply` 用 `ctx.get` 探测一次（未激活时为 `undefined` 会漏挂）；用 `ctx.inject(['webServer'], …)` 可选子 fiber，服务激活/重建时挂载，消失或卸载时注销并中止在途请求。
6. **远程与出站边界**：第三方网络访问默认关闭或匿名只读、不携带凭证、仅 HTTPS 域名白名单，具备超时、响应体积上限、缓存、错误分类、离线 fail-soft 与 `dispose` 中止在途请求；拒绝重定向与失败退避见 `security/outbound-fetch-hardening`；匿名路由不得暴露远程会话或 LiveShare。
7. **权限与实现一致**：本地只读路由与出站只读在 `permissions` 分别声明 `network-local` / `network-outbound` 并写最小理由（路径/域名、同源/回环、GET、无凭证、可关闭），不申请凭证权限。

**工程实践（非官方强制）**：客户端源码按 CJS 小模块组织（`client/src/*.cjs`），由零依赖 `scripts/build-client.mjs` 打包为 `lib/client.js`，`--check` 防漂移并纳入 `verify`；Markdown 只生成 React 节点（禁 `dangerouslySetInnerHTML`）；外链仅 `safeExternalUrl` 的 HTTPS 且带 `rel="noopener noreferrer"`；`ui.enabled`/`ui.github` 可独立关闭；无宿主服务时静默 noop。

## 正例

```js
// 入口：插槽注册 + 逆序释放
const disposers = []
disposers.push(ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(
  { name: 'sidebar.panellist', id: 'git-dev-kb', label: () => i18n.t('app.title'), order: 63 }, SidebarIcon)))
disposers.push(ctx.slots.inject('main', () => ctx.slots.register(
  { name: 'main', key: 'git-dev-kb' }, App)))
return () => disposers.reverse().forEach((off) => off?.())

// 样式交给宿主托管（禁止 document.head）
window.__ModuleLoader__.load({
  id: 'dsh-plugin-git-dev-kb',
  factory(require) { const React = require('react'); return client.createClient(React) },
  meta: () => ({ stylesheets: { 'src/client/ui.ts': { text: () => PANEL_CSS } } }),
})
```

## 反例

- 客户端直接操作 `document.head` 插入 `<style>`，导致样式泄漏、卸载残留与 HMR 失效。
- 注册插槽后不保存 disposer，插件禁用或热更新后留下僵尸入口与重复面板。
- 面板写接口用 `auth: 'none'` 且不做同源/回环校验，或把 GitHub token 放进浏览器请求。
- 用 `dangerouslySetInnerHTML` 渲染 Markdown，或把 `javascript:` 写入 `<a href>`；手改 bundle 导致源码漂移。
- 出站请求无超时/体积上限/缓存/错误分类，失败时面板白屏而非降级离线态。

## 判定方法

1. `node scripts/validate-manifest.mjs`：校验客户端 facets/bundle/插槽/路由与权限理由。
2. `npm run verify`（含 `build-client --check`）：产物与源码一致且全门禁通过。
3. 单测 `tests/unit/{client-modules,client-ui-render,web-api,web-mount}.test.mjs`：覆盖 i18n、安全链接、Markdown 解析、API 客户端、插槽清理、只读路由守卫与可选 `webServer` 子 fiber 生命周期。
4. 真机：临时 profile 安装后启动 DSH Web，确认左侧入口、三标签、`/api/git-dev-kb/overview` 200 且控制台无错；详情无 frontmatter；缺 `webServer` 时核心工具正常。
