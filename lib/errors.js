/**
 * 统一错误码与错误结构。所有工具异常都落到该结构，禁止抛未捕获栈。
 * @module lib/errors
 */

/** 错误码清单（与需求文档 §8.3 对齐）。 */
export const CODES = Object.freeze({
  NOT_GIT_REPO: 'GITKB_1001',
  REPO_PERMISSION: 'GITKB_1002',
  CONFIG_PARSE: 'GITKB_2001',
  RULE_CONFLICT: 'GITKB_2002',
  INDEX_CORRUPT: 'GITKB_3001',
  ENTRY_MISSING: 'GITKB_3002',
  CUSTOM_RULE_TIMEOUT: 'GITKB_4001',
  EMPTY_INPUT: 'GITKB_4002',
  INPUT_TOO_LARGE: 'GITKB_4003',
  REPO_TOO_LARGE: 'GITKB_5001',
  GATE_INTERNAL: 'GITKB_6001',
  APPROVAL_UNAVAILABLE: 'GITKB_6002',
  TOOL_DISABLED: 'GITKB_6003',
})

/**
 * 构造统一错误返回。
 * @param {string} code CODES 之一
 * @param {string} message 错误简述
 * @param {{ detail?: string, fallback?: string, degraded?: boolean }} [opts]
 */
export function makeError(code, message, opts = {}) {
  return {
    code,
    message,
    detail: opts.detail ?? '',
    severity: 'error',
    degraded: opts.degraded ?? true,
    fallback: opts.fallback ?? '',
  }
}

/** 判断一个值是否为统一错误结构。 */
export function isError(value) {
  return Boolean(value) && typeof value === 'object' && typeof value.code === 'string' && value.code.startsWith('GITKB_')
}
