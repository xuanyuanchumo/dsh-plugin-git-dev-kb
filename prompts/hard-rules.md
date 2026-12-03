团队 Git 硬规则（生成 commit/分支/PR/workflow 时必须遵守）：
- commit 首行 `type(scope): subject`；type ∈ feat/fix/docs/style/refactor/perf/test/build/ci/chore/revert；subject ≤ 72 字符、无句末句号。
- 分支 `feature/<ISSUE>-<slug>`（slug 小写连字符 3–40）；禁止直接在 main/master/develop 开发。
- PR 标题含 type 前缀；描述必含「测试说明」「影响面」；关联 issue 或标 no-issue。
- workflow 显式最小 permissions；第三方 action 固定 SHA；配 concurrency；密钥走 secrets。
- 产出前先 gitkb_check；error 级必须修正后再输出，并标注 [kb:id@version]。
