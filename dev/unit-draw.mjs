/**
 * 幸运抽签的纯逻辑单元测试（Node 直接跑，不需要浏览器）
 * 用法：node dev/unit-draw.mjs
 * 覆盖：名单解析、洗牌、抽取、不重复抽取、分组、存储校验、状态变更。
 */

import {
  MAX_GROUPS,
  MAX_ITEMS,
  MAX_NAME_LENGTH,
  parseNames,
  pickOne,
  pickUnique,
  shuffle,
  splitGroups,
} from '../src/js/pages/draw/picker.js';
import {
  createPool,
  isValidDrawPool,
  loadPool,
  normalizePool,
  savePool,
  withDrawn,
  withGroupCount,
  withGroupResult,
  withItems,
  withMode,
} from '../src/js/pages/draw/store.js';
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

function deepEqual(actual, expected, message) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${message || '结构不相等'}：得到 ${a}，期望 ${b}`);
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

/** 构造一份合法池，便于各用例改字段 */
function makePool(overrides = {}) {
  return {
    items: ['张三', '李四', '王五', '赵六'],
    drawn: [],
    mode: 'repeat',
    groups: 2,
    groupResult: [],
    updatedAt: 1764990000000,
    ...overrides,
  };
}

/* ------------------------------------------------------------- 名单解析 */

test('解析：按行切分，去掉首尾空白与空行', () => {
  const { items } = parseNames('  张三  \n\n李四\n   \n王五\n');
  deepEqual(items, ['张三', '李四', '王五']);
});

test('解析：重复条目只保留首次出现', () => {
  const { items, stats } = parseNames('张三\n李四\n张三\n李四\n张三');
  deepEqual(items, ['张三', '李四']);
  equal(stats.duplicate, 3, '应记下 3 条重复');
});

test('解析：超长条目整条丢弃，不截断', () => {
  const long = '很'.repeat(MAX_NAME_LENGTH + 1);
  const { items, stats } = parseNames(`张三\n${long}\n李四`);
  deepEqual(items, ['张三', '李四']);
  equal(stats.tooLong, 1);
});

test('解析：恰好等于长度上限的条目保留', () => {
  const exact = '名'.repeat(MAX_NAME_LENGTH);
  const { items } = parseNames(exact);
  equal(items.length, 1);
  equal(items[0].length, MAX_NAME_LENGTH);
});

test('解析：超过条数上限时截断并计数', () => {
  const text = Array.from({ length: MAX_ITEMS + 5 }, (_, i) => `名字${i}`).join('\n');
  const { items, stats } = parseNames(text);
  equal(items.length, MAX_ITEMS);
  equal(stats.overflow, 5);
  equal(stats.total, MAX_ITEMS + 5);
});

test('解析：统计数字自洽', () => {
  const text = `张三\n张三\n${'长'.repeat(40)}\n李四`;
  const { items, stats } = parseNames(text);
  equal(stats.total, 4, '4 行非空内容');
  equal(stats.duplicate, 1);
  equal(stats.tooLong, 1);
  equal(stats.kept, 2);
  equal(items.length, stats.kept);
});

test('解析：非字符串输入返回空名单', () => {
  deepEqual(parseNames(null).items, []);
  deepEqual(parseNames(undefined).items, []);
  deepEqual(parseNames('').items, []);
});

/* ---------------------------------------------------------------- 洗牌 */

test('洗牌：长度不变且元素不丢不重', () => {
  const source = ['a', 'b', 'c', 'd', 'e'];
  const result = shuffle(source);
  equal(result.length, source.length);
  deepEqual([...result].sort(), [...source].sort());
});

test('洗牌：注入固定随机源时结果可复现', () => {
  const source = ['a', 'b', 'c', 'd'];
  const first = shuffle(source, { random: () => 0 });
  const second = shuffle(source, { random: () => 0 });
  deepEqual(first, second);
  deepEqual(first, ['b', 'c', 'd', 'a'], '固定随机源应得到固定顺序');
});

test('洗牌：不修改原数组', () => {
  const source = ['a', 'b', 'c'];
  const copy = [...source];
  shuffle(source, { random: () => 0 });
  deepEqual(source, copy);
});

test('洗牌：空数组与单元素不出错', () => {
  deepEqual(shuffle([]), []);
  deepEqual(shuffle(['only']), ['only']);
});

test('洗牌：真随机下顺序会变化', () => {
  const source = Array.from({ length: 10 }, (_, i) => `n${i}`);
  const variants = new Set();
  for (let i = 0; i < 20; i += 1) variants.add(shuffle(source).join(''));
  assert(variants.size > 1, '20 次洗牌结果完全一致，随机源可能失效');
});

/* ---------------------------------------------------------------- 抽取 */

test('抽取：空池返回 null', () => {
  equal(pickOne([]), null);
  equal(pickOne(null), null);
});

test('抽取：单条名单返回自身', () => {
  equal(pickOne(['张三']), '张三');
});

test('抽取：注入随机源命中指定位置', () => {
  equal(pickOne(['a', 'b', 'c'], { random: () => 0 }), 'a');
  equal(pickOne(['a', 'b', 'c'], { random: () => 2 }), 'c');
});

test('抽取：可重复模式下同一人可以连着被抽到', () => {
  const items = ['张三', '李四'];
  const hits = [];
  for (let i = 0; i < 10; i += 1) hits.push(pickOne(items, { random: () => 0 }));
  assert(hits.every((name) => name === '张三'), '固定随机源应始终命中同一条');
});

/* ------------------------------------------------------------ 不重复抽取 */

test('不重复：排除已抽过的条目', () => {
  const items = ['张三', '李四', '王五'];
  const drawn = ['张三', '李四'];
  for (let i = 0; i < 20; i += 1) {
    equal(pickUnique(items, drawn), '王五', '只剩一条可选');
  }
});

test('不重复：全部抽完返回 null', () => {
  const items = ['张三', '李四'];
  equal(pickUnique(items, ['张三', '李四']), null);
});

test('不重复：drawn 里有名单外的脏数据时忽略', () => {
  const items = ['张三', '李四'];
  const result = pickUnique(items, ['不存在的人'], { random: () => 0 });
  assert(result === '张三' || result === '李四', `应能正常抽到，实际 ${result}`);
});

test('不重复：连续抽取能覆盖全部且不重复', () => {
  const items = ['a', 'b', 'c', 'd', 'e'];
  const drawn = [];
  for (let i = 0; i < items.length; i += 1) {
    const next = pickUnique(items, drawn);
    assert(next !== null, `第 ${i + 1} 次不应为空`);
    assert(!drawn.includes(next), `抽到了重复项：${next}`);
    drawn.push(next);
  }
  equal(drawn.length, items.length);
  deepEqual([...drawn].sort(), [...items].sort());
  equal(pickUnique(items, drawn), null, '抽完后应为空');
});

/* ---------------------------------------------------------------- 分组 */

test('分组：4 人分 2 组，每组 2 人', () => {
  const groups = splitGroups(['a', 'b', 'c', 'd'], 2, { random: () => 0 });
  equal(groups.length, 2);
  equal(groups[0].length, 2);
  equal(groups[1].length, 2);
});

test('分组：5 人分 2 组，人数最多相差 1', () => {
  const groups = splitGroups(['a', 'b', 'c', 'd', 'e'], 2, { random: () => 0 });
  const sizes = groups.map((g) => g.length).sort((x, y) => y - x);
  equal(sizes[0] - sizes[1], 1, '差值应恰好是 1');
});

test('分组：每项恰好出现一次，无重复无遗漏', () => {
  const items = Array.from({ length: 11 }, (_, i) => `n${i}`);
  for (let round = 0; round < 5; round += 1) {
    const groups = splitGroups(items, 3);
    const flat = groups.flat();
    equal(flat.length, items.length, '总数应等于名单长度');
    equal(new Set(flat).size, items.length, '不应有重复');
    deepEqual([...flat].sort(), [...items].sort(), '成员应与名单完全一致');
  }
});

test('分组：组数多于人数时返回 null', () => {
  equal(splitGroups(['a', 'b'], 3), null);
});

test('分组：非法组数抛 RangeError', () => {
  for (const bad of [0, -1, 1.5, Number.NaN, MAX_GROUPS + 1]) {
    let threw = false;
    try {
      splitGroups(['a', 'b'], bad);
    } catch (error) {
      threw = error instanceof RangeError;
    }
    assert(threw, `组数 ${bad} 应该抛 RangeError`);
  }
});

test('分组：单条名单分 1 组', () => {
  deepEqual(splitGroups(['张三'], 1), [['张三']]);
});

test('分组：空名单返回 null', () => {
  equal(splitGroups([], 2), null);
  equal(splitGroups(null, 2), null);
});

/* ------------------------------------------------------------ 存储校验 */

test('校验：合法的池能通过', () => {
  equal(isValidDrawPool(makePool()), true);
  equal(
    isValidDrawPool(
      makePool({ mode: 'group', groups: 2, groupResult: [['张三', '李四'], ['王五', '赵六']] }),
    ),
    true,
  );
});

test('校验：拒绝非对象与缺字段', () => {
  equal(isValidDrawPool(null), false);
  equal(isValidDrawPool('x'), false);
  equal(isValidDrawPool({}), false);
});

test('校验：拒绝非法 mode', () => {
  equal(isValidDrawPool(makePool({ mode: 'random' })), false);
});

test('校验：拒绝重复或空白的 items', () => {
  equal(isValidDrawPool(makePool({ items: ['张三', '张三'] })), false);
  equal(isValidDrawPool(makePool({ items: [' 张三'] })), false);
  equal(isValidDrawPool(makePool({ items: [''] })), false);
  equal(isValidDrawPool(makePool({ items: [1, 2] })), false);
});

test('校验：拒绝超长或超量的 items', () => {
  equal(isValidDrawPool(makePool({ items: ['长'.repeat(MAX_NAME_LENGTH + 1)] })), false);
  const tooMany = Array.from({ length: MAX_ITEMS + 1 }, (_, i) => `n${i}`);
  equal(isValidDrawPool(makePool({ items: tooMany })), false);
});

test('校验：拒绝 drawn 不在名单或重复', () => {
  equal(isValidDrawPool(makePool({ drawn: ['不存在'] })), false);
  equal(isValidDrawPool(makePool({ drawn: ['张三', '张三'] })), false);
});

test('校验：拒绝非法 groups', () => {
  for (const bad of [0, -1, 1.5, MAX_GROUPS + 1, '2']) {
    equal(isValidDrawPool(makePool({ groups: bad })), false, `groups=${bad}`);
  }
});

test('校验：拒绝缺成员的分组结果', () => {
  equal(
    isValidDrawPool(makePool({ mode: 'group', groups: 2, groupResult: [['张三'], ['李四']] })),
    false,
    '少了王五和赵六',
  );
});

test('校验：拒绝有重复成员的分组结果', () => {
  equal(
    isValidDrawPool(
      makePool({
        mode: 'group',
        groups: 2,
        groupResult: [['张三', '张三'], ['李四', '王五']],
      }),
    ),
    false,
  );
});

test('校验：拒绝组数与结果长度不一致', () => {
  equal(
    isValidDrawPool(
      makePool({
        mode: 'group',
        groups: 3,
        groupResult: [['张三', '李四'], ['王五', '赵六']],
      }),
    ),
    false,
  );
});

test('校验：各组人数最多相差 1', () => {
  // 4 人分 2 组，3 + 1 虽然成员齐全，但分配不均，属于被改过的数据
  equal(
    isValidDrawPool(
      makePool({
        mode: 'group',
        groups: 2,
        groupResult: [['张三', '李四', '王五'], ['赵六']],
      }),
    ),
    false,
    '3 + 1 应当拒绝',
  );

  equal(
    isValidDrawPool(
      makePool({
        mode: 'group',
        groups: 2,
        groupResult: [['张三', '李四'], ['王五', '赵六']],
      }),
    ),
    true,
    '2 + 2 应当通过',
  );

  equal(
    isValidDrawPool(
      makePool({
        items: ['张三', '李四', '王五', '赵六', '钱七'],
        mode: 'group',
        groups: 2,
        groupResult: [['张三', '李四', '王五'], ['赵六', '钱七']],
      }),
    ),
    true,
    '3 + 2 相差 1，应当通过',
  );
});

test('校验：拒绝空组', () => {
  equal(
    isValidDrawPool(
      makePool({
        mode: 'group',
        groups: 2,
        groupResult: [['张三', '李四'], []],
      }),
    ),
    false,
    '空组会让总数对不上，必须拒绝',
  );
});

test('校验：拒绝非法 updatedAt', () => {
  equal(isValidDrawPool(makePool({ updatedAt: Number.NaN })), false);
  equal(isValidDrawPool(makePool({ updatedAt: -1 })), false);
  equal(isValidDrawPool(makePool({ updatedAt: '123' })), false);
});

test('读取：损坏数据回退成空池', () => {
  const fake = createFakeStorage();
  setStorageBackend(fake);

  fake.setItem(KEYS.drawPool, '{"items":"not-an-array"}');
  let pool = loadPool();
  deepEqual(pool.items, [], '应回退空名单');
  equal(pool.groups, 2, '应使用默认组数');

  fake.setItem(KEYS.drawPool, 'not-json{{');
  pool = loadPool();
  deepEqual(pool.items, []);

  fake.removeItem(KEYS.drawPool);
  pool = loadPool();
  deepEqual(pool.items, []);

  setStorageBackend(null);
});

test('读写：写入成功后能原样读回', () => {
  const fake = createFakeStorage();
  setStorageBackend(fake);

  const pool = makePool({ drawn: ['张三'] });
  const saved = savePool(pool);
  equal(saved.ok, true, '写入应当成功');

  const loaded = loadPool();
  deepEqual(loaded.items, pool.items);
  deepEqual(loaded.drawn, pool.drawn);
  equal(loaded.groups, pool.groups);

  setStorageBackend(null);
});

test('写入：非法池直接拒绝，不落盘', () => {
  const fake = createFakeStorage();
  setStorageBackend(fake);

  const saved = savePool(makePool({ mode: 'bogus' }));
  equal(saved.ok, false);
  equal(saved.error, 'invalid');
  equal(fake.getItem(KEYS.drawPool), null, '不应写入任何内容');

  setStorageBackend(null);
});

test('写入：存储失败时返回错误且不改入参', () => {
  const fake = createFakeStorage();
  fake.setItem = () => {
    const error = new Error('blocked');
    error.name = 'QuotaExceededError';
    throw error;
  };
  setStorageBackend(fake);

  const pool = makePool({ drawn: ['张三'] });
  const snapshot = JSON.stringify(pool);

  const saved = savePool(pool);
  equal(saved.ok, false);
  equal(saved.error, 'quota');
  equal(JSON.stringify(pool), snapshot, '失败的写入不应修改传入的对象');

  setStorageBackend(null);
});

/* ------------------------------------------------------------ 状态变更 */

test('变更：换名单后剔除失效的已抽记录', () => {
  const pool = makePool({ drawn: ['张三', '李四'] });
  const next = withItems(pool, ['张三', '王五']);
  deepEqual(next.drawn, ['张三'], '李四已不在名单里，应被剔除');
});

test('变更：名单变化后清空旧的分组结果', () => {
  const pool = makePool({
    mode: 'group',
    groups: 2,
    groupResult: [['张三', '李四'], ['王五', '赵六']],
  });
  const next = withItems(pool, ['张三', '李四', '王五']);
  deepEqual(next.groupResult, [], '名单变了，分组结果必须作废');
});

test('变更：名单不变时保留分组结果', () => {
  const pool = makePool({
    mode: 'group',
    groups: 2,
    groupResult: [['张三', '李四'], ['王五', '赵六']],
  });
  const next = withItems(pool, ['张三', '李四', '王五', '赵六']);
  equal(next.groupResult.length, 2, '名单没变，结果应保留');
});

test('变更：改组数后清空旧的分组结果', () => {
  const pool = makePool({
    mode: 'group',
    groups: 2,
    groupResult: [['张三', '李四'], ['王五', '赵六']],
  });
  const next = withGroupCount(pool, 3);
  equal(next.groups, 3);
  deepEqual(next.groupResult, []);
});

test('变更：写入分组结果时同步组数', () => {
  const pool = makePool({ mode: 'group', groups: 2 });
  const next = withGroupResult(pool, [['张三'], ['李四'], ['王五', '赵六']]);
  equal(next.groups, 3);
  equal(isValidDrawPool(next), true, '结果应是一份合法池');
});

test('变更：withDrawn 过滤掉名单外条目并去重', () => {
  const pool = makePool();
  const next = withDrawn(pool, ['张三', '张三', '不存在', '李四']);
  deepEqual(next.drawn, ['张三', '李四']);
});

test('变更：withMode 只接受合法模式', () => {
  const pool = makePool();
  equal(withMode(pool, 'unique').mode, 'unique');
  equal(withMode(pool, 'bogus').mode, 'repeat', '非法模式应保持原值');
});

test('变更：这些函数都不修改原对象', () => {
  const pool = makePool();
  const snapshot = JSON.stringify(pool);
  withItems(pool, ['只剩一个']);
  withDrawn(pool, ['张三']);
  withGroupCount(pool, 4);
  withGroupResult(pool, [['张三', '李四', '王五', '赵六']]);
  withMode(pool, 'group');
  equal(JSON.stringify(pool), snapshot, '原对象不应被修改');
});

test('变更：normalizePool 对损坏数据返回空池', () => {
  const normalized = normalizePool({ items: 'bad' });
  deepEqual(normalized.items, []);
  equal(normalized.mode, 'repeat');
});

test('变更：createPool 每次返回新对象', () => {
  const a = createPool();
  const b = createPool();
  a.items.push('x');
  deepEqual(b.items, [], '两次创建不应共享引用');
});

/* --------------------------------------------------------------- 输出 */

const passed = results.filter((item) => item.ok).length;
const failed = results.length - passed;

console.log('='.repeat(70));
console.log(`抽签逻辑单元测试：${passed}/${results.length} 通过${failed ? `，${failed} 失败` : ''}`);
console.log('='.repeat(70));
results.forEach((item) => {
  console.log(`${item.ok ? '✓' : '✗'} ${item.name}`);
  if (!item.ok) console.log(`    ${item.detail}`);
});

process.exit(failed === 0 ? 0 : 1);
