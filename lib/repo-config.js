/**
 * 仓库/用户配置门面（需求 FR-CF-01 / FR-CF-02 / FR-EDGE-03）。
 * 领域拆分在 lib/repo-config/：
 *   - schema.js：Schema 归一化与自定义规则编译（纯函数）
 *   - load.js：仓库配置读取边界与加载（拒绝符号链接/越界/超大文件）
 *   - user.js：用户 Profile、匹配与 origin URL 读取
 *   - effective.js：分层生效配置、规则参数合并与 severity/disabled 应用
 * 本门面保留既有公共导出，外部调用方无需感知内部拆分。
 * @module lib/repo-config
 */

export { CONFIG_CANDIDATES, MAX_CONFIG_BYTES } from './repo-config/schema.js'
export { loadRepoConfig } from './repo-config/load.js'
export {
  USER_CONFIG_CANDIDATES, loadUserProfiles, matchProfiles, readOriginUrl,
} from './repo-config/user.js'
export {
  deepMerge, loadEffectiveConfig, describeConfigLayers, mergeRules, applyCheckConfig,
} from './repo-config/effective.js'
