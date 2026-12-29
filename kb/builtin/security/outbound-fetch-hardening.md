---
id: security/outbound-fetch-hardening
title: 插件出站请求加固：白名单、超时、流式体积上限与失败退避
type: rule
flow: [any]
stage: [review, ci]
tool: [npm, github]
ci_platform: [github-actions]
priority: P1
version: 1.0.0
last_reviewed: 2026-12-29
owner: devops-team
authority: mixed
sources: [https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html, https://nodejs.org/api/globals.html, https://developer.mozilla.org/en-US/docs/Web/API/AbortController, https://developer.mozilla.org/en-US/docs/Web/API/Response/body]
tags: [security, ssrf, fetch, timeout, backoff, node, dsh, web-server]
rule_refs: [WF-001]
deprecated_by: null
applies_when: 插件在宿主进程内向第三方 HTTP API 发起只读或可选出站请求时
---

## 规则

**标准依据（OWASP SSRF Prevention、WHATWG/Node fetch、MDN AbortController / Response.body）**：

1. **URL 固定白名单**：目标协议/域名/路径由常量或配置白名单校验，绝不拼接用户输入；仅 HTTPS；设置 `redirect: 'manual'` 并显式拦截全部 3xx，校验最终 `res.url` 主机，防止第三方重定向把请求带到非白名单地址（SSRF / 凭证外带）。
2. **最短生命周期与超时**：每次拉取绑定独立 `AbortController` + 带 `unref()` 的超时定时器；插件卸载/热更新时中止全部在途请求并清空缓存；不使用常驻轮询定时器，改用 TTL + 惰性刷新。
3. **双重体积上限**：先看 `Content-Length`，声明值超限直接拒读；再对 `res.body` 流式累计字节，超过上限立即 `reader.cancel()` 并返回 `response_too_large`。不能依赖“读完 `res.text()` 再量长度”，否则无长度超大响应会占满宿主内存。
4. **错误分类与 fail-soft**：可区分的错误码覆盖不可达、超时、限流（403/429 且 `x-ratelimit-remaining: 0`）、404、其他 HTTP、意外重定向、响应过大、坏 JSON；有旧快照时返回 stale 缓存并带错误，无缓存返回 `available:false` 的结构化结果，不把异常抛到宿主事件循环。
5. **缓存、合并与退避**：TTL 缓存 + ETag/`If-None-Match`（304 复用缓存）；并发调用合并为单个 inflight；显式刷新受最小间隔节流；失败后进入短退避（如 30 秒），退避期内的普通请求直接返回上次失败/陈旧快照，避免离线或限流时每次面板刷新都外呼；显式刷新可绕过失败退避但仍受刷新节流约束。
6. **匿名最小权限**：只读 GET、不带 Cookie/Authorization/本地凭证；仅在清单声明 `network-outbound` 并写清目标域名、匿名与可关闭开关；关闭开关为真时在发起任何请求前短路返回（零出站）。

**团队实践（本插件，非标准强制）**：

- GitHub 客户端：6 秒超时、256 KiB 流式上限、10 分钟 TTL、15 秒强刷节流、30 秒失败退避、ETag/304、并发合并、8 类错误分类与 `dispose` 中止；DTO 字符串清洗控制字符并截断长度，外链仅 HTTPS + GitHub 域名白名单。
- 单测通过注入 `fetchImpl` 与可控时钟固定行为：流式超限会 `cancel()`、3xx 拒绝、失败退避期不重复调用、过期后自动重试、`dispose` 中止在途请求。

## 正例

```js
const ctrl = new AbortController()
const timer = setTimeout(() => ctrl.abort(), 6000); timer.unref?.()
const res = await fetchImpl(url, { method: 'GET', headers, signal: ctrl.signal, redirect: 'manual' })
if (res.status >= 300 && res.status < 400) throw makeError('unexpected_redirect')
const reader = res.body.getReader()
let total = 0
for (;;) {
  const { done, value } = await reader.read()
  if (done) break
  total += value.byteLength
  if (total > maxBytes) { await reader.cancel(); throw makeError('response_too_large') }
}
```

## 反例

- 使用 `redirect: 'follow'` 后才检查 `res.url`，重定向目标已被真实访问；或直接 `fetch(userProvidedUrl)`。
- `await res.text()` 之后才比较字节数，超大 chunked 响应先把内存吃满。
- 请求失败不缓存失败状态，离线时每次 UI 轮询/刷新都重新等待 6 秒超时并打满出站。
- 定时器没有 `unref()`/清理，插件卸载后仍触发回调；`dispose` 未 abort 在途请求。

## 判定方法

1. 审查出站模块：URL 是否完全来自白名单、`redirect` 模式、`res.url` 主机校验、超时与 abort、异常分类是否穷尽。
2. 检查响应读取路径是否存在流式累计 + 超限 `cancel()`，`Content-Length` 是否前置判断。
3. 单测覆盖：模拟无长度超限流、3xx/异主机响应、失败退避期内不新增调用、退避过期后恢复拉取、`dispose` 中止并清理缓存。
4. 清单权限 `network-outbound` 的理由是否包含域名、匿名只读与关闭开关；关闭配置下断言零 fetch 调用。
