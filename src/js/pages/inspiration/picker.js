/**
 * 灵感抽样
 * ---------------------------------------------------------------------------
 * 纯函数，不碰 DOM、不碰存储，随机源可注入，方便单元测试复现。
 *
 * 随机源约定：`random(n)` 返回 [0, n) 的整数，默认用 core/random.js 的
 * randomInt（Web Crypto + 拒绝采样），不使用 Math.random。
 */

import { randomInt } from '../../core/random.js';

export const ALL_CATEGORY = 'all';

/** 连抽时最多重试几次，超过就走兜底过滤 */
const MAX_RETRY = 8;

/**
 * 按分类与收藏状态构造候选池。
 * @param {Array<{id:string,cat:string}>} items 全量灵感
 * @param {{category?: string, onlyFavorites?: boolean, favorites?: string[]}} options
 * @returns {Array}
 */
export function buildPool(items, options = {}) {
  if (!Array.isArray(items)) return [];

  const category = typeof options.category === 'string' ? options.category : ALL_CATEGORY;
  const onlyFavorites = Boolean(options.onlyFavorites);
  const favoriteSet = new Set(Array.isArray(options.favorites) ? options.favorites : []);

  return items.filter((item) => {
    if (!item || typeof item.id !== 'string') return false;
    if (category !== ALL_CATEGORY && item.cat !== category) return false;
    if (onlyFavorites && !favoriteSet.has(item.id)) return false;
    return true;
  });
}

/**
 * 从池里抽一条，尽量避开 excludeId（上一次抽到的那条）。
 *
 * 规则：
 *   - 空池 → null
 *   - 只有一条 → 直接返回它（允许重复，没有别的选择）
 *   - 其余情况最多重试 MAX_RETRY 次；随机源反复撞同一条时，
 *     过滤掉 excludeId 后再抽，保证不会原地卡死
 *
 * @param {Array} pool
 * @param {{excludeId?: string|null, random?: (n:number)=>number}} options
 * @returns {object|null}
 */
export function pickInspiration(pool, options = {}) {
  if (!Array.isArray(pool) || pool.length === 0) return null;
  if (pool.length === 1) return pool[0];

  const excludeId = typeof options.excludeId === 'string' ? options.excludeId : null;
  const random = typeof options.random === 'function' ? options.random : randomInt;
  const size = pool.length;

  for (let attempt = 0; attempt < MAX_RETRY; attempt += 1) {
    const candidate = pool[random(size)];
    if (candidate && candidate.id !== excludeId) return candidate;
  }

  // 兜底：随机源一直落在同一条（或被排除的那条）上时，直接过滤后取
  const rest = pool.filter((item) => item.id !== excludeId);
  if (rest.length === 0) return pool[0];
  return rest[random(rest.length)];
}
