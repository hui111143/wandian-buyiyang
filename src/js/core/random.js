/**
 * 随机数工具
 * ---------------------------------------------------------------------------
 * 用 Web Crypto 取随机整数，避免 Math.random 在部分引擎里的低质量分布。
 * 采用拒绝采样消除取模偏差：每个选项被选中的概率严格相等。
 */

const UINT32_RANGE = 0x100000000;

/**
 * 返回 [0, maxExclusive) 之间的随机整数。
 * @param {number} maxExclusive 上限（不含），必须是正整数且不超过 2^32
 */
export function randomInt(maxExclusive) {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
    throw new RangeError('randomInt 的上限必须是正整数');
  }
  if (maxExclusive > UINT32_RANGE) {
    throw new RangeError('randomInt 的上限不能超过 2^32');
  }
  if (maxExclusive === 1) return 0;

  const cryptoObj = globalThis.crypto;

  // 极老的浏览器可能没有 Web Crypto，退回 Math.random（仅作兜底）
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    return Math.floor(Math.random() * maxExclusive);
  }

  const buffer = new Uint32Array(1);
  // 拒绝落在不能整除的尾部区间，保证每个值概率完全一致
  const limit = UINT32_RANGE - (UINT32_RANGE % maxExclusive);
  for (;;) {
    cryptoObj.getRandomValues(buffer);
    if (buffer[0] < limit) return buffer[0] % maxExclusive;
  }
}

/**
 * 从数组里随机取一项。
 * @template T
 * @param {readonly T[]} list
 * @returns {T|undefined}
 */
export function pickOne(list) {
  if (!Array.isArray(list) || list.length === 0) return undefined;
  return list[randomInt(list.length)];
}
