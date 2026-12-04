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
 *   依次执行到 SCHEMA_VERSION。版本号必须连续，缺任何一步都整体失败；
 *   步骤写入失败、版本号写入失败同样整体失败，schema 一律停在原版本。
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

/**
 * 给迁移函数用的最小读写接口。
 * set() 在写入失败时直接抛错：迁移步骤必须「要么整步成功，要么整体失败」，
 * 否则写不进去也会被 migrate() 当成已完成，把 schema 版本错误地推进。
 */
const migrationApi = {
  get: (key, fallback) => read(key, fallback),
  has: (key) => read(key, undefined) !== undefined,
  remove,
  set(key, value) {
    const result = write(key, value);
    if (!result.ok) {
      const error = new Error(`迁移写入失败：${key}（${result.error}）`);
      error.code = result.error || 'unknown';
      throw error;
    }
    return true;
  },
};

/**
 * 迁移表：键是要升到的版本号。
 * v1 是第一版基线：确保关键容器存在，且不迁移任何历史数据（本来也没有）。
 * 以后加字段时写 v2，migrate() 会自动把老用户从 1 升到 2。
 *
 * 两条硬约定：
 *   1. 步骤内必须用 api.set() 写入（失败会抛错，整步作废）；
 *   2. 步骤必须可重复执行（幂等）——版本号没记上时下次会重跑。
 * 版本号必须连续：缺少某一步时整体失败，绝不允许跳过它继续升级。
 */
export const MIGRATIONS = {
  1: (api) => {
    if (!api.has(KEYS.wheelList)) {
      api.set(KEYS.wheelList, []);
    }
  },
};

/**
 * 迁移循环（纯逻辑，不读写存储）。
 * 单独导出是为了能直接验证「缺步骤」「中途失败」这些边界，
 * migrate() 内部走的就是这一段。
 *
 * @param {{ from: number, target: number, migrations: Record<number, Function>, api: object }} options
 * @returns {{ ok: boolean, applied: number[], failedAt: number|null, error: string|null }}
 */
export function applyMigrations({ from, target, migrations, api }) {
  const applied = [];

  for (let version = from + 1; version <= target; version += 1) {
    const step = migrations[version];
    if (typeof step !== 'function') {
      // 关键：缺步骤绝不能 continue，否则 schema 会被推到没跑过迁移的版本
      return { ok: false, applied, failedAt: version, error: 'missing-migration' };
    }

    try {
      step(api);
      // 走到这里说明该步骤内所有写入都成功了，才允许记为已应用
      applied.push(version);
    } catch (error) {
      return {
        ok: false,
        applied,
        failedAt: version,
        error: (error && error.code) || 'migration',
      };
    }
  }

  return { ok: true, applied, failedAt: null, error: null };
}

/**
 * 把本地数据升级到 SCHEMA_VERSION。
 *
 * 成功条件：所有步骤连续执行成功，且版本号成功写入 meta。
 * 任何一步失败（缺步骤、写入失败、版本号写入失败）都整体失败，
 * schema 保持在 from，绝不会返回一个没写进 meta 的版本号。
 *
 * @returns {{ ok: boolean, from: number, to: number, applied: number[], failedAt: number|null, error: string|null }}
 *   from     = 迁移前 meta 里记录的版本
 *   to       = 迁移后 meta 里实际记录的版本；失败时恒等于 from
 *   applied  = 本次成功执行过的步骤（版本号没写成功时，下次会重跑）
 *   failedAt = 失败发生在哪一版（成功时为 null）
 */
export function migrate() {
  const meta = read(KEYS.meta, { schema: 0 }, (value) => !!value && typeof value === 'object');
  let from = Number.isInteger(meta.schema) ? meta.schema : 0;
  if (from < 0) from = 0;

  if (from >= SCHEMA_VERSION) {
    return { ok: true, from, to: from, applied: [], failedAt: null, error: null };
  }

  const result = applyMigrations({
    from,
    target: SCHEMA_VERSION,
    migrations: MIGRATIONS,
    api: migrationApi,
  });

  if (!result.ok) {
    // 什么都没记进 meta：to 必须是 from，不能是失败前那一版
    return {
      ok: false,
      from,
      to: from,
      applied: result.applied,
      failedAt: result.failedAt,
      error: result.error,
    };
  }

  const saved = write(KEYS.meta, { schema: SCHEMA_VERSION, savedAt: Date.now() });
  if (!saved.ok) {
    // 步骤数据可能已写入，但版本号没记上：如实报失败，下次重跑（步骤幂等）
    return {
      ok: false,
      from,
      to: from,
      applied: result.applied,
      failedAt: null,
      error: saved.error,
    };
  }

  return {
    ok: true,
    from,
    to: SCHEMA_VERSION,
    applied: result.applied,
    failedAt: null,
    error: null,
  };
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
