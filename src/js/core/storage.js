/**
 * LocalStorage 封装。
 * - 所有 key 统一加前缀，避免和其他站点/项目冲突
 * - 读写都做异常兜底：浏览器禁用存储、空间写满时不会让页面崩掉
 * - 只保存工具本身需要的数据，不收集任何个人信息
 */

const PREFIX = 'wdbd.v1.';

/** 集中管理 key，避免各处手写字符串 */
export const KEYS = {
  wheels: 'wheels', // 自定义转盘列表
  activeWheelId: 'wheel.active', // 上次使用的转盘
  favorites: 'inspiration.favorites', // 收藏的灵感 id
  inspirationFilter: 'inspiration.filter', // 灵感分类偏好
  drawPool: 'draw.pool', // 抽签池（不重复抽取用）
  recent: 'recent', // 最近使用记录
  prefs: 'prefs', // 其他偏好设置
};

let availableCache = null;

/** 检测 LocalStorage 是否真的可写（隐私模式 / 禁用时会抛错） */
export function storageAvailable() {
  if (availableCache !== null) return availableCache;
  try {
    const probe = `${PREFIX}__probe__`;
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    availableCache = true;
  } catch {
    availableCache = false;
  }
  return availableCache;
}

/**
 * 读取 JSON，出错时返回 fallback。
 * @template T
 * @param {string} key
 * @param {T} fallback
 * @returns {T}
 */
export function readJSON(key, fallback) {
  if (!storageAvailable()) return fallback;
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    if (raw == null) return fallback;
    const parsed = JSON.parse(raw);
    return parsed == null ? fallback : parsed;
  } catch {
    return fallback;
  }
}

/**
 * 写入 JSON。
 * @returns {boolean} 是否写入成功
 */
export function writeJSON(key, value) {
  if (!storageAvailable()) return false;
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function removeKey(key) {
  if (!storageAvailable()) return;
  try {
    window.localStorage.removeItem(PREFIX + key);
  } catch {
    /* 忽略：删不掉也不影响主流程 */
  }
}

/** 最近使用记录：只保留最近 6 条，结构 { type, label, at } */
export function pushRecent(entry) {
  const list = readJSON(KEYS.recent, []);
  const next = Array.isArray(list) ? list.filter((item) => item && item.type !== entry.type) : [];
  next.unshift({ ...entry, at: Date.now() });
  writeJSON(KEYS.recent, next.slice(0, 6));
}
