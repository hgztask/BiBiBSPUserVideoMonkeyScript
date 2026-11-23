/**
 * 弹幕元数据（DmWebViewReply）protobuf 解析
 *
 * 接口 x/v2/dm/web/view 返回二进制 protobuf，其中字段 1 为弹幕开放状态：
 * 0 开放弹幕，1 禁止弹幕（页面显示“UP主已关闭弹幕”）。
 * 这里只读取该字段，其余字段按 protobuf wire type 跳过。
 */

/** 弹幕元数据中的开放状态 */
export interface DanmakuViewMeta {
    /** 0 开放弹幕，1 禁止弹幕 */
    state: number
}

/**
 * 读取一个 varint，返回 [值, 新的偏移量]
 * 使用普通 number 累加，避免 32 位位运算在长度/计数字段上溢出
 */
const readVarint = (bytes: Uint8Array, offset: number): [number, number] => {
    let value = 0
    let shift = 0
    while (offset < bytes.length) {
        const byte = bytes[offset++]
        value += (byte & 0x7f) * 2 ** shift
        if ((byte & 0x80) === 0) return [value, offset]
        shift += 7
        if (shift > 53) throw new Error("varint 过长")
    }
    throw new Error("varint 数据不完整")
}

/**
 * 解析弹幕元数据 protobuf，只提取字段 1 state
 * @param buffer {ArrayBuffer | Uint8Array} 接口返回的二进制数据
 * @returns 解析成功返回状态对象；数据损坏或包含不支持的 wire type 时返回 null
 */
export const parseDanmakuViewMeta = (buffer: ArrayBuffer | Uint8Array): DanmakuViewMeta | null => {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
    let offset = 0
    let state = 0
    try {
        while (offset < bytes.length) {
            const [key, keyEnd] = readVarint(bytes, offset)
            offset = keyEnd
            const field = Math.floor(key / 8)
            const wireType = key & 0x07
            if (field === 1 && wireType === 0) {
                const [stateValue, valueEnd] = readVarint(bytes, offset)
                state = stateValue
                offset = valueEnd
                continue
            }
            switch (wireType) {
                case 0: {
                    // varint，读取后丢弃
                    const [, valueEnd] = readVarint(bytes, offset)
                    offset = valueEnd
                    break
                }
                case 1:
                    // 64 位定长
                    offset += 8
                    break
                case 2: {
                    // 长度分隔（字符串/嵌套消息），按长度跳过
                    const [length, lengthEnd] = readVarint(bytes, offset)
                    offset = lengthEnd + length
                    break
                }
                case 5:
                    // 32 位定长
                    offset += 4
                    break
                default:
                    // 不支持的 wire type（含已废弃的 group），按解析失败处理
                    return null
            }
            if (offset > bytes.length) return null
        }
    } catch {
        return null
    }
    return {state}
}
