/**
 * 抽签池的存取与校验
 * ---------------------------------------------------------------------------
 * 存储 key 是第一阶段就预留的 wdbd:draw:pool，不新增 key、不加 schema 迁移：
 * read(key, fallback, validate) 对「不存在 / 解析失败 / 校验不过」都返回 fallback，
 * 空池本身就是正确的初始状态。
 *
 * 不变量（写入端保证，读取端校验）：
 *   1. items 是去重、去空白、长度合规的字符串数组，条数不超过 MAX_ITEMS
 *   2. drawn 是 items 的子集，且互不重复
 *   3. groupResult 有内容时，必须完整覆盖 items 且互不重复，组数等于 groups
 *   4. 名单或组数变化后，旧的 groupResult 立即作废
 *
 * 任何一条不满足都退回空池，页面不会崩，也不会拿着半截数据继续用。
 */

import { KEYS, read, write } from '../../core/storage.js';
import { MAX_GROUPS, MAX_ITEMS, MAX_NAME_LENGTH } from './picker.js';

export const MODES = ['repeat', 'unique', 'group'];

/** 空池工厂：每次返回新对象，避免共享引用 */
export function createPool() {
  return {
    items: [],
    drawn: [],
    mode: 'repeat',
    groups: 2,
    groupResult: [],
    updatedAt: 0,
  };
}

/** 名单是否完全一致（内容与顺序都比） */
function sameItems(a, b) {
  if (a.length !== b.length) return false;
  return a.every((value, index) => value === b[index]);
}

/**
 * 严格校验存储结构。任何一项不满足就判为损坏，调用方回退空池。
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidDrawPool(value) {
  if (!value || typeof value !== 'object') return false;

  const { items, drawn, mode, groups, groupResult, updatedAt } = value;

  /* items：字符串、非空、无首尾空白、不超长、互不重复 */
  if (!Array.isArray(items) || items.length > MAX_ITEMS) return false;
  const itemSet = new Set();
  for (const item of items) {
    if (typeof item !== 'string') return false;
    if (item.length === 0) return false;
    if (item !== item.trim()) return false;
    if ([...item].length > MAX_NAME_LENGTH) return false;
    if (itemSet.has(item)) return false;
    itemSet.add(item);
  }

  /* drawn：字符串、互不重复、必须是当前名单里的条目 */
  if (!Array.isArray(drawn)) return false;
  const drawnSet = new Set();
  for (const name of drawn) {
    if (typeof name !== 'string') return false;
    if (!itemSet.has(name)) return false;
    if (drawnSet.has(name)) return false;
    drawnSet.add(name);
  }

  /* mode */
  if (!MODES.includes(mode)) return false;

  /* groups：1–MAX_GROUPS 的整数 */
  if (!Number.isInteger(groups) || groups < 1 || groups > MAX_GROUPS) return false;

  /* groupResult：空数组表示「还没分组」，有内容则必须完整覆盖名单 */
  if (!Array.isArray(groupResult)) return false;
  if (groupResult.length > 0) {
    if (groupResult.length !== groups) return false;
    const flat = [];
    for (const group of groupResult) {
      if (!Array.isArray(group)) return false;
      for (const name of group) {
        if (typeof name !== 'string') return false;
        if (!itemSet.has(name)) return false;
        flat.push(name);
      }
    }
    if (flat.length !== items.length) return false;
    if (new Set(flat).size !== items.length) return false;

    // 人数必须均衡：splitGroups 轮流分配，各组最多相差 1 且不会有空组。
    // 不满足说明数据被改过，宁可退回空池也不要恢复一个畸形的分组。
    const sizes = groupResult.map((group) => group.length);
    if (sizes.some((size) => size === 0)) return false;
    if (Math.max(...sizes) - Math.min(...sizes) > 1) return false;
  }

  /* updatedAt：有限非负数 */
  if (!Number.isFinite(updatedAt) || updatedAt < 0) return false;

  return true;
}

/** 校验通过后做一次深拷贝，避免调用方改到内部引用 */
export function normalizePool(value) {
  if (!isValidDrawPool(value)) return createPool();
  return {
    items: [...value.items],
    drawn: [...value.drawn],
    mode: value.mode,
    groups: value.groups,
    groupResult: value.groupResult.map((group) => [...group]),
    updatedAt: value.updatedAt,
  };
}

/**
 * 读取抽签池。数据损坏或不兼容时返回空池。
 * @returns {ReturnType<typeof createPool>}
 */
export function loadPool() {
  const raw = read(KEYS.drawPool, null, isValidDrawPool);
  if (!raw) return createPool();
  return normalizePool(raw);
}

/**
 * 写入抽签池。调用方必须拿到 ok === true 之后才提交内存状态。
 * @param {ReturnType<typeof createPool>} pool
 * @returns {{ ok: boolean, error: string|null }}
 */
export function savePool(pool) {
  if (!isValidDrawPool(pool)) {
    return { ok: false, error: 'invalid' };
  }
  return write(KEYS.drawPool, pool);
}

/* ------------------------------------------------------------ 状态变更 */

/**
 * 换一份名单。
 * - drawn 里不在新名单中的条目被剔除
 * - 名单内容发生变化时，旧的分组结果立即作废
 *
 * @param {ReturnType<typeof createPool>} pool
 * @param {string[]} nextItems
 */
export function withItems(pool, nextItems) {
  const items = Array.isArray(nextItems) ? [...nextItems] : [];
  const valid = new Set(items);
  const changed = !sameItems(pool.items, items);

  return {
    ...pool,
    items,
    drawn: pool.drawn.filter((name) => valid.has(name)),
    groupResult: changed ? [] : pool.groupResult.map((group) => [...group]),
    updatedAt: Date.now(),
  };
}

/**
 * 更新已抽记录。只保留仍在名单里的条目，并去重。
 * @param {ReturnType<typeof createPool>} pool
 * @param {string[]} nextDrawn
 */
export function withDrawn(pool, nextDrawn) {
  const valid = new Set(pool.items);
  const seen = new Set();
  const drawn = [];

  for (const name of Array.isArray(nextDrawn) ? nextDrawn : []) {
    if (typeof name !== 'string') continue;
    if (!valid.has(name)) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    drawn.push(name);
  }

  return { ...pool, drawn, updatedAt: Date.now() };
}

/**
 * 只改组数：旧的分组结果作废。
 * @param {ReturnType<typeof createPool>} pool
 * @param {number} count
 */
export function withGroupCount(pool, count) {
  const groups = Number.isInteger(count) ? count : pool.groups;
  const changed = groups !== pool.groups;

  return {
    ...pool,
    groups,
    groupResult: changed ? [] : pool.groupResult.map((group) => [...group]),
    updatedAt: Date.now(),
  };
}

/**
 * 写入一份新的分组结果。
 * @param {ReturnType<typeof createPool>} pool
 * @param {string[][]} groupResult
 */
export function withGroupResult(pool, groupResult) {
  const result = Array.isArray(groupResult) ? groupResult.map((group) => [...group]) : [];
  return {
    ...pool,
    groups: result.length > 0 ? result.length : pool.groups,
    groupResult: result,
    updatedAt: Date.now(),
  };
}

/** 切换模式 */
export function withMode(pool, mode) {
  return {
    ...pool,
    mode: MODES.includes(mode) ? mode : pool.mode,
    updatedAt: Date.now(),
  };
}
