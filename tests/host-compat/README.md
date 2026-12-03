# 宿主兼容性测试（占位）

本目录用于 `verify:dsh-host`：在真实 dsh 宿主（`dsh web --patch cordis.patch.yml`）中验证
工具注册、技能加载、命令执行与门禁拦截。需要安装宿主 devDependencies（见根 package.json），
不在离线 `verify` 中运行。

MVP 阶段以 `tests/unit` + `tests/contract`（零依赖）覆盖纯核心与工具契约；
宿主集成用例在接入 CI 的 dsh 环境后补齐。
