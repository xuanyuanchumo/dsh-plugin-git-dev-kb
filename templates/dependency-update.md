# 依赖更新：name old → new

<!-- 官方依据：https://docs.github.com/en/code-security/dependabot/dependabot-version-updates/about-dependabot-version-updates -->
<!-- 每个依赖更新单独成 PR；标题用 chore(deps) 前缀，便于聚合与回滚。 -->

## 更新内容

- 依赖：`name` `old` → `new`（direct / transitive）
- 类型：patch / minor / major / security
- 上游变更日志：URL

## 风险评估

<!-- major 或 security 必填：破坏性 API、运行时行为变化、已知 CVE 编号。 -->

- 破坏性变更：无 / 列出
- 安全公告：无 / GHSA-xxxx

## 验证

- [ ] 锁文件已同步（npm ci / 等价命令可复现安装）
- [ ] 全量测试通过
- [ ] 构建产物冒烟通过

## 回滚

<!-- 还原版本号 + 锁文件即可；注明是否需要清缓存。 -->

Closes #<issue>
