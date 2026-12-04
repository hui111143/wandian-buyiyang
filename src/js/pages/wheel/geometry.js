/**
 * 转盘几何计算（纯函数，不碰 DOM）
 * ---------------------------------------------------------------------------
 * 绘制约定：12 点方向为 0°，扇区从 0° 起顺时针排列，
 * 第 i 个扇区覆盖 [i*seg, (i+1)*seg)，指针固定在 12 点。
 *
 * 这里的公式是「结果与指针一致」的唯一依据：
 * 先由随机数定下 index，再反推出让该扇区停在指针下的旋转角。
 */

export const DEG_PER_TURN = 360;

/** 单个扇区占多少度 */
export function segmentAngle(count) {
  if (!Number.isInteger(count) || count < 1) {
    throw new RangeError('扇区数量必须是正整数');
  }
  return DEG_PER_TURN / count;
}

/** 把任意角度归一化到 [0, 360) */
export function normalizeDeg(deg) {
  return ((deg % DEG_PER_TURN) + DEG_PER_TURN) % DEG_PER_TURN;
}

/**
 * 计算让第 index 个扇区停在指针下的最终旋转角度。
 *
 * @param {Object} options
 * @param {number} options.index        抽中的扇区下标
 * @param {number} options.count        扇区总数
 * @param {number} options.currentRotation 当前累计旋转角（度）
 * @param {number} [options.spins]      额外整圈数
 * @param {number} [options.jitterRatio] 扇区内偏移比例（0~0.35），让停点更自然
 * @param {() => number} [options.random] 随机源，默认 Math.random（只影响视觉偏移）
 * @returns {number} 最终累计旋转角（度），一定大于 currentRotation
 */
export function computeTargetRotation({
  index,
  count,
  currentRotation,
  spins = 5,
  jitterRatio = 0.3,
  random = Math.random,
}) {
  if (!Number.isInteger(index) || index < 0 || index >= count) {
    throw new RangeError('index 超出范围');
  }

  const seg = segmentAngle(count);
  const center = index * seg + seg / 2;

  // 只允许在扇区内偏移，偏移量小于半格，保证不会越到相邻扇区
  const safeRatio = Math.max(0, Math.min(0.35, jitterRatio));
  const jitter = (random() * 2 - 1) * safeRatio * seg;

  // 目标：normalize(center + jitter + rotation) === 0
  const targetMod = normalizeDeg(-(center + jitter));
  const currentMod = normalizeDeg(currentRotation);

  let delta = targetMod - currentMod;
  if (delta < 0) delta += DEG_PER_TURN;

  const extraTurns = Number.isInteger(spins) && spins > 0 ? spins : 0;
  return currentRotation + delta + extraTurns * DEG_PER_TURN;
}

/**
 * 反解：给定转盘旋转角，指针当前指向第几个扇区。
 * 用来验证「停下来的位置」和「显示的结果」是否一致。
 */
export function segmentAtPointer(rotation, count) {
  const seg = segmentAngle(count);
  const pointerOffset = normalizeDeg(-rotation);
  return Math.floor(pointerOffset / seg) % count;
}
