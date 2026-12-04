/**
 * 分享链接编解码（通用）
 * ---------------------------------------------------------------------------
 * 只负责「对象 → URL 安全字符串 → 对象」这一层，不含任何业务字段校验。
 * 业务方（如转盘页）自己校验 payload 结构，避免 core 里堆业务规则。
 *
 * 编码格式：JSON → UTF-8 → base64url（去掉 = 填充，+ / 换成 - _）
 * 这样链接里不会出现需要二次转义的字符，也不会被聊天软件截断。
 */

/** 单个参数的长度上限，超过一律视为无效，防止超长链接拖垮页面 */
export const MAX_TOKEN_LENGTH = 2000;

/**
 * @param {unknown} payload 任意可 JSON 序列化的对象
 * @returns {string|null} 失败返回 null
 */
export function encodeShare(payload) {
  try {
    const json = JSON.stringify(payload);
    if (typeof json !== 'string') return null;

    const bytes = new TextEncoder().encode(json);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }

    const token = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return token.length > MAX_TOKEN_LENGTH ? null : token;
  } catch {
    return null;
  }
}

/**
 * @param {string} token
 * @returns {unknown|null} 解不出来或格式不对时返回 null
 */
export function decodeShare(token) {
  if (typeof token !== 'string') return null;
  if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(token)) return null;

  try {
    const base64 = token.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);

    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }

    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json);
  } catch {
    return null;
  }
}
