/**
 * 收藏与分类偏好的存取
 * ---------------------------------------------------------------------------
 * 复用第一阶段就预留的两个 key，不新增存储项，也不加 schema 迁移：
 *   read(key, fallback, validate) 对「key 不存在 / 解析失败 / 校验不通过」
 *   都返回 fallback，空数组与 'all' 本身就是正确的初始语义。
 *
 * 收藏只存 id，所以必须处理两种脏数据：
 *   1. 灵感库更新后删掉的条目 → 按当前库过滤
 *   2. 手改存储导致的非字符串 / 重复项 → 逐项清洗
 */

import { KEYS, read, write } from '../../core/storage.js';

/**
 * 清洗收藏 id 列表。
 * @param {unknown} raw 从存储读到的原始值
 * @param {Set<string>} validIds 当前灵感库里仍然存在的 id
 * @returns {string[]} 去重、去无效、保持原顺序
 */
export function sanitizeFavorites(raw, validIds) {
  if (!Array.isArray(raw)) return [];

  const allowed = validIds instanceof Set ? validIds : new Set(validIds || []);
  const seen = new Set();
  const result = [];

  for (const id of raw) {
    if (typeof id !== 'string') continue;
    if (!allowed.has(id)) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }

  return result;
}

/**
 * 读取收藏（已清洗）。
 * @param {Set<string>} validIds
 * @returns {string[]}
 */
export function loadFavorites(validIds) {
  const raw = read(KEYS.inspirationFavorites, [], (value) => Array.isArray(value));
  return sanitizeFavorites(raw, validIds);
}

/**
 * 写入收藏。写入失败返回 { ok, error }，调用方负责提示与状态回滚。
 * @param {string[]} ids
 */
export function saveFavorites(ids) {
  const list = Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
  return write(KEYS.inspirationFavorites, list);
}

/**
 * 读取上次选的分类。非法值（包括分类被删）一律回退成「全部」。
 * @param {Set<string>} validKeys 含 'all' 的合法分类集合
 */
export function loadCategory(validKeys) {
  const allowed = validKeys instanceof Set ? validKeys : new Set(validKeys || []);
  const raw = read(KEYS.inspirationFilter, 'all', (value) => typeof value === 'string');
  return allowed.has(raw) ? raw : 'all';
}

/** 写入分类偏好 */
export function saveCategory(key) {
  return write(KEYS.inspirationFilter, typeof key === 'string' ? key : 'all');
}
