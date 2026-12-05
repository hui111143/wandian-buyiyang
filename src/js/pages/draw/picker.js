/**
 * 抽签的纯逻辑：名单解析、洗牌、抽取、分组
 * ---------------------------------------------------------------------------
 * 不碰 DOM、不碰存储，随机源可注入，方便单元测试复现。
 *
 * 随机源约定：`random(n)` 返回 [0, n) 的整数，默认用 core/random.js 的
 * randomInt（Web Crypto + 拒绝采样），不使用 Math.random。
 */

import { randomInt } from '../../core/random.js';

/** 名单条数上限 */
export const MAX_ITEMS = 100;
/** 单条名字的最大字数，超出整条丢弃（不截断，避免名字被砍半） */
export const MAX_NAME_LENGTH = 30;
/** 分组上限 */
export const MAX_GROUPS = 10;

/**
 * 解析多行文本为名单。
 *
 * 规则：按行切分 → 去首尾空白 → 丢空行 → 去重（保留首次出现）→ 丢超长条目 → 截到上限。
 *
 * @param {string} text
 * @returns {{ items: string[], stats: { total: number, kept: number, duplicate: number, tooLong: number, overflow: number } }}
 */
export function parseNames(text) {
  const source = typeof text === 'string' ? text : '';
  const rawLines = source.split(/\r?\n/);

  const seen = new Set();
  const items = [];
  const stats = { total: 0, kept: 0, duplicate: 0, tooLong: 0, overflow: 0 };

  for (const line of rawLines) {
    const value = line.trim();
    if (!value) continue;
    stats.total += 1;

    if ([...value].length > MAX_NAME_LENGTH) {
      stats.tooLong += 1;
      continue;
    }
    if (seen.has(value)) {
      stats.duplicate += 1;
      continue;
    }
    if (items.length >= MAX_ITEMS) {
      stats.overflow += 1;
      continue;
    }

    seen.add(value);
    items.push(value);
  }

  stats.kept = items.length;
  return { items, stats };
}

/**
 * Fisher-Yates 洗牌，返回新数组，不修改入参。
 * @param {readonly string[]} list
 * @param {{random?: (n:number)=>number}} options
 * @returns {string[]}
 */
export function shuffle(list, options = {}) {
  const random = typeof options.random === 'function' ? options.random : randomInt;
  const result = Array.isArray(list) ? [...list] : [];

  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = random(i + 1);
    const temp = result[i];
    result[i] = result[j];
    result[j] = temp;
  }

  return result;
}

/**
 * 从数组里随机取一条（可重复抽取）。
 * @param {readonly string[]} list
 * @param {{random?: (n:number)=>number}} options
 * @returns {string|null}
 */
export function pickOne(list, options = {}) {
  if (!Array.isArray(list) || list.length === 0) return null;
  const random = typeof options.random === 'function' ? options.random : randomInt;
  return list[random(list.length)];
}

/**
 * 从「还没抽过」的条目里随机取一条。
 * @param {readonly string[]} items 完整名单
 * @param {readonly string[]} drawn 已抽过的条目
 * @param {{random?: (n:number)=>number}} options
 * @returns {string|null} 全部抽完时返回 null
 */
export function pickUnique(items, drawn, options = {}) {
  if (!Array.isArray(items) || items.length === 0) return null;

  const drawnSet = new Set(Array.isArray(drawn) ? drawn : []);
  const pool = items.filter((item) => !drawnSet.has(item));
  if (pool.length === 0) return null;

  const random = typeof options.random === 'function' ? options.random : randomInt;
  return pool[random(pool.length)];
}

/**
 * 随机分组：洗牌后轮流分配，保证各组人数最多相差 1。
 *
 * @param {readonly string[]} items
 * @param {number} count 组数
 * @param {{random?: (n:number)=>number}} options
 * @returns {string[][]|null} 组数多于人数时返回 null（业务上不允许）
 * @throws {RangeError} 组数不是正整数时抛错
 */
export function splitGroups(items, count, options = {}) {
  if (!Array.isArray(items) || items.length === 0) return null;

  if (!Number.isInteger(count) || count < 1 || count > MAX_GROUPS) {
    throw new RangeError(`组数必须是 1–${MAX_GROUPS} 的整数`);
  }
  if (count > items.length) return null;

  const shuffled = shuffle(items, options);
  const groups = Array.from({ length: count }, () => []);

  shuffled.forEach((item, index) => {
    groups[index % count].push(item);
  });

  return groups;
}
