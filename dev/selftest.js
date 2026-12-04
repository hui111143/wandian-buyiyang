/**
 * 第一阶段自检：在真实浏览器里验证 core 模块与站点骨架
 * 打开 /dev/selftest.html，结果写入 #result，同时给 body 打上 data-selftest。
 */

import { boot } from '/src/js/app.js';
import { KEYS, clearNamespace, migrate, read, setStorageBackend, write } from '/src/js/core/storage.js';
import { ICON_NAMES, icon } from '/src/js/core/icons.js';
import { el, setStaticMarkup } from '/src/js/core/dom.js';
import { toast } from '/src/js/core/toast.js';

// 先显式启动一次，后面的骨架测试才有 DOM 可查（初始化不再靠 import 副作用）
const app = boot();

const results = [];

function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (error) {
    results.push({ name, ok: false, detail: error && error.message ? error.message : String(error) });
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message || '断言失败');
}

function equal(actual, expected, message) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${message || '值不相等'}：得到 ${a}，期望 ${b}`);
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

/* ---------- 存储：读写与容错 ---------- */
test('写入后能原样读回', () => {
  const fake = createFakeStorage();
  setStorageBackend(fake);
  const res = write(KEYS.prefs, { theme: 'cream', count: 2 });
  assert(res.ok, '写入应成功');
  equal(read(KEYS.prefs, null), { theme: 'cream', count: 2 });
});

test('缺失的 key 返回 fallback', () => {
  setStorageBackend(createFakeStorage());
  equal(read(KEYS.recent, []), []);
});

test('JSON 损坏时返回 fallback 且标记 parse', () => {
  const fake = createFakeStorage();
  fake.setItem(KEYS.prefs, '{ 坏掉的 json');
  setStorageBackend(fake);
  equal(read(KEYS.prefs, { ok: true }), { ok: true });
});

test('结构校验不通过时返回 fallback', () => {
  const fake = createFakeStorage();
  fake.setItem(KEYS.wheelList, JSON.stringify({ not: 'array' }));
  setStorageBackend(fake);
  const list = read(KEYS.wheelList, [], Array.isArray);
  equal(list, []);
});

test('写入抛错时返回失败而不是崩溃', () => {
  setStorageBackend({
    getItem: () => null,
    setItem: () => {
      throw new Error('boom');
    },
    removeItem: () => {},
    key: () => null,
    length: 0,
  });
  const res = write(KEYS.prefs, { a: 1 });
  assert(res.ok === false, '应返回失败');
});

test('配额写满时错误类型为 quota', () => {
  const error = new Error('quota');
  error.name = 'QuotaExceededError';
  setStorageBackend({
    getItem: () => null,
    setItem: () => {
      throw error;
    },
    removeItem: () => {},
    key: () => null,
    length: 0,
  });
  equal(write(KEYS.prefs, { a: 1 }).error, 'quota');
});

test('循环引用无法序列化时错误类型为 serialize', () => {
  setStorageBackend(createFakeStorage());
  const circular = {};
  circular.self = circular;
  equal(write(KEYS.prefs, circular).error, 'serialize');
});

/* ---------- 存储：版本迁移 ---------- */
test('首次访问从 0 升到 1，并建立空转盘列表', () => {
  const fake = createFakeStorage();
  setStorageBackend(fake);
  const res = migrate();
  assert(res.ok, '迁移应成功');
  equal([res.from, res.to, res.applied], [0, 1, [1]]);
  equal(read(KEYS.meta, null).schema, 1);
  equal(read(KEYS.wheelList, null), []);
});

test('重复迁移是幂等的，不会重复写入', () => {
  const first = migrate();
  const second = migrate();
  equal([first.from, first.applied.length], [1, 0]);
  equal([second.from, second.applied.length], [1, 0]);
});

test('版本号高于当前程序时不做任何降级', () => {
  const fake = createFakeStorage();
  fake.setItem(KEYS.meta, JSON.stringify({ schema: 99 }));
  setStorageBackend(fake);
  const res = migrate();
  assert(res.ok, '应直接通过');
  equal([res.from, res.to, res.applied], [99, 99, []]);
});

test('迁移中写入失败时不得标记成功', () => {
  const fake = createFakeStorage();
  const originalSetItem = fake.setItem;
  fake.setItem = (key, value) => {
    if (key === KEYS.wheelList) {
      const error = new Error('quota');
      error.name = 'QuotaExceededError';
      throw error;
    }
    return originalSetItem(key, value);
  };
  setStorageBackend(fake);

  const res = migrate();
  assert(res.ok === false, '写入失败时 migrate 必须返回失败');
  equal([res.from, res.to, res.applied], [0, 0, []], '失败时版本号不能推进');
  equal(res.error, 'quota');
  equal(fake.getItem(KEYS.meta), null, '失败时不得写入 wdbd:meta');
});

test('版本号写入失败时报告失败且不标记完成', () => {
  const fake = createFakeStorage();
  const originalSetItem = fake.setItem;
  fake.setItem = (key, value) => {
    if (key === KEYS.meta) {
      const error = new Error('quota');
      error.name = 'QuotaExceededError';
      throw error;
    }
    return originalSetItem(key, value);
  };
  setStorageBackend(fake);

  const res = migrate();
  assert(res.ok === false, '版本号写不进去时必须报失败');
  equal(res.to, 0, '未记录版本号时 to 必须还是 0');
  equal(fake.getItem(KEYS.meta), null);
});

test('写入失败后重试可以正常完成迁移', () => {
  const fake = createFakeStorage();
  const originalSetItem = fake.setItem;
  let failOnce = true;
  fake.setItem = (key, value) => {
    if (key === KEYS.wheelList && failOnce) {
      failOnce = false;
      throw new Error('flaky');
    }
    return originalSetItem(key, value);
  };
  setStorageBackend(fake);

  assert(migrate().ok === false, '第一次应当失败');
  const retry = migrate();
  assert(retry.ok, '第二次应当成功');
  equal([retry.from, retry.to], [0, 1]);
  equal(read(KEYS.meta, null).schema, 1);
});

test('clearNamespace 不碰其他站点/项目的数据', () => {
  const fake = createFakeStorage();
  fake.setItem('other.site', 'keep-me');
  fake.setItem(`${KEYS.wheelList}`, '[]');
  setStorageBackend(fake);
  clearNamespace();
  equal(fake.getItem('other.site'), 'keep-me');
  equal(fake.getItem(KEYS.wheelList), null);
});

/* ---------- 图标与 DOM ---------- */
test('所有图标都能生成合法 SVG', () => {
  ICON_NAMES.forEach((name) => {
    const markup = icon(name);
    assert(markup.startsWith('<svg'), `${name} 未生成 svg`);
    assert(markup.includes('viewBox="0 0 24 24"'), `${name} 缺少 viewBox`);
  });
});

test('未知图标名返回空字符串而不是乱码', () => {
  equal(icon('not-exist'), '');
});

test('文本节点不会被解析成 HTML', () => {
  const node = el('div', { text: '<img src=x onerror="alert(1)">' });
  equal(node.children.length, 0);
  assert(node.textContent.includes('<img'), '应按纯文本保存');
});

test('el() 不再提供 HTML 插入入口', () => {
  const node = el('div', { html: '<b>危险内容</b>' });
  equal(node.children.length, 0, 'html 参数应被忽略');
  equal(node.textContent, '', '不应写入任何内容');
});

test('静态模板接口会拦截可疑片段', () => {
  const host = document.createElement('div');
  let blocked = false;
  try {
    setStaticMarkup(host, '<img src=x onerror=alert(1)>', 'selftest');
  } catch {
    blocked = true;
  }
  assert(blocked, '应拦截带内联事件处理器的模板');
  equal(host.innerHTML, '', '被拦截后不应写入内容');
});

test('静态模板接口能正常插入图标常量', () => {
  const host = document.createElement('div');
  setStaticMarkup(host, icon('check'), 'selftest');
  equal(host.children.length, 1);
  equal(host.firstElementChild.tagName.toLowerCase(), 'svg');
});

/* ---------- 站点骨架 ---------- */
test('页头渲染出 4 个导航项且只有 1 个当前页', () => {
  const links = document.querySelectorAll('.site-nav__link');
  equal(links.length, 4);
  equal(document.querySelectorAll('.site-nav__link[aria-current="page"]').length, 1);
});

test('手机标签栏渲染出 4 个入口', () => {
  equal(document.querySelectorAll('.tabbar__item').length, 4);
});

test('重复调用 boot() 不会重复渲染骨架', () => {
  const before = document.querySelector('.site-nav__link');
  boot();
  const after = document.querySelector('.site-nav__link');
  assert(before === after, '骨架被重复渲染，说明 boot 缺少一次性保护');
});

test('页脚带版本号与本地存储说明', () => {
  const text = document.querySelector('.site-footer').textContent;
  assert(text.includes('v0.1'), '页脚缺少版本号');
  assert(text.includes('浏览器'), '页脚缺少数据说明');
});

test('提示组件能正常插入文本', () => {
  toast('自检提示');
  const node = document.querySelector('.toast');
  assert(node, '未生成 toast');
  assert(node.textContent.includes('自检提示'), 'toast 文案不对');
  node.remove();
});

/* ---------- 收尾：恢复真实存储 ---------- */
setStorageBackend(window.localStorage);

test('启动后本地数据版本为 1', () => {
  assert(app.storageAvailable, '真实 localStorage 不可用');
  equal(app.schema, 1);
});

/* ---------- 输出结果 ---------- */
const passed = results.filter((item) => item.ok).length;
const failed = results.length - passed;

const lines = [
  `第一阶段自检：${passed}/${results.length} 通过${failed ? `，${failed} 失败` : ''}`,
  '----------------------------------------',
  ...results.map((item) =>
    item.ok ? `✓ ${item.name}` : `✗ ${item.name}\n    ${item.detail}`,
  ),
];

document.getElementById('result').textContent = lines.join('\n');
document.body.dataset.selftest = failed === 0 ? 'pass' : 'fail';
document.title = failed === 0 ? `SELFTEST PASS ${passed}/${results.length}` : `SELFTEST FAIL ${passed}/${results.length}`;
