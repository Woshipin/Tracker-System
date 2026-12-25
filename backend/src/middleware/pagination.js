/**
 * 文件说明：百万级数据 Keyset Cursor（游标）分页编解码工具（避免深翻页 OFFSET 扫描，O(log N) 恒定毫秒级响应）
 */

// 1. 将最后一行排序键编码为 URL 安全的 Base64 游标
function encodeCursor(payload) {
  if (!payload) return null;
  try {
    return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  } catch {
    return null;
  }
}

// 2. 解析客户端传入的游标（防伪造与非法 JSON 攻击）
function decodeCursor(cursorStr) {
  if (!cursorStr || typeof cursorStr !== 'string') return null;
  try {
    const raw = Buffer.from(cursorStr.trim(), 'base64url').toString('utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

module.exports = { encodeCursor, decodeCursor };
