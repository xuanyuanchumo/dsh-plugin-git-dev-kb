---
id: engineering/web-accessibility
title: Web 客户端可访问性：键盘导航、标签语义与动态状态播报
type: rule
flow: [any]
stage: [review, ci]
tool: [npm, github]
ci_platform: [github-actions]
priority: P1
version: 1.0.0
last_reviewed: 2026-12-29
owner: devops-team
authority: official
sources: [https://www.w3.org/WAI/ARIA/apg/patterns/tabs/, https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/, https://www.w3.org/TR/WCAG22/, https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/ARIA_Live_Regions]
tags: [accessibility, a11y, wcag, aria, keyboard, focus, react, panel]
rule_refs: []
deprecated_by: null
applies_when: 为 DSH 等宿主开发嵌入式 Web/React 面板、标签页、列表与异步状态提示时
---

## 规则

**官方规范（W3C WAI-ARIA APG Tabs / Keyboard Interface、WCAG 2.2、MDN Live Regions）**：

1. **标签页语义三件套**：标签栏容器 `role="tablist"`；每个标签按钮 `role="tab"`、`aria-selected`、稳定 `id` 与指向面板的 `aria-controls`；内容区 `role="tabpanel"` 并通过 `aria-labelledby` 关联当前标签。可见文案即无障碍名称，图标按钮必须有 `aria-label`。
2. **键盘交互（APG Tabs）**：Tab 键只进入当前选中的标签（`tabindex="0"`，其余标签 `tabindex="-1"`）；`ArrowLeft`/`ArrowRight` 在标签间移动并激活（自动激活模式），`Home`/`End` 跳到首尾标签；不得拦截普通 Tab/Shift+Tab 离开标签栏。切换后焦点必须落到目标标签，不能只改状态。
3. **焦点可见与可预期**：异步加载、详情替换列表等场景要提供可见的焦点落点（如自动聚焦“返回列表”按钮）；返回列表时恢复滚动位置与焦点上下文；不得设置无退出方式的焦点陷阱。无 DOM 环境（SSR/单测）访问 `document` 前先做 `typeof document === 'undefined'` 防护。
4. **动态状态播报**：结果数量、加载中、刷新失败等异步更新通过常驻 DOM 的 `role="status"` + `aria-live="polite"` 区域播报；例行提示不用 `role="alert"`（避免打断读屏）；高频输入先防抖再播报最终结果，避免逐字符轰炸。
5. **可感知与动态偏好（WCAG 2.2）**：正文对比度满足 1.4.3（普通文本至少 4.5:1），焦点指示清晰（2.4.7），状态不能只靠颜色区分（配文字徽标，1.4.1），全部功能可键盘操作（2.1.1）且有可访问名称（4.1.2）；遵守 `prefers-reduced-motion`，减少动画与过渡。
6. **样式与宿主隔离**：样式交宿主托管并使用设计令牌带 fallback；装饰性图标对读屏隐藏或提供等价文本；文案与 `aria-label` 走 i18n，随语言切换同步更新。

**工程实践（团队约定）**：面板交互测试覆盖 `ArrowLeft/Right`、`Home/End` 后的 `aria-selected` 与 `activeElement`；详情加载态也保留返回按钮并自动聚焦；跨标签直达详情先滚顶、返回恢复列表滚动位置；用真实 DOM 渲染的单元测试固定这些行为，避免只做样式快照。

## 正例

```js
// 标签栏：roving tabindex + 方向键/Home/End 移动焦点
function onKeyDown(e) {
  const i = TABS.findIndex((x) => x.id === tab)
  if (e.key === 'ArrowRight') move(TABS[(i + 1) % TABS.length].id)
  else if (e.key === 'ArrowLeft') move(TABS[(i - 1 + TABS.length) % TABS.length].id)
  else if (e.key === 'Home') move(TABS[0].id)
  else if (e.key === 'End') move(TABS[TABS.length - 1].id)
}
// 每个标签：aria-selected={selected} aria-controls={`panel-${id}`} tabIndex={selected ? 0 : -1}
// 结果区常驻：<div role="status" aria-live="polite">共 N 个命中</div>
```

## 反例

- 只有 `onClick` 的 `div` 标签，缺少 `role="tab"`、`aria-selected` 与 `aria-controls`。
- 方向键切换了选中状态但不移动焦点，键盘用户焦点仍停在旧标签。
- 为了“简洁”只给状态点颜色变化而不提供文字，或每敲一个字符就向 `aria-live` 区域写入一次。
- 异步加载时移除返回按钮，用户被困在无焦点目标的空面板；无 `document` 防护导致 SSR/单测抛错。

## 判定方法

1. 对照 WAI-ARIA APG Tabs 模式逐项检查：角色、`aria-controls`/`aria-labelledby` 对应、roving tabindex、四个方向/首尾键。
2. 纯键盘走查：Tab 进入面板 → 方向键/`Home`/`End` 切换 → 打开详情 → `Enter`/空格激活 → 返回列表，确认焦点可见且位置合理。
3. 单测断言 `activeElement`、`aria-selected`、`role="status"` 区域与加载/错误态返回按钮存在；`npm run verify` 含真实 bundle 渲染与交互测试。
4. 检查外链仍带 `rel="noopener noreferrer"`、装饰图标有 `aria-hidden`、图标按钮有本地化 `aria-label`。
