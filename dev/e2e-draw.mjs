/**
 * 幸运抽签页端到端测试（CDP 驱动真实浏览器）
 * ---------------------------------------------------------------------------
 * 用法：node dev/e2e-draw.mjs
 * 前置：npm run dev 已启动（默认 http://127.0.0.1:5173）
 *
 * 端口 9340、独立 profile，与 wheel(9333) / inspiration(9334) 互不干扰。
 * 覆盖：名单解析、抽一个、不重复、随机分组、改名单/改组数作废、
 *       刷新恢复、模式切换、存储失败、drawn 隔离、边界、双端布局。
 *
 * 断言以「页面可见状态 + LocalStorage 实际内容」为准，不看内部函数返回值。
 */

import { launch, goto as navigate, sleep } from './lib/cdp.mjs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173';
const PAGE_URL = `${BASE}/draw.html`;
const PORT = Number(process.env.CDP_PORT || 9340);
const READY = `document.readyState === 'complete' && !!document.getElementById('draw-input')`;
const KEY = 'wdbd:draw:pool';

const results = [];
let session = null;
let browser = null;

async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    process.stdout.write('.');
  } catch (error) {
    results.push({ name, ok: false, detail: error.message });
    process.stdout.write('x');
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
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `${message || '内容不一致'}：得到 ${JSON.stringify(actual)}，期望 ${JSON.stringify(expected)}`,
    );
  }
}

async function goto(url = PAGE_URL, ready = READY) {
  await navigate(session, url, ready);
}

async function waitFor(expression, timeout = 15000) {
  const start = Date.now();
  for (;;) {
    try {
      const value = await session.eval(expression);
      if (value) return value;
    } catch {
      /* 导航中上下文可能销毁 */
    }
    if (Date.now() - start > timeout) throw new Error(`等待超时：${expression}`);
    await sleep(120);
  }
}

const click = (selector) =>
  session.eval(`(() => {
    const node = document.querySelector(${JSON.stringify(selector)});
    if (!node) return 'missing';
    node.click();
    return 'ok';
  })()`);

const setInput = (list) =>
  session.eval(`(() => {
    const el = document.getElementById('draw-input');
    el.value = ${JSON.stringify(list.join('\n'))};
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);

const seed = (pool) =>
  session.eval(
    `localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(JSON.stringify(pool))}); true`,
  );

const pool = () =>
  session.eval(`(() => {
    const raw = localStorage.getItem(${JSON.stringify(KEY)});
    return raw === null ? null : JSON.parse(raw);
  })()`);

const clearToasts = () =>
  session.eval(`document.querySelectorAll('.toast').forEach((n) => n.remove()); true`);

/**
 * 确保页面处于前台可见状态。
 * 后台页面的 setTimeout 会被浏览器节流（先 1s，久了会更长），400ms 防抖会迟到甚至几十秒后才跑，
 * 依赖「输入后等固定时间读 toast」的用例就会假失败。
 * 这里用 Page.bringToFront 把标签页提到前台，并把可能被冻结的页面唤回 active。
 *
 * 注意：浏览器启动时除了我们连的这个页面，还有一个 about:blank，抢焦点时会把我们挤到后台，
 * 所以这个动作不能只做一次，轮询里发现变 hidden 要再做一次。
 */
async function ensureVisible() {
  let state = await session.eval(`document.visibilityState`);
  if (state === 'visible') return state;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await session.send('Page.bringToFront');
      await session.send('Page.setWebLifecycleState', { state: 'active' });
    } catch {
      /* 老版本内核可能不支持，忽略 */
    }
    await sleep(150);
    state = await session.eval(`document.visibilityState`);
    if (state === 'visible') return state;
  }
  return state;
}

/** 轮询等待提示出现，返回拼接后的文本；期间发现页面被挤到后台就重新提到前台 */
async function waitForToast(keyword, timeout = 10000) {
  const start = Date.now();
  for (;;) {
    const text = await session.eval(
      `[...document.querySelectorAll('.toast')].map((n) => n.textContent.trim()).join(' | ')`,
    );
    if (text.includes(keyword)) return text;

    if (Date.now() - start > timeout) {
      const state = await session.eval(`document.visibilityState`);
      throw new Error(`等待提示超时（${timeout}ms，页面 ${state}）：${text}`);
    }

    // 后台标签页的定时器会被节流，这里顺手把页面拉回前台，让挂起的防抖尽快执行
    const state = await session.eval(`document.visibilityState`);
    if (state !== 'visible') await ensureVisible();

    await sleep(120);
  }
}

const snapshot = () =>
  session.eval(`(() => {
    const vis = (id) => {
      const node = document.getElementById(id);
      return Boolean(node) && !node.hidden;
    };
    return {
      input: document.getElementById('draw-input').value,
      count: document.getElementById('draw-count').textContent.trim(),
      note: document.getElementById('draw-note').hidden
        ? ''
        : document.getElementById('draw-note').textContent.trim(),
      card: vis('draw-idle') ? 'idle'
        : vis('draw-result') ? 'result'
        : vis('draw-empty') ? 'empty'
        : vis('draw-groups-result') ? 'groups' : 'none',
      resultName: document.getElementById('draw-result-name').textContent.trim(),
      idleText: document.getElementById('draw-idle-text').textContent.trim(),
      emptyText: document.getElementById('draw-empty-text').textContent.trim(),
      groups: vis('draw-groups-result')
        ? [...document.querySelectorAll('.draw-group')].map((box) => ({
            title: box.querySelector('.draw-group__name').textContent.trim(),
            count: box.querySelector('.draw-group__count').textContent.trim(),
            members: [...box.querySelectorAll('.draw-group__item')].map((n) => n.textContent.trim()),
          }))
        : [],
      groupsDomCount: document.querySelectorAll('.draw-group').length,
      hint: document.getElementById('draw-hint').textContent.trim(),
      pickLabel: document.getElementById('draw-pick-label').textContent.trim(),
      pickDisabled: document.getElementById('draw-pick').disabled,
      activeMode: [...document.querySelectorAll('.segmented__item')]
        .filter((b) => b.getAttribute('aria-pressed') === 'true')
        .map((b) => b.dataset.mode),
      groupPanelHidden: document.getElementById('draw-groups').hidden,
      groupCount: document.getElementById('group-count').textContent.trim(),
      plusDisabled: document.getElementById('group-plus').disabled,
      minusDisabled: document.getElementById('group-minus').disabled,
      labels: [
        document.getElementById('stat-label-drawn').textContent.trim(),
        document.getElementById('stat-label-left').textContent.trim(),
      ],
      stats: [
        document.getElementById('stat-total').textContent.trim(),
        document.getElementById('stat-drawn').textContent.trim(),
        document.getElementById('stat-left').textContent.trim(),
      ],
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      columns: getComputedStyle(document.getElementById('draw-groups-grid'))
        .gridTemplateColumns.split(' ').filter(Boolean).length,
    };
  })()`);

/**
 * 干净的加载：先导航一次把上一页遗留的 pending 冲掉，
 * 再 seed，再导航。否则 pagehide 的尽力保存会覆盖 seed 的数据。
 */
async function load(nextPool, ready = READY) {
  await goto();
  if (nextPool) await seed(nextPool);
  await goto(PAGE_URL, ready);
  // 每次加载后都确保页面在前台：后台标签页的定时器会被节流，防抖类断言会假失败
  await ensureVisible();
}

const makePool = (overrides = {}) => ({
  items: ['张三', '李四', '王五', '赵六'],
  drawn: [],
  mode: 'repeat',
  groups: 2,
  groupResult: [],
  updatedAt: 1764990000000,
  ...overrides,
});

const setMode = async (key) => {
  const status = await click(`.segmented__item[data-mode="${key}"]`);
  equal(status, 'ok', `切换模式 ${key}`);
  await sleep(320);
};

const setGroups = async (target) => {
  for (let i = 0; i < 14; i += 1) {
    const current = Number((await snapshot()).groupCount);
    if (current === target) return;
    equal(await click(current < target ? '#group-plus' : '#group-minus'), 'ok', '调整组数');
    await sleep(130);
  }
  throw new Error(`组数没能调到 ${target}`);
};

const pickAndWait = async () => {
  equal(await click('#draw-pick'), 'ok', '点击主按钮');
  await waitFor(
    `!document.getElementById('draw-result').hidden || !document.getElementById('draw-groups-result').hidden`,
  );
  await sleep(620);
};

const totals = (groups) => groups.flatMap((g) => g.members);

const sizes = (groups) => groups.map((g) => g.members.length);

/* ---------------------------------------------------------------- 主流程 */

try {
  ({ browser, session } = await launch({
    port: PORT,
    profilePrefix: 'e2e-draw',
    startUrl: PAGE_URL,
  }));

  /* =============================================== 1. 名单解析与页面状态 */
  await test('名单解析：多行输入、去重、空白行与页脚提示', async () => {
    await load(makePool({ items: [] }));

    await setInput(['张三', '李四', '王五', '赵六', '钱七', '孙八']);
    await sleep(320);
    let s = await snapshot();
    equal(s.count, '共 6 个', '名单计数');
    equal(s.stats[0], '6', '总人数');
    equal(s.pickLabel, '抽一个', '主按钮文案');
    equal(s.pickDisabled, false, '有名单时按钮可用');
    equal(s.input.split('\n').length, 6, '输入框保留 6 行');
    equal(s.card, 'idle', '初始是待机态');

    await setInput(['张三', '张三', '', '李四']);
    await sleep(320);
    s = await snapshot();
    equal(s.count, '共 2 个', '重复项被去掉');
    assert(s.note.includes('重复'), `应提示去重：${s.note}`);
  });

  /* ==================================================== 2. 抽一个 */
  await test('抽一个：点击后显示名单内的结果', async () => {
    const names = ['张三', '李四', '王五', '赵六', '钱七', '孙八'];
    await load(makePool({ items: names }));

    await pickAndWait();
    const s = await snapshot();
    equal(s.card, 'result', '结果卡可见');
    assert(names.includes(s.resultName), `结果应来自名单：${s.resultName}`);
    equal(s.pickLabel, '抽一个', '按钮文案不变');
  });

  /* ================================================ 3. 不重复抽取 */
  await test('不重复：抽中即从剩余池移除，抽完进空态，重置后恢复', async () => {
    const names = ['甲', '乙', '丙', '丁'];
    await load(makePool({ items: names, mode: 'unique', drawn: [] }));

    await pickAndWait();
    let s = await snapshot();
    equal(s.stats[1], '1', '已抽 1');
    equal(s.stats[2], '3', '剩余 3');
    let stored = await pool();
    equal(stored.drawn.length, 1, '存储里记录了 1 个已抽');
    assert(names.includes(stored.drawn[0]), '已抽记录来自名单');

    await pickAndWait();
    await pickAndWait();
    await pickAndWait();
    s = await snapshot();
    equal(s.stats[2], '0', '抽完剩余 0');
    equal(s.pickDisabled, true, '抽完后按钮禁用');
    assert(s.hint.includes('都抽完了'), `应提示都抽完：${s.hint}`);
    equal(s.card, 'result', '最后一人结果仍显示');

    await load(makePool({ items: names, mode: 'unique', drawn: [...names] }));
    s = await snapshot();
    equal(s.card, 'empty', '刷新后显示抽完空态');
    assert(s.emptyText.includes('都抽完了'), `空态文案：${s.emptyText}`);

    equal(await click('#draw-reset'), 'ok', '点击重置');
    await sleep(420);
    s = await snapshot();
    equal(s.stats[1], '0', '重置后已抽 0');
    equal(s.stats[2], '4', '重置后剩余 4');
    equal(s.pickDisabled, false, '重置后可以再抽');
    equal((await pool()).drawn.length, 0, '存储里的已抽记录被清空');
  });

  /* ==================================================== 4. 随机分组 */
  await test('随机分组：4 人 2 组与 5 人 2 组，成员完整且人数均衡', async () => {
    const four = ['甲', '乙', '丙', '丁'];
    await load(makePool({ items: four, mode: 'group', groups: 2 }));

    await pickAndWait();
    let s = await snapshot();
    equal(s.card, 'groups', '显示分组结果');
    equal(s.groups.length, 2, '分成 2 组');
    deepEqual(totals(s.groups).sort(), [...four].sort(), '4 人各出现一次');
    equal(new Set(totals(s.groups)).size, 4, '没有重复成员');
    equal(sizes(s.groups).sort().join(','), '2,2', '每组 2 人');
    equal(s.groups.map((g) => g.count).join(','), '2 人,2 人', '每组人数标注');
    equal(s.groups[0].title, '第 1 组', '组名');
    equal(s.stats[0], '4', '状态面板总人数');
    equal(s.stats[1], '2', '状态面板组数');
    equal(s.labels[0], '组数', '状态面板标签');

    const five = ['甲', '乙', '丙', '丁', '戊'];
    await load(makePool({ items: five, mode: 'group', groups: 2 }));
    await pickAndWait();
    s = await snapshot();
    deepEqual(totals(s.groups).sort(), [...five].sort(), '5 人各出现一次');
    const sz = sizes(s.groups).sort();
    equal(sz.join(','), '2,3', '5 人分成 3 + 2');
    assert(Math.abs(sz[0] - sz[1]) <= 1, '两组人数最多差 1');
    equal(s.stats[2], '2–3', '状态面板每组显示 2–3');
  });

  /* ========================================= 5. 改名单后旧分组立即失效 */
  await test('改名单：旧分组立即失效，落盘后存储里的结果被清空', async () => {
    const names = ['甲', '乙', '丙', '丁'];
    await load(makePool({ items: names, mode: 'group', groups: 2 }));
    await pickAndWait();
    equal((await snapshot()).card, 'groups', '先有分组结果');

    await setInput([...names, '戊']);
    await sleep(160);
    let s = await snapshot();
    equal(s.card, 'idle', '一改名单就退回待机');
    assert(
      s.hint.includes('重新分') || s.hint.includes('名单有改动'),
      `提示应说明需要重新分：${s.hint}`,
    );

    await sleep(620);
    s = await snapshot();
    equal(s.card, 'idle', '落盘后仍是待机');
    const stored = await pool();
    equal(stored.groupResult.length, 0, '存储里的旧分组被清空');
    deepEqual(stored.items, [...names, '戊'], '新名单已持久化');
  });

  /* ================================== 6. 改组数后失效并重新分组 */
  await test('改组数：旧分组失效，重新分组得到新的组数', async () => {
    const names = ['甲', '乙', '丙', '丁', '戊', '己'];
    await load(makePool({ items: names, mode: 'group', groups: 2 }));
    await pickAndWait();
    equal((await snapshot()).groups.length, 2, '先分成 2 组');

    equal(await click('#group-plus'), 'ok', '点加号');
    await sleep(420);
    let s = await snapshot();
    equal(s.groupCount, '3', '组数变成 3');
    equal(s.card, 'idle', '卡片退回待机');
    equal((await pool()).groupResult.length, 0, '存储里的旧分组被清空');

    await pickAndWait();
    s = await snapshot();
    equal(s.groups.length, 3, '重新分成 3 组');
    deepEqual(totals(s.groups).sort(), [...names].sort(), '6 人各出现一次');
    equal(sizes(s.groups).sort().join(','), '2,2,2', '每组 2 人');
  });

  /* ==================================================== 7. 刷新恢复 */
  await test('刷新恢复：分组结果与不重复进度都能还原', async () => {
    const names = ['甲', '乙', '丙', '丁'];
    await load(makePool({ items: names, mode: 'group', groups: 2 }));
    await pickAndWait();
    const before = await snapshot();

    await goto();
    const after = await snapshot();
    equal(after.card, 'groups', '刷新后仍显示分组');
    equal(after.groups.length, 2, '组数保持');
    deepEqual(totals(after.groups).sort(), totals(before.groups).sort(), '成员与刷新前一致');
    equal(after.groupCount, '2', '组数控件还原');

    const uniqueNames = ['一', '二', '三', '四'];
    await load(makePool({ items: uniqueNames, mode: 'unique', drawn: ['一', '二'] }));
    const u = await snapshot();
    equal(u.activeMode[0], 'unique', '模式还原为不重复');
    equal(u.stats[1], '2', '已抽 2');
    equal(u.stats[2], '2', '剩余 2');
    assert(u.idleText.includes('上次已经抽了 2 个'), `应提示上次进度：${u.idleText}`);
  });

  /* ==================================================== 8. 模式切换 */
  await test('模式切换：名单不丢，各模式结果不串用', async () => {
    const names = ['甲', '乙', '丙', '丁'];
    await load(makePool({ items: names, mode: 'group', groups: 2 }));
    await pickAndWait();
    equal((await snapshot()).card, 'groups', '先在分组模式出结果');

    await setMode('repeat');
    let s = await snapshot();
    equal(s.activeMode[0], 'repeat', '切到抽一个');
    equal(s.card, 'idle', '分组结果不再显示');
    equal(s.groupPanelHidden, true, '组数控件隐藏');
    equal(s.pickLabel, '抽一个', '按钮回到抽一个');
    deepEqual(s.input.split('\n'), names, '名单没有丢');

    await pickAndWait();
    s = await snapshot();
    equal(s.card, 'result', '抽一个能出结果');
    assert(names.includes(s.resultName), '结果来自名单');

    await setMode('unique');
    s = await snapshot();
    equal(s.card, 'idle', '切到不重复回到待机');
    equal(s.stats[1], '0', '不重复的已抽是独立的');

    await setMode('group');
    s = await snapshot();
    equal(s.card, 'groups', '切回分组仍显示已保存的分组');
    deepEqual(totals(s.groups).sort(), [...names].sort(), '分组内容正确');
    equal(s.pickLabel, '开始分组', '按钮文案切回分组');
  });

  /* ==================================================== 9. 存储失败 */
  await test('存储失败：名单保存失败不产生假成功', async () => {
    await load(makePool({ items: ['旧一', '旧二'], mode: 'repeat' }));
    const visibility = await ensureVisible();
    if (visibility !== 'visible') {
      // 不因此判失败：下面的轮询本身就能覆盖节流，这里只留痕便于排查
      console.log(`\n[注意] 用例开始时页面仍为 ${visibility}`);
    }
    await session.eval(`(() => {
      window.__orig = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (k === ${JSON.stringify(KEY)}) {
          const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e;
        }
        return window.__orig.call(this, k, v);
      };
      return true;
    })()`);
    await clearToasts();

    await setInput(['新一', '新二', '新三']);

    // 不再固定 sleep，改成有上限的轮询；后台节流时也能等到
    const text = await waitForToast('没能保存');
    const s = await snapshot();
    equal(s.input.split('\n').length, 3, '输入内容没有丢');
    assert(s.hint.includes('没能保存'), `提示条应常驻失败原因：${s.hint}`);
    deepEqual((await pool()).items, ['旧一', '旧二'], '存储没有被改写');
    assert(text.length > 0, '提示文本不应为空');

    await session.eval(`Storage.prototype.setItem = window.__orig; true`);
  });

  await test('存储失败：分组写入失败不出现假分组', async () => {
    const names = ['甲', '乙', '丙', '丁'];
    await load(makePool({ items: names, mode: 'group', groups: 2 }));
    await ensureVisible();
    // 名单保存照常成功，只让带分组结果的写入失败
    await session.eval(`(() => {
      window.__orig = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (k === ${JSON.stringify(KEY)} && v.includes('"groupResult":[["')) {
          const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e;
        }
        return window.__orig.call(this, k, v);
      };
      return true;
    })()`);
    await clearToasts();

    equal(await click('#draw-pick'), 'ok', '点击开始分组');
    const text = await waitForToast('没能保存');

    const s = await snapshot();
    equal(s.card, 'idle', '页面没有切到分组结果');
    equal(s.groups.length, 0, '没有渲染任何分组卡');
    equal(s.groupsDomCount, 0, '分组卡片容器里没有内容');
    equal(
      await session.eval(`document.getElementById('draw-groups-result').hidden`),
      true,
      '分组结果容器保持隐藏',
    );
    equal((await pool()).groupResult.length, 0, '存储里没有写入分组');
    assert(text.includes('没能保存'), `应有错误提示：${text}`);

    await session.eval(`Storage.prototype.setItem = window.__orig; true`);
  });

  /* =================================================== 10. drawn 隔离 */
  await test('分组不影响不重复抽取的已抽记录', async () => {
    const names = ['甲', '乙', '丙', '丁'];
    await load(makePool({ items: names, mode: 'unique', drawn: ['甲', '乙'] }));

    await setMode('group');
    await pickAndWait();
    const s = await snapshot();
    equal(s.card, 'groups', '分组成功');
    const stored = await pool();
    deepEqual(stored.drawn, ['甲', '乙'], '已抽记录保持原样');
    equal(stored.groupResult.length, 2, '分组结果已落盘');

    await setMode('unique');
    const after = await snapshot();
    equal(after.stats[1], '2', '切回不重复，已抽仍是 2');
    equal(after.stats[2], '2', '剩余仍是 2');
  });

  /* ==================================================== 11. 边界情况 */
  await test('边界：空名单不可抽，且给出提示', async () => {
    await load(makePool({ items: ['甲', '乙'] }));
    await setInput([]);
    await sleep(320);

    const s = await snapshot();
    equal(s.pickDisabled, true, '空名单按钮禁用');
    equal(s.card, 'idle', '显示待机卡');
    assert(s.idleText.includes('填几个名字'), `待机文案：${s.idleText}`);
    assert(s.hint.includes('先在上面填'), `提示文案：${s.hint}`);
    equal(s.stats[0], '0', '总人数 0');
  });

  await test('边界：单人名单 / 组数超过人数 / 组数为 1', async () => {
    await load(makePool({ items: ['独苗'], mode: 'group', groups: 2 }));

    let s = await snapshot();
    equal(s.pickDisabled, true, '1 人不能分 2 组');
    assert(s.hint.includes('组数不能超过人数'), `提示：${s.hint}`);
    equal(s.plusDisabled, true, '加号被禁用');

    equal(await click('#group-minus'), 'ok', '减到 1 组');
    await sleep(420);
    s = await snapshot();
    equal(s.groupCount, '1', '组数变成 1');
    equal(s.pickDisabled, false, '1 人 1 组可以分');

    await pickAndWait();
    s = await snapshot();
    equal(s.groups.length, 1, '分成 1 组');
    deepEqual(totals(s.groups), ['独苗'], '成员正确');
  });

  await test('边界：组数上限为 10', async () => {
    const many = Array.from({ length: 15 }, (_, i) => `人${i + 1}`);
    await load(makePool({ items: many, mode: 'group', groups: 2 }));

    await setGroups(10);
    const s = await snapshot();
    equal(s.groupCount, '10', '组数到 10');
    equal(s.plusDisabled, true, '加号禁用');

    await pickAndWait();
    const after = await snapshot();
    equal(after.groups.length, 10, '分成 10 组');
    deepEqual(totals(after.groups).sort(), [...many].sort(), '15 人各出现一次');
    const sz = sizes(after.groups).sort();
    assert(sz[sz.length - 1] - sz[0] <= 1, `各组人数差不超过 1：${sz.join('/')}`);
  });

  await test('边界：5 人分 1 组时全部在同一组', async () => {
    const names = ['甲', '乙', '丙', '丁', '戊'];
    await load(makePool({ items: names, mode: 'group', groups: 2 }));
    await setGroups(1);
    await pickAndWait();

    const s = await snapshot();
    equal(s.groups.length, 1, '只有 1 组');
    deepEqual(s.groups[0].members.slice().sort(), [...names].sort(), '5 人都在这一组');
    equal(s.groups[0].count, '5 人', '人数标注');
  });

  /* ==================================================== 12. 布局 */
  await test('布局：桌面与手机宽度无横向溢出，分组结果正确排布', async () => {
    const names = Array.from({ length: 8 }, (_, i) => `成员${i + 1}`);
    await load(makePool({ items: names, mode: 'group', groups: 3 }));
    await pickAndWait();

    await session.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await goto(PAGE_URL, `document.querySelectorAll('.draw-group').length > 0`);
    let s = await snapshot();
    assert(s.scrollWidth <= s.clientWidth + 1, `桌面横向溢出：${s.scrollWidth}/${s.clientWidth}`);
    equal(s.card, 'groups', '桌面显示分组结果');
    assert(s.columns >= 2, `桌面应为多列：${s.columns}`);
    equal(s.groups.length, 3, '桌面三组都在');

    await session.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await goto(PAGE_URL, `document.querySelectorAll('.draw-group').length > 0`);
    s = await snapshot();
    assert(s.scrollWidth <= s.clientWidth + 1, `手机横向溢出：${s.scrollWidth}/${s.clientWidth}`);
    equal(s.columns, 1, '手机端纵向堆叠');
    equal(s.groups.length, 3, '手机端三组都在');

    equal(session.pageErrors().length, 0, `控制台不应有错误：${session.pageErrors().join(' | ')}`);
  });
} catch (error) {
  results.push({ name: '测试执行中断', ok: false, detail: error.stack || String(error) });
} finally {
  if (session) session.close();
  if (browser) browser.kill();
}

/* ---------------------------------------------------------------- 输出 */

const passed = results.filter((item) => item.ok).length;
const failed = results.length - passed;

console.log('\n');
console.log('='.repeat(70));
console.log(`抽签页端到端测试：${passed}/${results.length} 通过${failed ? `，${failed} 失败` : ''}`);
console.log('='.repeat(70));

results.forEach((item) => {
  console.log(`${item.ok ? '✓' : '✗'} ${item.name}`);
  if (!item.ok) console.log(`    ${item.detail}`);
});

process.exit(failed === 0 ? 0 : 1);
