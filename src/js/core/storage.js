/**
 * LocalStorage 统一入口
 * ---------------------------------------------------------------------------
 * 命名规范
 *   所有 key 形如：wdbd:<模块>:<名称>
 *   例如 wdbd:wheel:list、wdbd:inspiration:favorites。
 *   模块名只用小写英文单词，名称用驼峰，禁止在业务代码里手写字符串，
 *   一律引用本文件的 KEYS。
 *
 * 版本兼容
 *   数据结构版本号记录在 wdbd:meta 的 schema 字段里。
 *   升级时在 MIGRATIONS 里按版本号逐级补一个函数，migrate() 会从当前版本
 *   依次执行到 SCHEMA_VERSION；任何一步失败就停下来，不会写坏已有数据。
 *
 * 异常处理
 *   浏览器禁用存储、隐私模式、写满配额、JSON 损坏，全部兜住：
 *   读失败返回 fallback，写失败返回 { ok: false, error }，页面永远不崩。
 */

export const SCHEMA_VERSION = 1;
export const KEY_PREFIX = 'wdbd:';

/** 全站 key 清单：新增存储项时只在这里加一行 */
export const KEYS = {
  meta: 'wdbd:meta', // { schema, savedAt }
  wheelList: 'wdbd:wheel:list', // 自定义转盘数组
  wheelActiveId: 'wdbd:wheel:active', // 上次使用的转盘 id
  inspirationFavorites: 'wdbd:inspiration:favorites', // 收藏的灵感 id 数组
  inspirationFilter: 'wdbd:inspiration:filter', // 灵感分类偏好
  drawPool: 'wdbd:draw:pool', // 抽签池（不重复抽取用）
  recent: 'wdbd:app:recent', // 最近使用记录
  prefs: 'wdbd:app:prefs', // 其他偏好
};

/** 存储后端：默认 window.localStorage，测试时可注入假实现 */
let backend;
let backendDetected = false;
let lastError = null;

function detectBackend() {
  try {
    const store = window.localStorage;
    const probe = `${KEY_PREFIX}__probe__`;
    store.setItem(probe, '1');
    store.removeItem(probe);
    return store;
  } catch {
    return null;
  }
}

function getBackend() {
  if (!backendDetected) {
    backend = detectBackend();
    backendDetected = true;
  }
  return backend;
}

/** 注入存储后端（仅测试用）；传 null 表示重新探测 */
export function setStorageBackend(custom) {
  backend = custom;
  backendDetected = custom !== null;
}

export function isStorageAvailable() {
  return getBackend() !== null;
}

/** 最近一次失败的语义，供提示文案使用 */
export function getLastStorageError() {
  return lastError;
}

function isQuotaError(error) {
  if (!error) return false;
  return (
    error.name === 'QuotaExceededError' ||
    error.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    error.code === 22 ||
    error.code === 1014
  );
}

/**
 * 读取并解析 JSON。
 * @template T
 * @param {string} key
 * @param {T} fallback 解析失败 / 校验不通过时返回的值
 * @param {(value: unknown) => boolean} [validate] 结构校验，防止手改数据把页面搞崩
 * @returns {T}
 */
export function read(key, fallback, validate) {
  const store = getBackend();
  if (!store) {
    lastError = 'unavailable';
    return fallback;
  }

  let raw;
  try {
    raw = store.getItem(key);
  } catch {
    lastError = 'read';
    return fallback;
  }

  if (raw === null || raw === undefined) return fallback;

  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    lastError = 'parse';
    return fallback;
  }

  if (typeof validate === 'function') {
    try {
      if (!validate(value)) {
        lastError = 'validate';
        return fallback;
      }
    } catch {
      lastError = 'validate';
      return fallback;
    }
  }

  lastError = null;
  return value;
}

/**
 * 写入 JSON。
 * @returns {{ ok: boolean, error: null | 'unavailable' | 'serialize' | 'quota' | 'unknown' }}
 */
export function write(key, value) {
  const store = getBackend();
  if (!store) {
    lastError = 'unavailable';
    return { ok: false, error: 'unavailable' };
  }

  let payload;
  try {
    payload = JSON.stringify(value);
  } catch {
    lastError = 'serialize';
    return { ok: false, error: 'serialize' };
  }

  try {
    store.setItem(key, payload);
    lastError = null;
    return { ok: true, error: null };
  } catch (error) {
    const reason = isQuotaError(error) ? 'quota' : 'unknown';
    lastError = reason;
    return { ok: false, error: reason };
  }
}

export function remove(key) {
  const store = getBackend();
  if (!store) return false;
  try {
    store.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

/** 清空本站命名空间下的所有数据（不含其他站点/项目） */
export function clearNamespace() {
  const store = getBackend();
  if (!store) return false;
  try {
    const doomed = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key && key.startsWith(KEY_PREFIX)) doomed.push(key);
    }
    doomed.forEach((key) => store.removeItem(key));
    return true;
  } catch {
    return false;
  }
}

/* ---------------------------------------------------------------------------
 * 版本迁移
 * ------------------------------------------------------------------------- */

/** 给迁移函数用的最小读写接口，避免迁移逻辑直接依赖内部细节 */
const migrationApi = {
  get: (key, fallback) => read(key, fallback),
  set: (key, value) => write(key, value).ok,
  has: (key) => read(key, undefined) !== undefined,
  remove,
};

/**
 * 迁移表：键是要升到的版本号。
 * v1 是第一版基线：确保关键容器存在，且不迁移任何历史数据（本来也没有）。
 * 以后加字段时写 v2，migrate() 会自动把老用户从 1 升到 2。
 */
const MIGRATIONS = {
  1: (api) => {
    if (!api.has(KEYS.wheelList)) api.set(KEYS.wheelList, []);
  },
};

/**
 * 把本地数据升级到 SCHEMA_VERSION。
 * @returns {{ ok: boolean, from: number, to: number, applied: number[], error?: string }}
 */
export function migrate() {
  const meta = read(KEYS.meta, { schema: 0 }, (value) => !!value && typeof value === 'object');
  let from = Number.isInteger(meta.schema) ? meta.schema : 0;
  if (from < 0) from = 0;

  if (from >= SCHEMA_VERSION) {
    return { ok: true, from, to: from, applied: [] };
  }

  const applied = [];
  for (let version = from + 1; version <= SCHEMA_VERSION; version += 1) {
    const step = MIGRATIONS[version];
    if (typeof step !== 'function') continue;
    try {
      step(migrationApi);
      applied.push(version);
    } catch {
      return { ok: false, from, to: version - 1, applied, error: 'migration' };
    }
  }

  const saved = write(KEYS.meta, { schema: SCHEMA_VERSION, savedAt: Date.now() });
  if (!saved.ok) {
    return { ok: false, from, to: from, applied: [], error: saved.error };
  }

  return { ok: true, from, to: SCHEMA_VERSION, applied };
}

/* ---------------------------------------------------------------------------
 * 组合数据
 * ------------------------------------------------------------------------- */

const isRecentArray = (value) => Array.isArray(value);

/** 最近使用记录：只保留最近 6 条，结构 { type, label, at } */
export function pushRecent(entry) {
  if (!entry || typeof entry.type !== 'string') return false;
  const list = read(KEYS.recent, [], isRecentArray);
  const next = list.filter((item) => item && item.type !== entry.type);
  next.unshift({ ...entry, at: Date.now() });
  return write(KEYS.recent, next.slice(0, 6)).ok;
}
