/**
 * 转盘页端到端测试（CDP 驱动真实浏览器）
 * ---------------------------------------------------------------------------
 * 用法：node dev/e2e-wheel.mjs
 * 前置：npm run dev 已启动（默认 http://127.0.0.1:5173）
 *
 * 覆盖：初始状态、连点保护、结果与指针一致性、多轮抽取、
 *       只剩一个选项、空选项拦截、保存/刷新/删除、分享链接、无效链接、手机布局。
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173';
const PORT = Number(process.env.CDP_PORT || 9333);
// 每次用独立 profile，避免上次残留的锁文件导致清理失败
const PROFILE = join(process.cwd(), '.tmp', `e2e-profile-${Date.now()}`);

const BROWSER_CANDIDATES = [
  process.env.EDGE_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].filter(Boolean);

const browserPath = BROWSER_CANDIDATES.find((item) => existsSync(item));
if (!browserPath) {
  console.error('✗ 找不到浏览器，可用 EDGE_PATH 指定');
  process.exit(2);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* ---------------------------------------------------------------- CDP 客户端 */

class Session {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 0;
    this.pending = new Map();
    this.events = [];
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', () => reject(new Error('WebSocket 连接失败')), {
        once: true,
      });
    });

    this.ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(JSON.stringify(message.error)));
        else resolve(message.result);
        return;
      }
      if (message.method) this.events.push({ method: message.method, params: message.params });
    });

    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Log.enable');
  }

  send(method, params = {}) {
    const id = (this.nextId += 1);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression, { awaitPromise = false } = {}) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise,
      userGesture: true,
    });
    if (result.exceptionDetails) {
      const detail =
        result.exceptionDetails.exception?.description ||
        result.exceptionDetails.text ||
        '页面执行出错';
      throw new Error(detail);
    }
    return result.result.value;
  }

  clearEvents() {
    this.events = [];
  }

  pageErrors() {
    const errors = [];

    for (const event of this.events) {
      if (event.method === 'Runtime.exceptionThrown') {
        const detail = event.params.exceptionDetails;
        errors.push(detail.exception?.description || detail.text || '未捕获异常');
      }
      if (event.method === 'Log.entryAdded' && event.params.entry.level === 'error') {
        errors.push(`${event.params.entry.text}（${event.params.entry.url || '未知来源'}）`);
      }
      if (event.method === 'Runtime.consoleAPICalled' && event.params.type === 'error') {
        errors.push(
          event.params.args
            .map((arg) => arg.value ?? arg.description ?? '')
            .join(' ')
            .trim(),
        );
      }
    }

    return errors.filter(Boolean);
  }

  close() {
    try {
      this.ws.close();
    } catch {
      /* 忽略 */
    }
  }
}

async function waitForDevtools() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (response.ok) return;
    } catch {
      /* 还没起来 */
    }
    await sleep(200);
  }
  throw new Error('浏览器调试端口没有就绪');
}

async function createPage(url) {
  const response = await fetch(
    `http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`,
    { method: 'PUT' },
  );
  if (!response.ok) throw new Error(`创建页面失败：${response.status}`);
  return response.json();
}

/* ---------------------------------------------------------------- 测试工具 */

const results = [];
let cdp = null;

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
    throw new Error(`${message || '值不相等'}：得到 ${JSON.stringify(actual)}，期望 ${JSON.stringify(expected)}`);
  }
}

async function waitFor(expression, timeout = 15000) {
  const start = Date.now();
  for (;;) {
    try {
      const value = await cdp.eval(expression);
      if (value) return value;
    } catch {
      /* 导航过程中上下文可能被销毁，重试 */
    }
    if (Date.now() - start > timeout) throw new Error(`等待超时：${expression}`);
    await sleep(120);
  }
}

async function goto(url) {
  await cdp.send('Page.navigate', { url });
  await waitFor(`document.readyState === 'complete' && !!document.getElementById('wheel-canvas')`, 20000);
  await sleep(150);
}

const click = (selector) =>
  cdp.eval(`(() => {
    const node = document.querySelector(${JSON.stringify(selector)});
    if (!node) return 'missing';
    node.click();
    return 'ok';
  })()`);

const readText = (selector) =>
  cdp.eval(
    `(document.querySelector(${JSON.stringify(selector)})?.textContent ?? '').trim()`,
  );

const readValue = (selector) =>
  cdp.eval(`document.querySelector(${JSON.stringify(selector)})?.value ?? ''`);

const optionValues = () =>
  cdp.eval(
    `[...document.querySelectorAll('.option-row__input')].map((node) => node.value.trim()).filter(Boolean)`,
  );

/** 读取画布最终角度 + 指针所指扇区 + 页面显示的结果 */
const readSpinSnapshot = () =>
  cdp.eval(`(() => {
    const canvas = document.getElementById('wheel-canvas');
    const deg = Number(canvas.dataset.rotation || 0);
    const options = [...document.querySelectorAll('.option-row__input')]
      .map((node) => node.value.trim())
      .filter(Boolean);
    const result = document.getElementById('wheel-result-value').textContent.trim();
    const count = options.length;
    const normalized = ((deg % 360) + 360) % 360;
    const pointerAngle = ((-normalized % 360) + 360) % 360;
    const index = Math.floor(pointerAngle / (360 / count)) % count;
    return { normalized, index, count, result, atPointer: options[index], options };
  })()`);

/* ---------------------------------------------------------------- 主流程 */

let browser = null;

try {
  browser = spawn(
    browserPath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-features=Translate',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${PROFILE}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  await waitForDevtools();
  const page = await createPage(`${BASE}/wheel.html`);

  cdp = new Session(page.webSocketDebuggerUrl);
  await cdp.connect();
  await goto(`${BASE}/wheel.html`);

  /* ---------- A. 初始状态 ---------- */
  await test('初始加载示例转盘「今天吃什么」', async () => {
    const name = await readValue('#wheel-name');
    const options = await optionValues();
    equal(name, '今天吃什么');
    equal(options.length, 8);
    equal(await cdp.eval(`document.getElementById('spin-btn').disabled`), false, '8 个选项时应该能转');
  });

  /* ---------- B. 连点保护 ---------- */
  await test('连续点击开始不会重复触发', async () => {
    const state = await cdp.eval(`(() => {
      const button = document.getElementById('spin-btn');
      button.click();
      button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return {
        disabled: document.getElementById('spin-btn').disabled,
        resultState: document.getElementById('wheel-result').dataset.state,
        hint: document.getElementById('wheel-hint').textContent,
      };
    })()`);

    equal(state.disabled, true, '旋转中按钮必须禁用');
    equal(state.resultState, 'spinning');
    assert(state.hint.includes('正在转'), `提示文案不对：${state.hint}`);
  });

  /* ---------- C. 结果与指针一致 ---------- */
  await test('动画结束后指针指向的扇区就是显示的结果', async () => {
    await waitFor(`document.getElementById('wheel-result').dataset.state === 'done'`, 20000);
    const snapshot = await readSpinSnapshot();
    equal(snapshot.count, 8);
    equal(snapshot.atPointer, snapshot.result, '指针位置与结果文字不一致');
    assert(snapshot.result.length > 0, '结果不应为空');
  });

  /* ---------- D. 多轮抽取 ---------- */
  await test('连续抽取 3 次，每次指针与结果都一致', async () => {
    for (let round = 0; round < 3; round += 1) {
      await click('#spin-btn');
      await waitFor(`document.getElementById('wheel-result').dataset.state === 'done'`, 20000);
      const snapshot = await readSpinSnapshot();
      equal(snapshot.atPointer, snapshot.result, `第 ${round + 1} 轮指针与结果不一致`);
      assert(
        snapshot.normalized >= 0 && snapshot.normalized < 360,
        `角度没有归一化：${snapshot.normalized}`,
      );
    }
  });

  /* ---------- E. 只剩一个选项 ---------- */
  await test('只剩一个选项时不能旋转', async () => {
    for (let i = 0; i < 7; i += 1) {
      await cdp.eval(`document.querySelector('.option-row__del')?.click()`);
      await sleep(30);
    }
    const options = await optionValues();
    equal(options.length, 1);
    equal(await cdp.eval(`document.getElementById('spin-btn').disabled`), true, '只有一个选项时按钮应禁用');
    const hint = await readText('#wheel-hint');
    assert(hint.includes('2 个'), `提示应说明至少两个选项：${hint}`);
  });

  /* ---------- F. 空选项拦截 ---------- */
  await test('空选项不能添加', async () => {
    const before = await optionValues();
    const errorText = await cdp.eval(`(() => {
      const input = document.getElementById('option-input');
      input.value = '   ';
      document.getElementById('options-add').requestSubmit();
      const error = document.getElementById('option-error');
      return { hidden: error.hidden, text: error.textContent.trim() };
    })()`);

    equal(errorText.hidden, false, '应该显示错误提示');
    assert(errorText.text.includes('不能为空'), `错误文案不对：${errorText.text}`);
    const after = await optionValues();
    equal(after.length, before.length, '空选项不应被加入');
  });

  /* ---------- G. 清空选项 ---------- */
  await test('清空选项需要二次确认，清空后不能旋转', async () => {
    await cdp.eval(`(() => {
      const input = document.getElementById('option-input');
      input.value = '临时选项';
      document.getElementById('options-add').requestSubmit();
      return true;
    })()`);
    await sleep(60);
    equal((await optionValues()).length, 2, '清空前应有 2 个选项');

    await click('#clear-options');
    const label = await readText('#clear-options');
    assert(label.includes('确认'), `第一次点击应进入确认态：${label}`);
    equal((await optionValues()).length, 2, '第一次点击不应真的清空');

    await click('#clear-options');
    await sleep(60);
    equal((await optionValues()).length, 0, '第二次点击应清空');
    equal(
      await cdp.eval(`document.getElementById('spin-btn').disabled`),
      true,
      '清空后不能旋转',
    );
    const hint = await readText('#wheel-hint');
    assert(hint.includes('先添加选项'), `提示不对：${hint}`);
  });

  /* ---------- H. 保存 + 刷新 ---------- */
  await test('保存后刷新仍然存在', async () => {
    await cdp.eval(`(() => {
      const name = document.getElementById('wheel-name');
      name.value = 'E2E 测试盘';
      name.dispatchEvent(new Event('input', { bubbles: true }));

      const input = document.getElementById('option-input');
      for (const value of ['选项甲', '选项乙', '选项丙']) {
        input.value = value;
        document.getElementById('options-add').requestSubmit();
      }
      return true;
    })()`);

    await sleep(100);
    equal((await optionValues()).length, 3, '应该有 3 个选项');
    await click('#save-btn');
    await waitFor(`!![...document.querySelectorAll('.wheel-tab')].find((tab) => tab.textContent.includes('E2E 测试盘'))`);

    await goto(`${BASE}/wheel.html`);
    equal(await readValue('#wheel-name'), 'E2E 测试盘', '刷新后名称应保留');
    const options = await optionValues();
    equal(options.length, 3, '刷新后选项应保留');
    assert(options.includes('选项丙'), '刷新后选项内容不对');
  });

  /* ---------- I. 删除已保存转盘 ---------- */
  await test('删除已保存的转盘后本地数据同步更新', async () => {
    await click('#delete-btn');
    const confirming = await readText('#delete-btn');
    assert(confirming.includes('再点一次'), `第一次点击应进入确认态：${confirming}`);

    await click('#delete-btn');
    await waitFor(
      `![...document.querySelectorAll('.wheel-tab')].some((tab) => tab.textContent.includes('E2E 测试盘'))`,
    );

    const stored = await cdp.eval(
      `JSON.parse(localStorage.getItem('wdbd:wheel:list') || '[]').length`,
    );
    equal(stored, 0, '本地列表应为空');

    await goto(`${BASE}/wheel.html`);
    equal(await readValue('#wheel-name'), '今天吃什么', '删除后应回到示例转盘');
  });

  /* ---------- I. 分享链接 ---------- */
  await test('分享链接在清空本地数据后仍能打开', async () => {
    await cdp.eval(`Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (text) => { window.__copied = text; } },
    }); 'ok'`);

    await click('#share-btn');
    await waitFor('typeof window.__copied === "string"');
    const url = await cdp.eval('window.__copied');

    assert(url.includes('?w='), `链接里应带分享参数：${url}`);
    assert(!url.includes('wdbd'), '链接不应包含本地存储内容');

    await cdp.eval('localStorage.clear(); "cleared"');
    await goto(url);

    equal(await readValue('#wheel-name'), '今天吃什么', '分享链接应还原名称');
    const options = await optionValues();
    equal(options.length, 8, '分享链接应还原全部选项');
  });

  /* ---------- J. 无效分享链接 ---------- */
  await test('无效分享链接不会让页面崩溃', async () => {
    cdp.clearEvents();
    await goto(`${BASE}/wheel.html?w=not-a-valid-token`);
    await sleep(400);

    const snapshot = await cdp.eval(`(() => ({
      options: document.querySelectorAll('.option-row__input').length,
      name: document.getElementById('wheel-name').value,
      hasToast: !!document.querySelector('.toast'),
      toastText: document.querySelector('.toast')?.textContent?.trim() || '',
    }))()`);

    equal(snapshot.options, 8, '应回退到示例转盘');
    equal(snapshot.name, '今天吃什么');
    assert(snapshot.hasToast && snapshot.toastText.includes('无效'), '应提示链接无效');
    equal(cdp.pageErrors().length, 0, `页面不应报错：${cdp.pageErrors().join(' | ')}`);
  });

  /* ---------- K. 手机布局 ---------- */
  await test('手机 390px 无横向溢出且标签栏可见', async () => {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await goto(`${BASE}/wheel.html`);
    await sleep(300);

    const layout = await cdp.eval(`(() => {
      const tabbar = document.querySelector('.tabbar');
      const canvas = document.getElementById('wheel-canvas').getBoundingClientRect();
      return {
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        tabbarVisible: getComputedStyle(tabbar).display !== 'none',
        canvasWidth: Math.round(canvas.width),
        spinVisible: !!document.getElementById('spin-btn').offsetParent,
      };
    })()`);

    assert(layout.scrollWidth <= layout.clientWidth + 1, `出现横向溢出：${layout.scrollWidth} > ${layout.clientWidth}`);
    equal(layout.tabbarVisible, true, '手机端底部标签栏应可见');
    assert(layout.canvasWidth <= 320, `转盘在手机上过宽：${layout.canvasWidth}`);
    equal(layout.spinVisible, true, '开始按钮应可见');
  });

  /* ---------- 收尾 ---------- */
  await cdp.send('Emulation.clearDeviceMetricsOverride').catch(() => {});
} catch (error) {
  results.push({ name: '测试执行中断', ok: false, detail: error.stack || String(error) });
} finally {
  if (cdp) cdp.close();
  if (browser) browser.kill();
}

/* ---------------------------------------------------------------- 输出 */

const passed = results.filter((item) => item.ok).length;
const failed = results.length - passed;

console.log('\n');
console.log('='.repeat(70));
console.log(`转盘端到端测试：${passed}/${results.length} 通过${failed ? `，${failed} 失败` : ''}`);
console.log('='.repeat(70));

results.forEach((item) => {
  console.log(`${item.ok ? '✓' : '✗'} ${item.name}`);
  if (!item.ok) console.log(`    ${item.detail}`);
});

process.exit(failed === 0 ? 0 : 1);
