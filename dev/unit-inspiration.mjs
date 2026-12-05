/**
 * 今日灵感的纯逻辑单元测试（Node 直接跑，不需要浏览器）
 * 用法：node dev/unit-inspiration.mjs
 * 覆盖：数据质量、候选池构造、抽样与去重、收藏清洗、分类偏好回退。
 */

import { CATEGORIES, CATEGORY_KEYS, INSPIRATIONS } from '../src/js/data/inspirations.js';
import { ALL_CATEGORY, buildPool, pickInspiration } from '../src/js/pages/inspiration/picker.js';
import {
  loadCategory,
  loadFavorites,
  sanitizeFavorites,
  saveCategory,
  saveFavorites,
} from '../src/js/pages/inspiration/favorites.js';
import { KEYS, setStorageBackend } from '../src/js/core/storage.js';

const results = [];

function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (error) {
    results.push({ name, ok: false, detail: error.message });
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message || '断言失败');
}

function equal(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(
      `${message || '值不相等'}：得到 ${JSON.stringify(actual)}，期望 ${JSON.stringify(expected)}`,
    );
  }
}

function createFakeStorage() {
  const map = new Map();
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    key: (index) => Array.from(map.keys())[index] ?? null,
    get length() {
      return map.size;
    },
  };
}

/* ------------------------------------------------------------- 数据质量 */

test('灵感总量不少于 100 条', () => {
  assert(INSPIRATIONS.length >= 100, `只有 ${INSPIRATIONS.length} 条`);
});

test('id 全局唯一', () => {
  const seen = new Set();
  for (const item of INSPIRATIONS) {
    assert(!seen.has(item.id), `id 重复：${item.id}`);
    seen.add(item.id);
  }
});

test('id 格式为「分类-两位序号」', () => {
  const pattern = /^[a-z]+-\d{2}$/;
  for (const item of INSPIRATIONS) {
    assert(pattern.test(item.id), `id 格式不对：${item.id}`);
    assert(item.id.startsWith(`${item.cat}-`), `id 前缀与分类不符：${item.id} / ${item.cat}`);
  }
});

test('每条的分类都在 CATEGORIES 里', () => {
  const valid = new Set(CATEGORIES.map((item) => item.key));
  for (const item of INSPIRATIONS) {
    assert(valid.has(item.cat), `未知分类：${item.cat}（${item.id}）`);
  }
  equal(valid.size, 5, '分类应当是 5 个');
});

test('每个分类至少 18 条', () => {
  for (const category of CATEGORIES) {
    const count = INSPIRATIONS.filter((item) => item.cat === category.key).length;
    assert(count >= 18, `「${category.label}」只有 ${count} 条`);
  }
});

test('文案长度在 8–40 字之间且无首尾空白', () => {
  for (const item of INSPIRATIONS) {
    const length = [...item.text].length;
    assert(length >= 8 && length <= 40, `长度 ${length} 不合适：${item.id} ${item.text}`);
    equal(item.text, item.text.trim(), `有首尾空白：${item.id}`);
  }
});

test('文案全局不重复', () => {
  const seen = new Map();
  for (const item of INSPIRATIONS) {
    assert(!seen.has(item.text), `文案重复：${item.id} 与 ${seen.get(item.text)}`);
    seen.set(item.text, item.id);
  }
});

/* --------------------------------------------------------------- 候选池 */

test('建池：默认返回全部', () => {
  const pool = buildPool(INSPIRATIONS, { category: ALL_CATEGORY });
  equal(pool.length, INSPIRATIONS.length);
});

test('建池：按分类过滤', () => {
  const pool = buildPool(INSPIRATIONS, { category: 'walk' });
  equal(pool.length, 22, '出门走走应有 22 条');
  assert(pool.every((item) => item.cat === 'walk'), '混进了别的分类');
});

test('建池：只看收藏', () => {
  const favorites = ['walk-01', 'rest-05', 'tidy-10'];
  const pool = buildPool(INSPIRATIONS, { onlyFavorites: true, favorites });
  equal(pool.length, 3);
  assert(pool.every((item) => favorites.includes(item.id)), '池里出现了未收藏项');
});

test('建池：分类与收藏同时生效', () => {
  const favorites = ['walk-01', 'walk-09', 'rest-05'];
  const pool = buildPool(INSPIRATIONS, {
    category: 'walk',
    onlyFavorites: true,
    favorites,
  });
  equal(pool.length, 2, '应只剩两条出门走走的收藏');
  assert(pool.every((item) => item.cat === 'walk'), '分类没生效');
});

/* ----------------------------------------------------------------- 抽样 */

test('抽样：避开上一条', () => {
  const pool = buildPool(INSPIRATIONS, { category: 'walk' });
  const excludeId = pool[0].id;

  // 随机源恒为 0：前 8 次都会撞上被排除的那条，必须走兜底
  const result = pickInspiration(pool, { excludeId, random: () => 0 });
  assert(result, '不应返回 null');
  assert(result.id !== excludeId, `仍然抽到了被排除的 ${excludeId}`);

  // 随机源恒为 1：第一次就命中非排除项
  const second = pickInspiration(pool, { excludeId: pool[1].id, random: () => 1 });
  assert(second.id !== pool[1].id, '第二次仍抽到了被排除项');
});

test('抽样：真随机下 200 次都不等于上一条', () => {
  const pool = buildPool(INSPIRATIONS, { category: 'rest' });
  const excludeId = pool[3].id;
  for (let i = 0; i < 200; i += 1) {
    const result = pickInspiration(pool, { excludeId });
    assert(result && result.id !== excludeId, `第 ${i + 1} 次抽到了上一条`);
  }
});

test('抽样：池里只有一条时允许重复', () => {
  const pool = [INSPIRATIONS[0]];
  const result = pickInspiration(pool, { excludeId: pool[0].id });
  equal(result, pool[0], '只有一条时应返回它自己');
});

test('抽样：空池返回 null', () => {
  equal(pickInspiration([]), null);
  equal(pickInspiration(null), null);
});

test('抽样：随机源恒定也不会卡死', () => {
  const pool = buildPool(INSPIRATIONS, { category: 'talk' });
  const excludeId = pool[0].id;
  // 恒返回 0，等于每次都命中 pool[0]
  const first = pickInspiration(pool, { excludeId, random: () => 0 });
  assert(first.id !== excludeId, '兜底路径失效');

  // 排除 pool[0] 且恒返回 0，兜底后应拿到 pool[1]
  equal(first.id, pool[1].id, '兜底应返回过滤后的第一条');
});

/* ------------------------------------------------------------- 收藏清洗 */

const VALID_IDS = new Set(['walk-01', 'walk-02', 'rest-05']);

test('收藏清洗：剔除库里已不存在的 id', () => {
  const result = sanitizeFavorites(['walk-01', 'ghost-id', 'rest-05'], VALID_IDS);
  equal(JSON.stringify(result), JSON.stringify(['walk-01', 'rest-05']));
});

test('收藏清洗：重复 id 只保留一次', () => {
  const result = sanitizeFavorites(['walk-01', 'walk-01', 'walk-02'], VALID_IDS);
  equal(JSON.stringify(result), JSON.stringify(['walk-01', 'walk-02']));
});

test('收藏清洗：非字符串与非法结构一律丢弃', () => {
  equal(sanitizeFavorites([1, null, {}, 'walk-01'], VALID_IDS).join(), 'walk-01');
  equal(sanitizeFavorites('not-an-array', VALID_IDS).length, 0);
  equal(sanitizeFavorites(null, VALID_IDS).length, 0);
});

test('收藏清洗：有效集合为空时结果为空', () => {
  equal(sanitizeFavorites(['walk-01'], new Set()).length, 0);
});

/* ------------------------------------------------------------- 存储读写 */

test('读取收藏时自动清洗，计数只算有效项', () => {
  const fake = createFakeStorage();
  setStorageBackend(fake);

  fake.setItem(
    KEYS.inspirationFavorites,
    JSON.stringify(['walk-01', 'ghost-id', 'walk-01', 42, 'rest-05']),
  );

  const favorites = loadFavorites(VALID_IDS);
  equal(favorites.length, 2, '应只剩两个有效收藏');
  equal(favorites.join(), 'walk-01,rest-05', '顺序与内容不对');

  setStorageBackend(null);
});

test('收藏写入后可以原样读回', () => {
  const fake = createFakeStorage();
  setStorageBackend(fake);

  const saved = saveFavorites(['walk-01', 'rest-05']);
  equal(saved.ok, true, '写入应当成功');

  const favorites = loadFavorites(VALID_IDS);
  equal(favorites.join(), 'walk-01,rest-05');

  setStorageBackend(null);
});

test('分类偏好：非法值回退成全部', () => {
  const fake = createFakeStorage();
  setStorageBackend(fake);

  fake.setItem(KEYS.inspirationFilter, JSON.stringify('not-a-category'));
  equal(loadCategory(CATEGORY_KEYS), 'all', '非法分类应回退');

  fake.setItem(KEYS.inspirationFilter, JSON.stringify('make'));
  equal(loadCategory(CATEGORY_KEYS), 'make', '合法分类应保留');

  fake.removeItem(KEYS.inspirationFilter);
  equal(loadCategory(CATEGORY_KEYS), 'all', '没有记录时应回退');

  setStorageBackend(null);
});

test('分类偏好可以写入并读回', () => {
  const fake = createFakeStorage();
  setStorageBackend(fake);

  equal(saveCategory('tidy').ok, true);
  equal(loadCategory(CATEGORY_KEYS), 'tidy');

  setStorageBackend(null);
});

/* --------------------------------------------------------------- 输出 */

const passed = results.filter((item) => item.ok).length;
const failed = results.length - passed;

console.log('='.repeat(70));
console.log(`灵感逻辑单元测试：${passed}/${results.length} 通过${failed ? `，${failed} 失败` : ''}`);
console.log('='.repeat(70));
results.forEach((item) => {
  console.log(`${item.ok ? '✓' : '✗'} ${item.name}`);
  if (!item.ok) console.log(`    ${item.detail}`);
});

process.exit(failed === 0 ? 0 : 1);
