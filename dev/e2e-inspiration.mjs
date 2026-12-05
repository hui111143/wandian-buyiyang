/**
 * 今日灵感页端到端测试（CDP 驱动真实浏览器）
 * ---------------------------------------------------------------------------
 * 用法：node dev/e2e-inspiration.mjs
 * 前置：npm run dev 已启动（默认 http://127.0.0.1:5173）
 *
 * 端口 9334、独立 profile，与 e2e-wheel.mjs（9333）互不干扰。
 * 覆盖：基础抽卡、分类筛选、动画竞态、收藏与持久化、存储失败、脏数据清洗、
 *       reduced-motion、桌面与手机布局。
 */

import { launch, goto as navigate, sleep } from './lib/cdp.mjs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173';
const PAGE_URL = `${BASE}/inspiration.html`;
const PORT = Number(process.env.CDP_PORT || 9334);
const READY = `document.readyState === 'complete' && !!document.getElementById('inspiration-next')`;
const FAV_KEY = 'wdbd:inspiration:favorites';
const FILTER_KEY = 'wdbd:inspiration:filter';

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

async function goto(url = PAGE_URL) {
  await navigate(session, url, READY);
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

const clickCat = (key) => click(`.segmented__item[data-cat="${key}"]`);

const setOnlyFavorites = (checked) =>
  session.eval(`(() => {
    const el = document.getElementById('favorites-only');
    el.checked = ${checked ? 'true' : 'false'};
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return 'ok';
  })()`);

/** 预置收藏并重载页面 */
async function seedFavorites(ids) {
  await session.eval(`localStorage.setItem(${JSON.stringify(FAV_KEY)}, ${JSON.stringify(JSON.stringify(ids))}); 'ok'`);
  await goto();
}

const snap = () =>
  session.eval(`(() => ({
    phase: document.getElementById('inspiration-card').hidden
      ? (document.getElementById('inspiration-empty').hidden ? 'intro' : 'empty')
      : 'result',
    text: document.getElementById('inspiration-text').textContent.trim(),
    cat: document.getElementById('inspiration-cat').textContent.trim(),
    pressed: document.querySelector('.segmented__item[aria-pressed="true"]')?.dataset.cat || '',
    count: document.getElementById('favorites-count').textContent.trim(),
    listCount: document.querySelectorAll('.favorites-item').length,
    emptyText: document.getElementById('inspiration-empty-text').textContent.trim(),
    onlyFav: document.getElementById('favorites-only').checked,
    nextLabel: document.getElementById('inspiration-next-label').textContent.trim(),
    nextDisabled: document.getElementById('inspiration-next').disabled,
    favLabel: document.getElementById('inspiration-fav-label').textContent.trim(),
    favPressed: document.getElementById('inspiration-fav').getAttribute('aria-pressed'),
    favDisabled: document.getElementById('inspiration-fav').disabled,
    stored: (() => { try { return JSON.parse(localStorage.getItem(${JSON.stringify(FAV_KEY)}) || '[]'); } catch { return 'parse-error'; } })(),
  }))()`);

const WALK_TEXTS = ['绕小区走一圈，数数路上有几只猫', '出门拍三张同一个颜色的东西'];
const TALK_TEXT = '给三个月没联系的朋友发条消息';

/* ---------------------------------------------------------------- 主流程 */

try {
  ({ browser, session } = await launch({
    port: PORT,
    profilePrefix: 'e2e-inspiration',
    startUrl: `${BASE}/inspiration.html`,
  }));
  await goto();
  await session.eval('localStorage.clear(); "cleared"');
  await goto();

  /* ---------- A. 基础抽卡 ---------- */

  await test('初次进入只显示提示卡', async () => {
    const s = await snap();
    equal(s.phase, 'intro', '应停在提示卡');
    equal(s.nextLabel, '给我一点灵感');
    equal(s.favDisabled, true, '未生成时收藏按钮应禁用');
    equal(s.count, '0');
    equal(s.pressed, 'all', '默认选中「全部」');
    const filterCount = await session.eval(`document.querySelectorAll('.segmented__item').length`);
    equal(filterCount, 6, '分类应为 全部 + 5 个');
  });

  await test('点击生成后显示有效灵感', async () => {
    await click('#inspiration-next');
    await sleep(450);
    const s = await snap();
    equal(s.phase, 'result');
    assert(s.text.length >= 8, `内容过短：${s.text}`);
    assert(s.cat.length > 0, '分类角标不应为空');
    equal(s.nextLabel, '再来一条', '按钮文案应切换');
    equal(s.favDisabled, false, '生成后收藏按钮应可用');
    equal(s.favLabel, '收藏');
  });

  await test('连续生成 6 次，相邻不重复', async () => {
    const texts = [await session.eval(`document.getElementById('inspiration-text').textContent.trim()`)];
    for (let i = 0; i < 5; i += 1) {
      await click('#inspiration-next');
      await sleep(400);
      texts.push(await session.eval(`document.getElementById('inspiration-text').textContent.trim()`));
    }
    for (let i = 1; i < texts.length; i += 1) {
      assert(texts[i] !== texts[i - 1], `第 ${i} 次与上一次重复：${texts[i]}`);
    }
    assert(texts.every((t) => t.length >= 8), '每次都应有内容');
  });

  await test('切换分类后结果属于当前分类', async () => {
    await clickCat('walk');
    await sleep(450);
    for (let i = 0; i < 3; i += 1) {
      await click('#inspiration-next');
      await sleep(400);
      const s = await snap();
      equal(s.cat, '出门走走', `第 ${i + 1} 次分类不对`);
      equal(s.pressed, 'walk');
    }
  });

  await test('动画期间连续切换分类，选中与结果一致', async () => {
    // 生成后立刻切三次分类，每次都在 320ms 动画窗口内
    await click('#inspiration-next');
    await sleep(50);
    await clickCat('make');
    await sleep(40);
    await clickCat('rest');
    await sleep(40);
    await clickCat('talk');
    await sleep(500);

    const s = await snap();
    equal(s.pressed, 'talk', '选中态应是最后一个分类');
    equal(s.cat, '找人聊聊', '卡片内容应属于最后一个分类');
  });

  await test('连续快速点击生成不产生竞态', async () => {
    session.clearEvents();
    await clickCat('all');
    await sleep(450);

    await session.eval(`(() => {
      const btn = document.getElementById('inspiration-next');
      for (let i = 0; i < 5; i += 1) btn.click();
      return true;
    })()`);
    await sleep(500);

    const s = await snap();
    equal(s.phase, 'result', '连点后仍应有内容');
    assert(s.text.length >= 8, '内容不应为空');
    assert(s.cat.length > 0, '分类角标应存在');
    equal(session.pageErrors().length, 0, `不应有控制台错误：${session.pageErrors().join(' | ')}`);
  });

  /* ---------- B. 收藏 ---------- */

  await test('收藏与取消收藏', async () => {
    await seedFavorites([]);
    await click('#inspiration-next');
    await sleep(450);

    await click('#inspiration-fav');
    await sleep(250);
    let s = await snap();
    equal(s.count, '1', '收藏后计数应为 1');
    equal(s.favLabel, '已收藏');
    equal(s.favPressed, 'true');
    equal(s.listCount, 1, '收藏列表应有一条');

    await click('#inspiration-fav');
    await sleep(250);
    s = await snap();
    equal(s.count, '0', '取消后计数应为 0');
    equal(s.favLabel, '收藏');
    equal(s.listCount, 0);
  });

  await test('刷新页面后收藏保留', async () => {
    await seedFavorites([]);
    await click('#inspiration-next');
    await sleep(450);
    const text = (await snap()).text;
    await click('#inspiration-fav');
    await sleep(250);

    await goto();
    const s = await snap();
    equal(s.count, '1', '刷新后收藏应保留');
    equal(s.listCount, 1);
    equal(s.phase, 'intro', '刷新后应回到提示卡');
    const storedText = await session.eval(
      `document.querySelector('.favorites-item')?.textContent.trim() || ''`,
    );
    assert(storedText.includes(text.slice(0, 6)), `收藏内容不对：${storedText} / ${text}`);
  });

  await test('只看收藏能正确过滤', async () => {
    await seedFavorites(['walk-01', 'walk-09', 'talk-01']);
    await setOnlyFavorites(true);
    await sleep(500);

    const s = await snap();
    equal(s.phase, 'result');
    assert(
      WALK_TEXTS.includes(s.text) || s.text === TALK_TEXT,
      `抽到了收藏之外的内容：${s.text}`,
    );
    equal(s.onlyFav, true);
  });

  await test('取消当前收藏后立即换成其他收藏', async () => {
    await clickCat('walk');
    await sleep(500);
    const before = (await snap()).text;

    await click('#inspiration-fav');
    await sleep(550);
    const s = await snap();
    equal(s.count, '2', '取消后应剩两条');
    assert(s.text !== before, `卡片没有换：${s.text}`);
    assert(WALK_TEXTS.includes(s.text), `新内容不在该分类收藏里：${s.text}`);
  });

  await test('取消该分类最后一条收藏后显示空态', async () => {
    await click('#inspiration-fav');
    await sleep(550);
    const s = await snap();
    equal(s.phase, 'empty', '该分类已无收藏，应显示空态');
    equal(s.count, '1', '计数只算全局有效收藏（剩 talk-01）');
    equal(s.nextDisabled, true, '空态时抽卡按钮应禁用');
  });

  await test('分类与只看收藏交叉组合', async () => {
    // 承接上一项：只看收藏开着，排班为 rest 无、walk 无、talk 有
    await clickCat('rest');
    await sleep(500);
    let s = await snap();
    equal(s.phase, 'empty', '放松充电没有收藏，应为空态');

    await clickCat('talk');
    await sleep(500);
    s = await snap();
    equal(s.phase, 'result', '找人聊聊有 1 条收藏');
    equal(s.cat, '找人聊聊');
    equal(s.text, TALK_TEXT);
    equal(s.favLabel, '已收藏');

    await clickCat('walk');
    await sleep(500);
    s = await snap();
    equal(s.phase, 'empty', '出门走走的收藏已被取消，应为空态');
  });

  await test('关闭只看收藏后候选池恢复整个分类', async () => {
    await clickCat('talk');
    await sleep(500);
    await setOnlyFavorites(false);
    await sleep(500);

    const s = await snap();
    equal(s.phase, 'result');
    equal(s.pressed, 'talk');

    const texts = new Set();
    for (let i = 0; i < 8; i += 1) {
      await click('#inspiration-next');
      await sleep(400);
      const cur = await snap();
      equal(cur.cat, '找人聊聊', `第 ${i + 1} 次分类不对`);
      texts.add(cur.text);
    }
    assert(texts.size > 1, `内容始终只有一种，候选池可能没恢复：${[...texts].join(' / ')}`);
  });

  await test('无效、重复、非字符串收藏数据被清洗', async () => {
    await session.eval(
      `localStorage.setItem(${JSON.stringify(FAV_KEY)}, JSON.stringify(['walk-01', 'ghost-id', 'walk-01', 42, 'rest-05'])); 'ok'`,
    );
    await goto();

    const s = await snap();
    equal(s.count, '2', '只看有效 id 计数');
    equal(s.listCount, 2, '列表只显示有效项');
    assert(s.stored.length === 5, '原始脏数据不应被主动回写');

    // 清洗后仍然可以正常收藏（顺带把脏数据写回干净版本）
    await click('#inspiration-next');
    await sleep(450);
    await click('#inspiration-fav');
    await sleep(300);
    const after = await snap();
    equal(after.count, '3', '在清洗结果上继续收藏');
    assert(
      after.stored.every((id) => typeof id === 'string' && id !== 'ghost-id'),
      `写回后不应包含脏数据：${JSON.stringify(after.stored)}`,
    );
  });

  /* ---------- C. 存储与边界 ---------- */

  await test('写入失败时收藏不产生假成功', async () => {
    await seedFavorites([]);
    await click('#inspiration-next');
    await sleep(450);
    const before = await snap();

    await session.eval(`(() => {
      window.__origSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === ${JSON.stringify(FAV_KEY)}) {
          const error = new Error('blocked');
          error.name = 'QuotaExceededError';
          throw error;
        }
        return window.__origSetItem.call(this, key, value);
      };
      return 'patched';
    })()`);

    await click('#inspiration-fav');
    await sleep(350);
    const s = await snap();
    const toast = await session.eval(
      `[...document.querySelectorAll('.toast--error')].map((n) => n.textContent.trim()).join(' | ')`,
    );

    equal(s.count, before.count, '计数不应变化');
    equal(s.favLabel, before.favLabel, '按钮文案应回滚');
    equal(s.favPressed, before.favPressed, 'aria-pressed 应回滚');
    assert(toast.includes('存储') || toast.includes('失败'), `缺少失败提示：${toast}`);
  });

  await test('存储恢复后可以重新收藏', async () => {
    await session.eval(
      `(() => { Storage.prototype.setItem = window.__origSetItem; window.__origSetItem = null; return 'restored'; })()`,
    );
    await click('#inspiration-fav');
    await sleep(300);
    const s = await snap();
    equal(s.count, '1', '恢复后应能收藏成功');
    equal(s.favLabel, '已收藏');
  });

  await test('当前分类无收藏但其他分类有，空态文案与计数正确', async () => {
    await seedFavorites(['talk-01']);
    await clickCat('walk');
    await sleep(450);
    await setOnlyFavorites(true);
    await sleep(500);

    const s = await snap();
    equal(s.phase, 'empty');
    equal(s.count, '1', '计数应是全局有效收藏数');
    assert(
      s.emptyText.includes('这个分类下'),
      `全局有收藏时，空态应指明是当前分类没有：${s.emptyText}`,
    );
    equal(s.nextDisabled, true);
  });

  /* ---------- D. 展示与设备 ---------- */

  await test('reduced-motion 下走低动态路径', async () => {
    await session.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    });
    await goto();

    const motion = await session.eval(`document.documentElement.dataset.motion`);
    equal(motion, 'reduce', '应写入 data-motion=reduce');

    await click('#inspiration-next');
    await sleep(450);
    const s = await snap();
    equal(s.phase, 'result', '低动态下仍应正常生成');
    assert(s.text.length >= 8);

    const hasAnimation = await session.eval(
      `getComputedStyle(document.getElementById('inspiration-card')).animationName`,
    );
    assert(
      hasAnimation === 'inspiration-fade' || hasAnimation === 'none',
      `低动态下不应播放位移动画：${hasAnimation}`,
    );

    await session.send('Emulation.setEmulatedMedia', { features: [] });
  });

  await test('手机 390px 布局正常', async () => {
    await session.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await goto();
    await click('#inspiration-next');
    await sleep(450);

    const layout = await session.eval(`(() => {
      const card = document.getElementById('inspiration-card').getBoundingClientRect();
      const next = document.getElementById('inspiration-next').getBoundingClientRect();
      return {
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        cardVisible: card.width > 0 && card.height > 0,
        cardRight: Math.round(card.right),
        nextVisible: next.height > 0,
        tabbarVisible: getComputedStyle(document.querySelector('.tabbar')).display !== 'none',
      };
    })()`);

    assert(
      layout.scrollWidth <= layout.clientWidth + 1,
      `出现横向溢出：${layout.scrollWidth} > ${layout.clientWidth}`,
    );
    equal(layout.cardVisible, true, '卡片应可见');
    equal(layout.nextVisible, true, '按钮应可见');
    equal(layout.tabbarVisible, true, '底部标签栏应可见');
    assert(layout.cardRight <= 390, `卡片超出视口：${layout.cardRight}`);
  });

  await test('桌面视口关键区域无溢出或重叠', async () => {
    await session.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    session.clearEvents(); // 只关心本次桌面加载之后的错误
    await goto();
    await click('#inspiration-next');
    await sleep(450);

    const layout = await session.eval(`(() => {
      const doc = document.documentElement;
      const panel = document.querySelector('.inspiration-panel').getBoundingClientRect();
      const side = document.querySelector('.inspiration-side').getBoundingClientRect();
      const card = document.getElementById('inspiration-card').getBoundingClientRect();
      const actions = document.querySelector('.inspiration-actions').getBoundingClientRect();
      return {
        scrollWidth: doc.scrollWidth,
        clientWidth: doc.clientWidth,
        panelRight: Math.round(panel.right),
        sideLeft: Math.round(side.left),
        cardBottom: Math.round(card.bottom),
        actionsTop: Math.round(actions.top),
        cardWidth: Math.round(card.width),
      };
    })()`);

    assert(
      layout.scrollWidth <= layout.clientWidth + 1,
      `桌面出现横向溢出：${layout.scrollWidth} > ${layout.clientWidth}`,
    );
    assert(layout.sideLeft >= layout.panelRight, '左右两栏不应重叠');
    assert(layout.actionsTop >= layout.cardBottom, '按钮区不应压住卡片');
    assert(layout.cardWidth > 300, `卡片过窄：${layout.cardWidth}`);
    equal(session.pageErrors().length, 0, `不应有控制台错误：${session.pageErrors().join(' | ')}`);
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
console.log(`灵感页端到端测试：${passed}/${results.length} 通过${failed ? `，${failed} 失败` : ''}`);
console.log('='.repeat(70));

results.forEach((item) => {
  console.log(`${item.ok ? '✓' : '✗'} ${item.name}`);
  if (!item.ok) console.log(`    ${item.detail}`);
});

process.exit(failed === 0 ? 0 : 1);
