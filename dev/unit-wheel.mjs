/**
 * 转盘纯逻辑单元测试（Node 直接跑，不需要浏览器）
 * 用法：node dev/unit-wheel.mjs
 * 覆盖：旋转角与扇区对应、随机数边界与分布、分享串编解码、数据清洗规则。
 */

import { MIGRATIONS, KEYS, setStorageBackend } from '../src/js/core/storage.js';
import { decodeShare, encodeShare, MAX_TOKEN_LENGTH } from '../src/js/core/share.js';
import { randomInt } from '../src/js/core/random.js';
import {
  computeTargetRotation,
  normalizeDeg,
  segmentAngle,
  segmentAtPointer,
} from '../src/js/pages/wheel/geometry.js';
import {
  MAX_WHEELS,
  findDuplicateOption,
  normalizeName,
  normalizeOptions,
  persistWheels,
} from '../src/js/pages/wheel/store.js';
import { readSharedWheel } from '../src/js/pages/wheel/share-link.js';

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
    throw new Error(`${message || '值不相等'}：得到 ${JSON.stringify(actual)}，期望 ${JSON.stringify(expected)}`);
  }
}

/* ---------------------------------------------------------- 旋转几何 */

test('单个扇区角度计算正确', () => {
  equal(segmentAngle(2), 180);
  equal(segmentAngle(8), 45);
  equal(segmentAngle(3), 120);
});

test('非法扇区数量会抛错', () => {
  for (const value of [0, -1, 1.5, Number.NaN]) {
    let threw = false;
    try {
      segmentAngle(value);
    } catch {
      threw = true;
    }
    assert(threw, `count=${value} 应该抛错`);
  }
});

test('任意扇区数量与下标，指针都落在抽中的扇区里', () => {
  const random = () => Math.random();

  for (let count = 2; count <= 24; count += 1) {
    for (let index = 0; index < count; index += 1) {
      for (let round = 0; round < 40; round += 1) {
        const currentRotation = Math.random() * 7200 - 3600;
        const target = computeTargetRotation({
          index,
          count,
          currentRotation,
          spins: 5,
          jitterRatio: 0.35,
          random,
        });

        const landed = segmentAtPointer(target, count);
        if (landed !== index) {
          throw new Error(`count=${count} index=${index} 落点=${landed}`);
        }
      }
    }
  }
});

test('目标角度一定大于当前角度，且至少转满指定圈数', () => {
  for (let round = 0; round < 200; round += 1) {
    const currentRotation = Math.random() * 10000 - 5000;
    const target = computeTargetRotation({
      index: round % 5,
      count: 5,
      currentRotation,
      spins: 5,
      jitterRatio: 0.2,
    });

    assert(target > currentRotation, '目标角度必须更大，动画才会一直向前');
    assert(
      target - currentRotation >= 5 * 360,
      `至少要多转 5 圈，实际 ${(target - currentRotation).toFixed(1)} 度`,
    );
  }
});

test('角度归一化处理负数与多圈', () => {
  equal(normalizeDeg(0), 0);
  equal(normalizeDeg(360), 0);
  equal(normalizeDeg(-90), 270);
  equal(normalizeDeg(725), 5);
});

/* ------------------------------------------------------------ 随机数 */

test('随机整数始终落在区间内', () => {
  for (const max of [1, 2, 3, 7, 20, 24]) {
    for (let i = 0; i < 500; i += 1) {
      const value = randomInt(max);
      assert(Number.isInteger(value), '必须是整数');
      assert(value >= 0 && value < max, `越界：${value} / ${max}`);
    }
  }
});

test('随机分布没有明显偏斜', () => {
  const buckets = 6;
  const rounds = 12000;
  const counts = new Array(buckets).fill(0);

  for (let i = 0; i < rounds; i += 1) counts[randomInt(buckets)] += 1;

  counts.forEach((count, index) => {
    const ratio = count / rounds;
    assert(
      Math.abs(ratio - 1 / buckets) < 0.02,
      `第 ${index} 个结果占比 ${(ratio * 100).toFixed(2)}%，偏离平均值过多`,
    );
  });
});

test('非法上限会抛错', () => {
  for (const value of [0, -3, 1.5, Number.NaN]) {
    let threw = false;
    try {
      randomInt(value);
    } catch {
      threw = true;
    }
    assert(threw, `randomInt(${value}) 应该抛错`);
  }
});

/* ---------------------------------------------------------- 分享编解码 */

test('分享串可以原样还原（含中文与表情）', () => {
  const payload = { v: 1, n: '周五大作战', o: ['火锅🍲', '日料', '在家躺平'] };
  const token = encodeShare(payload);
  assert(typeof token === 'string' && token.length > 0, '应生成 token');
  assert(!/[+/=]/.test(token), 'token 不应包含 + / = 等需要转义的字符');

  const decoded = decodeShare(token);
  equal(JSON.stringify(decoded), JSON.stringify(payload));
});

test('无效的分享串一律返回 null', () => {
  const cases = [
    '',
    '   ',
    '!!!not-base64!!!',
    'a'.repeat(MAX_TOKEN_LENGTH + 1),
    encodeShare(null) === null ? '' : 'x'.repeat(10),
  ];

  for (const value of cases) {
    equal(decodeShare(value), null, `应识别为无效：${value.slice(0, 12)}`);
  }

  // base64 合法但内容不是 JSON
  const notJson = btoa('hello world').replace(/=+$/, '');
  equal(decodeShare(notJson), null);
});

test('超长内容不会被编码成超长链接', () => {
  const huge = { v: 1, n: 'x', o: Array.from({ length: 200 }, () => '很长的选项内容'.repeat(4)) };
  equal(encodeShare(huge), null, '超过上限应返回 null');
});

/* ------------------------------------------------------------ 数据清洗 */

test('选项清洗会去空白、丢空项、截断长度', () => {
  const cleaned = normalizeOptions(['  火锅 ', '', '   ', 'A'.repeat(30), 123, null]);
  equal(cleaned.length, 2);
  equal(cleaned[0], '火锅');
  equal(cleaned[1].length, 20, '超长选项应截断到 20 字');
});

test('选项数量上限为 20', () => {
  const many = Array.from({ length: 35 }, (_, i) => `选项${i}`);
  equal(normalizeOptions(many).length, 20);
});

test('转盘名称会去空白并截断', () => {
  equal(normalizeName('  今天吃什么  '), '今天吃什么');
  equal(normalizeName('A'.repeat(50)).length, 20);
  equal(normalizeName(null), '');
});

/* ---------------------------------------------------------- 重复选项规则 */

test('重复选项检测忽略首尾空格', () => {
  equal(findDuplicateOption(['火锅', ' 火锅 ']), '火锅');
  equal(findDuplicateOption(['  日料', '日料  ']), '日料');
});

test('没有重复或只有空项时返回 null', () => {
  equal(findDuplicateOption(['火锅', '日料']), null);
  equal(findDuplicateOption(['', '  ', '火锅']), null);
  equal(findDuplicateOption([]), null);
  equal(findDuplicateOption(null), null);
});

test('重复判断区分大小写与中间空格', () => {
  equal(findDuplicateOption(['Pizza', 'pizza']), null);
  equal(findDuplicateOption(['火锅 店', '火锅店']), null);
});

/* ------------------------------------------------------------ 分享解析 */

test('只有 1 个选项的分享链接视为无效', () => {
  const token = encodeShare({ v: 1, n: '独苗', o: ['只有一个'] });
  const result = readSharedWheel(`?w=${token}`);
  equal(result.status, 'invalid');
  equal(result.reason, 'options-count');
});

test('分享链接里有重复选项时视为无效', () => {
  const token = encodeShare({ v: 1, n: '重复盘', o: ['火锅', ' 火锅 '] });
  const result = readSharedWheel(`?w=${token}`);
  equal(result.status, 'invalid');
  equal(result.reason, 'duplicate');
});

test('中文与表情的分享链接可以正确解析', () => {
  const token = encodeShare({ v: 1, n: '周末🍿', o: ['看电影🎬', '去露营⛺'] });
  const result = readSharedWheel(`?w=${token}`);
  equal(result.status, 'ok');
  equal(result.name, '周末🍿');
  equal(result.options.length, 2);
  equal(result.options[1], '去露营⛺');
});

test('没有分享参数时返回 none', () => {
  equal(readSharedWheel('').status, 'none');
  equal(readSharedWheel('?x=1').status, 'none');
});

test('存储 key 与迁移表符合规范', () => {
  Object.values(KEYS).forEach((key) => {
    assert(key.startsWith('wdbd:'), `key 必须以 wdbd: 开头：${key}`);
  });
  assert(typeof MIGRATIONS[1] === 'function', 'v1 迁移步骤必须存在');
});

/* -------------------------------------------------------------- 存储上限 */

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

const makeWheels = (count) =>
  Array.from({ length: count }, (_, index) => ({
    id: `w-test-${index}`,
    name: `测试盘${index}`,
    options: ['甲', '乙'],
    updatedAt: 1700000000000,
  }));

test('persistWheels 超过上限时返回 too-many，不静默截断', () => {
  const fake = createFakeStorage();
  setStorageBackend(fake);

  const result = persistWheels(makeWheels(MAX_WHEELS + 1));
  equal(result.ok, false);
  equal(result.error, 'too-many');
  equal(fake.getItem(KEYS.wheelList), null, '超限时一个字节都不该写入');

  setStorageBackend(null);
});

test('persistWheels 正好上限时可以正常写入', () => {
  const fake = createFakeStorage();
  setStorageBackend(fake);

  const wheels = makeWheels(MAX_WHEELS);
  const result = persistWheels(wheels);
  equal(result.ok, true);

  const stored = JSON.parse(fake.getItem(KEYS.wheelList));
  equal(stored.length, MAX_WHEELS);
  equal(stored[0].id, wheels[0].id, '顺序不能被改，最旧的盘不能被挤掉');

  setStorageBackend(null);
});

/* -------------------------------------------------------------- 输出 */

const passed = results.filter((item) => item.ok).length;
const failed = results.length - passed;

console.log('='.repeat(70));
console.log(`转盘逻辑单元测试：${passed}/${results.length} 通过${failed ? `，${failed} 失败` : ''}`);
console.log('='.repeat(70));
results.forEach((item) => {
  console.log(`${item.ok ? '✓' : '✗'} ${item.name}`);
  if (!item.ok) console.log(`    ${item.detail}`);
});

process.exit(failed === 0 ? 0 : 1);
