/**
 * 受支持的校验目标：工具 schema、斜杠命令、自定义规则包共用这一份清单。
 * 新增目标必须先在此登记，再在 lib/check 落地（规则图会校验两侧一致）。
 * @module lib/targets
 */

export const TARGETS = ['commit', 'branch', 'pr', 'workflow', 'secret', 'gitattributes', 'codeowners', 'package', 'npmrc']
