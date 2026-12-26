/**
 * 插件输入资源边界（工具与命令共用）：宿主不保证按 JSON Schema 校验入参，
 * 超大输入会在正则/YAML/分词阶段放大 CPU 与内存开销，因此统一在入口拒绝。
 * @module lib/input-limits
 */

/** 检索 query 最大字符数（正常关键词/问句远低于此值）。 */
export const MAX_QUERY_CHARS = 1000
/** 待校验文本最大 UTF-8 字节数（workflow/PR 正文等）。 */
export const MAX_CHECK_CONTENT_BYTES = 512 * 1024
/** 反馈补充说明最大字符数（与事件落盘截断口径一致）。 */
export const MAX_FEEDBACK_NOTE_CHARS = 500

export function byteLength(text) {
  return Buffer.byteLength(String(text ?? ''), 'utf8')
}
