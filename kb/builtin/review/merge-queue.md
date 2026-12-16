---
id: review/merge-queue
title: 合并队列：FIFO 集成与 merge_group 检查
type: rule
flow: [github-flow, trunk]
stage: [merge, ci]
tool: [git, gh]
ci_platform: [github]
priority: P1
version: 1.0.0
last_reviewed: 2026-12-03
owner: devops-team
authority: official
sources: [https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue]
tags: [merge-queue, merge_group, 主干健康]
rule_refs: [BR-004]
deprecated_by: null
applies_when: 主干合并频繁、需要保证合并后主干始终通过检查时
---

## 规则

开启 Require merge queue 后，PR 按**先进先出**入队；GitHub 生成 `main/pr-N` 临时分支，把「目标分支最新代码 + 队列中在它之前的改动」合成一个 `merge_group` 再跑必需检查，全部通过才落到主干。CI 必须同时监听 `merge_group` 事件，否则队列永远等不到检查。检查失败或超时的 PR 会被自动移出队列，不影响后面的 PR。build concurrency 控制并发构建数（1–100），按 CI 容量设置。

## 正例

```yaml
on:
  pull_request:
  merge_group:
```

## 反例

```yaml
on: pull_request   # 只监听 PR，开了合并队列也不会触发
```

## 判定方法

分支保护页确认 Require merge queue 与必需检查；`gh run list --event merge_group` 查看队列构建。合并顺序与移出原因可在 PR timeline 与队列界面核对。
