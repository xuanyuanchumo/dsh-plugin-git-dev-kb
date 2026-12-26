/**
 * Zstandard 帧切分（无第三方依赖）。
 *
 * 宿主会话日志可能由多个拼接的 zstd 帧组成，而 Node 的同步/流式解码对拼接帧支持有限；
 * 按帧头逐块切分后逐帧解码，单帧损坏可跳过而不拖垮整份日志。
 * 从 scripts/repair-session-log.mjs 提取到 lib，供修复脚本与反馈聚合/客户端面板共用。
 * @module lib/feedback/zstd
 */

/**
 * 按 zstd 帧结构切分拼接帧容器，不依赖流式解码。
 * 末尾不完整/非法片段作为 tail 原样保留，避免把「撕裂尾帧」当成损坏。
 * @param {Buffer} buf - 整个日志文件内容。
 * @returns {{ frames: {start: number, end: number, skippable?: boolean}[], tailStart: number }}
 */
export function splitZstdFrames(buf) {
  const frames = []
  let off = 0
  while (off + 4 <= buf.length) {
    const magic = buf.readUInt32LE(off)
    if (magic === 0xfd2fb528) {
      let p = off + 4
      const descriptor = buf[p++]
      const fcsFlag = descriptor >> 6
      const singleSegment = (descriptor >> 5) & 1
      const hasChecksum = (descriptor >> 2) & 1
      const dictFlag = descriptor & 3
      if (!singleSegment) p += 1
      p += [0, 1, 2, 4][dictFlag]
      p += [singleSegment ? 1 : 0, 2, 4, 8][fcsFlag]
      // 逐块前进：3 字节块头（last/type/size），RLE 块只占 1 字节数据。
      for (;;) {
        if (p + 3 > buf.length) return { frames, tailStart: off }
        const header = buf[p] | (buf[p + 1] << 8) | (buf[p + 2] << 16)
        p += 3
        const last = header & 1
        const type = (header >> 1) & 3
        const size = header >> 3
        p += type === 1 ? 1 : size
        if (p > buf.length) return { frames, tailStart: off }
        if (last) break
      }
      if (hasChecksum) p += 4
      if (p > buf.length) return { frames, tailStart: off }
      frames.push({ start: off, end: p })
      off = p
    } else if ((magic & 0xffffff00) === 0x184d2a00) {
      // 可跳过帧（skippable frame）：8 字节头 + 负载长度。
      if (off + 8 > buf.length) return { frames, tailStart: off }
      const size = buf.readUInt32LE(off + 4)
      const next = off + 8 + size
      if (next > buf.length) return { frames, tailStart: off }
      frames.push({ start: off, end: next, skippable: true })
      off = next
    } else {
      return { frames, tailStart: off }
    }
  }
  return { frames, tailStart: off }
}
