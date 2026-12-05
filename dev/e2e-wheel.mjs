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
import { encodeShare } from '../src/js/core/share.js';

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

/** 临时让 LocalStorage 写入失败；failKey 为空表示全部写入都失败 */
const patchStorage = (failKey, errorName = 'QuotaExceededError') =>
  cdp.eval(`(() => {
    window.__origSetItem = window.__origSetItem || Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      ${failKey ? `if (key === ${JSON.stringify(failKey)})` : 'if (true)'} {
        const error = new Error('blocked');
        error.name = ${JSON.stringify(errorName)};
        throw error;
      }
      return window.__origSetItem.call(this, key, value);
    };
    return 'patched';
  })()`);

const restoreStorage = () =>
  cdp.eval(`(() => {
    if (window.__origSetItem) {
      Storage.prototype.setItem = window.__origSetItem;
      window.__origSetItem = null;
    }
    return 'restored';
  })()`);

/** 当前页面 + 存储里的关键状态，用来比对删除失败前后是否一致 */
const storageSnapshot = () =>
  cdp.eval(`(() => ({
    name: document.getElementById('wheel-name').value,
    tabCount: document.querySelectorAll('.wheel-tab').length,
    stored: JSON.parse(localStorage.getItem('wdbd:wheel:list') || '[]').length,
    ids: JSON.parse(localStorage.getItem('wdbd:wheel:list') || '[]').map((item) => item.id),
    deleteLabel: document.getElementById('delete-btn').textContent.trim(),
    errors: [...document.querySelectorAll('.toast--error')].map((node) => node.textContent.trim()),
  }))()`);

/* ---------------------------------------------------------------- 主流程 */

/**
 * 切到「自动保存测试名」并重置成固定起点：名称不变、选项固定为 甲 / 乙。
 * 不依赖前面用例留下的选项数量，避免测试之间互相耦合。
 */
async function prepareSavedWheel() {
  await cdp.eval(`(() => {
    const tab = [...document.querySelectorAll('.wheel-tab')]
      .find((node) => node.textContent.trim() === '自动保存测试名');
    if (tab) tab.click();
    return Boolean(tab);
  })()`);
  await waitFor(`document.getElementById('wheel-name').value === '自动保存测试名'`);

  await click('#clear-options');
  await sleep(70);
  await click('#clear-options');
  await sleep(150);

  await cdp.eval(`(() => {
    const input = document.getElementById('option-input');
    for (const value of ['甲', '乙']) {
      input.value = value;
      document.getElementById('options-add').requestSubmit();
    }
    return true;
  })()`);
  await sleep(150);
}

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

  /* ---------- E. 旋转期间锁定 ---------- */
  await test('旋转期间所有编辑入口都被锁住，画布与状态不变', async () => {
    await click('#spin-btn');
    await waitFor(`document.getElementById('wheel-result').dataset.state === 'spinning'`);

    const during = await cdp.eval(`(() => {
      const addInput = document.getElementById('option-input');
      addInput.value = '偷偷加一个';
      document.getElementById('options-add').requestSubmit();

      const optionInput = document.querySelector('.option-row__input');
      const originalOption = optionInput.value;
      optionInput.value = '被改掉';
      optionInput.dispatchEvent(new Event('input', { bubbles: true }));
      optionInput.value = originalOption;

      document.querySelector('.option-row__del').click();
      document.querySelectorAll('.wheel-tab')[1]?.click();

      const nameInput = document.getElementById('wheel-name');
      const originalName = nameInput.value;
      nameInput.value = '偷偷改名';
      nameInput.dispatchEvent(new Event('input', { bubbles: true }));
      nameInput.value = originalName;

      document.getElementById('save-btn').click();
      document.getElementById('reset-btn').click();
      document.getElementById('share-btn').click();
      document.getElementById('delete-btn').click();

      return {
        optionCount: document.querySelectorAll('.option-row__input').length,
        canvasCount: document.getElementById('wheel-canvas').dataset.optionCount,
        nameValue: nameInput.value,
        disabled: {
          addInput: addInput.disabled,
          name: nameInput.disabled,
          save: document.getElementById('save-btn').disabled,
          reset: document.getElementById('reset-btn').disabled,
          tab: document.querySelectorAll('.wheel-tab')[1].disabled,
          optionInput: optionInput.disabled,
          optionDelete: document.querySelector('.option-row__del').disabled,
          clearOptions: document.getElementById('clear-options').disabled,
        },
      };
    })()`);

    equal(during.optionCount, 8, '旋转期间选项数量不应变化');
    equal(during.canvasCount, '8', '旋转期间画布扇区数量不应变化');
    equal(during.nameValue, '今天吃什么', '旋转期间名称不应被改掉');
    Object.entries(during.disabled).forEach(([key, value]) => {
      equal(value, true, `${key} 在旋转期间应被禁用`);
    });

    await waitFor(`document.getElementById('wheel-result').dataset.state === 'done'`, 20000);
    const snapshot = await readSpinSnapshot();
    equal(snapshot.atPointer, snapshot.result, '锁定期间的抽取结果必须与指针一致');

    const after = await cdp.eval(`(() => ({
      optionCount: document.querySelectorAll('.option-row__input').length,
      nameValue: document.getElementById('wheel-name').value,
      addDisabled: document.getElementById('option-input').disabled,
      nameDisabled: document.getElementById('wheel-name').disabled,
      optionDisabled: document.querySelector('.option-row__input').disabled,
      tabDisabled: document.querySelectorAll('.wheel-tab')[1].disabled,
    }))()`);

    equal(after.optionCount, 8, '锁定结束后选项应保持原样');
    equal(after.nameValue, '今天吃什么', '锁定结束后名称应保持原样');
    equal(after.addDisabled, false, '结束后添加框应恢复');
    equal(after.nameDisabled, false, '结束后名称应恢复');
    equal(after.optionDisabled, false, '结束后选项编辑应恢复');
    equal(after.tabDisabled, false, '结束后切换应恢复');

    // 真的能改了：加一个再删掉
    await cdp.eval(`(() => {
      const input = document.getElementById('option-input');
      input.value = '恢复测试';
      document.getElementById('options-add').requestSubmit();
      return true;
    })()`);
    equal((await optionValues()).length, 9, '结束动画后应能添加选项');
    await cdp.eval(`document.querySelectorAll('.option-row__del')[8].click()`);
    equal((await optionValues()).length, 8, '结束动画后应能删除选项');
  });

  /* ---------- F. 重复选项 ---------- */
  await test('行内编辑不能制造重复选项', async () => {
    const values = await optionValues();

    await cdp.eval(`(() => {
      const input = document.querySelectorAll('.option-row__input')[1];
      input.value = ${JSON.stringify(values[0])};
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await sleep(120);

    const state = await cdp.eval(`(() => ({
      error: document.getElementById('option-error').hidden ? '' : document.getElementById('option-error').textContent,
      spinDisabled: document.getElementById('spin-btn').disabled,
      invalid: document.querySelectorAll('.option-row__input')[1].getAttribute('aria-invalid'),
      hint: document.getElementById('wheel-hint').textContent,
    }))()`);

    assert(state.error.includes(values[0]), `应指出重复的选项：${state.error}`);
    equal(state.spinDisabled, true, '有重复选项时不能旋转');
    equal(state.invalid, 'true', '重复的输入框应被标记');
    assert(state.hint.includes('重复'), `提示文案不对：${state.hint}`);

    await cdp.eval(`document.querySelectorAll('.toast').forEach((node) => node.remove())`);
    await click('#save-btn');
    await waitFor(`!!document.querySelector('.toast')`);
    const toast = await readText('.toast');
    assert(toast.includes('重复'), `保存也必须被拦住：${toast}`);

    await cdp.eval(`(() => {
      const input = document.querySelectorAll('.option-row__input')[1];
      input.value = '日料';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await sleep(120);

    equal(await cdp.eval(`document.getElementById('spin-btn').disabled`), false, '改回后应能旋转');
    equal(await readText('#option-error'), '', '错误提示应消失');
  });

  /* ---------- G. 重复选项时禁止分享 ---------- */
  await test('有重复选项时不能分享，修好后分享链接可正常打开', async () => {
    const values = await optionValues();

    // 1) 制造重复：把第 2 项改成和第 1 项一样
    await cdp.eval(`(() => {
      const input = document.querySelectorAll('.option-row__input')[1];
      input.value = ${JSON.stringify(values[0])};
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await sleep(120);

    // 2) 准备剪贴板桩，清掉旧提示，确保能判断「有没有真的生成链接」
    await cdp.eval(`(() => {
      window.__copied = undefined;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (text) => { window.__copied = text; } },
      });
      document.querySelectorAll('.toast').forEach((node) => node.remove());
      return true;
    })()`);

    // 3) 绕过 UI：disabled 按钮上的 dispatchEvent 仍会触发监听器，
    //    用来验证 handleShare() 自身有业务拦截，而不是只靠按钮禁用
    const blocked = await cdp.eval(`(() => {
      const share = document.getElementById('share-btn');
      const disabled = share.disabled;
      share.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return { disabled, copied: window.__copied };
    })()`);

    equal(blocked.disabled, true, '有重复选项时分享按钮应禁用');
    equal(blocked.copied, undefined, '有重复选项时不应生成或复制分享链接');

    await sleep(120);
    const duplicateToast = await cdp.eval(
      `[...document.querySelectorAll('.toast')].map((node) => node.textContent.trim()).join(' | ')`,
    );
    assert(duplicateToast.includes('重复'), `应提示存在重复选项：${duplicateToast}`);

    // 4) 改成唯一值后分享恢复
    await cdp.eval(`(() => {
      const input = document.querySelectorAll('.option-row__input')[1];
      input.value = ${JSON.stringify(values[1])};
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await sleep(120);
    equal(
      await cdp.eval(`document.getElementById('share-btn').disabled`),
      false,
      '重复修好后分享按钮应恢复',
    );

    await cdp.eval('window.__copied = undefined');
    await click('#share-btn');
    await waitFor('typeof window.__copied === "string"');
    const url = await cdp.eval('window.__copied');
    assert(url.includes('?w='), `应生成带参数的分享链接：${url}`);

    // 5) 接收方视角：清空本地数据后打开链接
    await cdp.eval('localStorage.clear(); "cleared"');
    await goto(url);
    equal(await readValue('#wheel-name'), '今天吃什么', '分享链接应还原名称');
    const received = await optionValues();
    equal(received.length, values.length, '分享链接应还原全部选项');
    equal(received[0], values[0]);
    equal(await cdp.eval(`document.getElementById('spin-btn').disabled`), false, '接收方应能直接旋转');
  });

  /* ---------- H. 只剩一个选项 ---------- */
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

  /* ---------- I. 删除失败：配额不足 ---------- */
  await test('存储配额不足时删除转盘，状态保持不变', async () => {
    const before = await storageSnapshot();

    await patchStorage('wdbd:wheel:list');
    await click('#delete-btn');
    await click('#delete-btn');
    await sleep(250);
    const after = await storageSnapshot();
    await restoreStorage();

    equal(after.name, before.name, '删除失败后当前转盘不应变化');
    equal(after.tabCount, before.tabCount, '删除失败后标签数量不应变化');
    equal(after.stored, before.stored, '删除失败后本地数据不应变化');
    equal(after.deleteLabel, '删除', '删除按钮应回到初始文案');
    assert(
      after.errors.some((text) => text.includes('存储空间已满')),
      `应提示存储写满：${after.errors.join(' / ')}`,
    );

    // 探针：删除失败后内存里应该还认得这个转盘。
    // 如果旧实现先改 state.wheels 再写存储，这里点保存会把它当成新转盘，id 会变。
    await click('#save-btn');
    await sleep(200);
    const afterSave = await storageSnapshot();
    equal(
      JSON.stringify(afterSave.ids),
      JSON.stringify(before.ids),
      '删除失败后保存不应产生新的转盘 id',
    );

    await goto(`${BASE}/wheel.html`);
    equal(await readValue('#wheel-name'), before.name, '刷新后转盘仍应存在');
  });

  /* ---------- J. 删除失败：存储不可用 ---------- */
  await test('存储不可用时删除转盘，状态保持不变', async () => {
    const before = await storageSnapshot();

    await patchStorage('', 'SecurityError');
    await click('#delete-btn');
    await click('#delete-btn');
    await sleep(250);
    const after = await storageSnapshot();
    await restoreStorage();

    equal(after.name, before.name, '删除失败后当前转盘不应变化');
    equal(after.tabCount, before.tabCount, '删除失败后标签数量不应变化');
    equal(after.stored, before.stored, '删除失败后本地数据不应变化');
    assert(
      after.errors.some((text) => text.includes('保存失败')),
      `应提示保存失败：${after.errors.join(' / ')}`,
    );
  });

  /* ---------- K. 删除已保存转盘 ---------- */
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

  /* ---------- L. 只有 1 个选项的分享链接 ---------- */
  await test('只有 1 个选项的分享链接被拒绝并给出提示', async () => {
    const token = encodeShare({ v: 1, n: '独苗转盘', o: ['只有一个选项'] });
    await goto(`${BASE}/wheel.html?w=${token}`);
    await sleep(350);

    const state = await cdp.eval(`(() => ({
      name: document.getElementById('wheel-name').value,
      count: document.querySelectorAll('.option-row__input').length,
      toast: document.querySelector('.toast')?.textContent?.trim() || '',
      spinDisabled: document.getElementById('spin-btn').disabled,
    }))()`);

    equal(state.name, '今天吃什么', '应回退到示例转盘');
    equal(state.count, 8, '应加载完整示例');
    assert(state.toast.includes('选项太少'), `应提示选项太少：${state.toast}`);
    equal(state.spinDisabled, false, '回退后的示例必须能正常旋转');
  });

  /* ---------- M. 中文与表情的分享链接 ---------- */
  await test('中文与表情的分享链接可以正常打开并旋转', async () => {
    const token = encodeShare({ v: 1, n: '周末🍿', o: ['看电影🎬', '去露营⛺', '睡到自然醒'] });
    await goto(`${BASE}/wheel.html?w=${token}`);
    await sleep(300);

    equal(await readValue('#wheel-name'), '周末🍿', '名称应还原');
    const options = await optionValues();
    equal(options.length, 3);
    equal(options[0], '看电影🎬');
    equal(options[2], '睡到自然醒');
    equal(await cdp.eval(`document.getElementById('spin-btn').disabled`), false, '应能直接旋转');
  });

  /* ---------- N. 无效分享链接 ---------- */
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

  /* ---------- O. 新盘保存失败后重试 ---------- */
  await test('新转盘首次保存失败，恢复后重试只产生一条记录', async () => {
    await goto(`${BASE}/wheel.html`);
    await cdp.eval('localStorage.clear(); "cleared"');
    await goto(`${BASE}/wheel.html`);

    await cdp.eval(`(() => {
      const name = document.getElementById('wheel-name');
      name.value = '失败重试盘';
      name.dispatchEvent(new Event('input', { bubbles: true }));

      const input = document.getElementById('option-input');
      for (const value of ['甲', '乙']) {
        input.value = value;
        document.getElementById('options-add').requestSubmit();
      }
      return true;
    })()`);
    await sleep(120);

    // 第一次保存：写入直接失败
    await patchStorage('wdbd:wheel:list');
    await click('#save-btn');
    await sleep(220);

    const failed = await cdp.eval(`(() => ({
      raw: localStorage.getItem('wdbd:wheel:list'),
      tabs: [...document.querySelectorAll('.wheel-tab')].map((node) => node.textContent.trim()),
      errors: [...document.querySelectorAll('.toast--error')].map((node) => node.textContent.trim()),
    }))()`);
    await restoreStorage();

    equal(
      JSON.parse(failed.raw || '[]').length,
      0,
      `保存失败时不应写入任何转盘：${failed.raw}`,
    );
    assert(
      !failed.tabs.includes('失败重试盘'),
      `保存失败后标签不应出现新转盘：${failed.tabs.join(' / ')}`,
    );
    assert(
      failed.errors.some((text) => text.includes('保存失败') || text.includes('已满')),
      `应有明确的保存失败提示：${failed.errors.join(' / ')}`,
    );

    // 恢复存储后再保存一次：不能留下幽灵盘
    await click('#save-btn');
    await sleep(250);

    const after = await cdp.eval(`(() => {
      const list = JSON.parse(localStorage.getItem('wdbd:wheel:list') || '[]');
      return { count: list.length, names: list.map((item) => item.name) };
    })()`);

    equal(after.count, 1, '重试保存后只能有一条记录，不能出现幽灵转盘');
    equal(after.names[0], '失败重试盘', '保存下来的应该是这个转盘');
  });

  /* ---------- P. 已保存盘修改后写入失败 ---------- */
  await test('已保存转盘修改后写入失败，存储与页面保持旧值', async () => {
    const before = await cdp.eval(`(() => {
      const list = JSON.parse(localStorage.getItem('wdbd:wheel:list') || '[]');
      return { name: list[0]?.name, options: list[0]?.options, id: list[0]?.id };
    })()`);

    await cdp.eval(`(() => {
      const name = document.getElementById('wheel-name');
      name.value = '不该被保存的名字';
      name.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await sleep(90);

    await patchStorage('wdbd:wheel:list');
    await click('#save-btn');
    await sleep(220);

    const failed = await cdp.eval(`(() => ({
      stored: JSON.parse(localStorage.getItem('wdbd:wheel:list') || '[]')[0],
      input: document.getElementById('wheel-name').value,
      tabs: [...document.querySelectorAll('.wheel-tab')].map((node) => node.textContent.trim()),
      errors: [...document.querySelectorAll('.toast--error')].map((node) => node.textContent.trim()),
    }))()`);
    await restoreStorage();

    equal(failed.stored.name, before.name, '存储里的名称不能被改掉');
    equal(failed.stored.id, before.id, '存储里的 id 不能被换掉');
    equal(failed.input, '不该被保存的名字', '保存失败后输入框应保留用户输入，不能悄悄回滚');
    assert(
      failed.errors.some((text) => text.includes('保存失败') || text.includes('已满')),
      `应提示保存失败：${failed.errors.join(' / ')}`,
    );
    assert(
      !failed.tabs.includes('不该被保存的名字'),
      `标签不应显示未保存成功的名字：${failed.tabs.join(' / ')}`,
    );

    // 刷新后仍是旧值，说明没有留下「已保存」的假象
    await goto(`${BASE}/wheel.html`);
    equal(await readValue('#wheel-name'), before.name, '刷新后应是存储里的旧名字');
  });

  /* ---------- Q. 自动保存失败时阻止切换 ---------- */
  await test('自动保存失败时阻止切换，编辑内容不丢', async () => {
    const currentName = await readValue('#wheel-name');

    await cdp.eval(`(() => {
      const name = document.getElementById('wheel-name');
      name.value = '自动保存测试名';
      name.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await sleep(90);

    await patchStorage('wdbd:wheel:list');
    await click('.wheel-tab--preset');
    await sleep(260);

    const blocked = await cdp.eval(`(() => ({
      input: document.getElementById('wheel-name').value,
      current: [...document.querySelectorAll('.wheel-tab')]
        .filter((node) => node.getAttribute('aria-current') === 'true')
        .map((node) => node.textContent.trim()),
      stored: JSON.parse(localStorage.getItem('wdbd:wheel:list') || '[]').map((item) => item.name),
      errors: [...document.querySelectorAll('.toast--error')].map((node) => node.textContent.trim()),
    }))()`);
    await restoreStorage();

    equal(blocked.input, '自动保存测试名', '切换被拦下后，编辑内容必须还在');
    equal(blocked.current.join(''), currentName, '当前转盘不应被切走');
    assert(
      blocked.errors.some((text) => text.includes('保存失败') || text.includes('已满')),
      `应提示自动保存失败：${blocked.errors.join(' / ')}`,
    );
    assert(
      !blocked.stored.includes('自动保存测试名'),
      `自动保存失败时不应写入存储：${blocked.stored.join(' / ')}`,
    );

    // 存储恢复后再切一次：这次会先把修改存下来，再正常切换
    await click('.wheel-tab--preset');
    await waitFor(`document.getElementById('wheel-name').value === '今天吃什么'`);
    const savedName = await cdp.eval(
      `JSON.parse(localStorage.getItem('wdbd:wheel:list') || '[]')[0]?.name ?? ''`,
    );
    equal(savedName, '自动保存测试名', '重试切换时应把改动存下来');
  });

  /* ---------- S. 名称清空后切换 ---------- */
  await test('名称清空后切换被阻止，编辑内容不丢', async () => {
    await prepareSavedWheel();

    await cdp.eval(`(() => {
      const name = document.getElementById('wheel-name');
      name.value = '';
      name.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await sleep(100);

    await click('.wheel-tab--preset');
    await sleep(260);

    const blocked = await cdp.eval(`(() => ({
      name: document.getElementById('wheel-name').value,
      options: [...document.querySelectorAll('.option-row__input')]
        .map((node) => node.value.trim()).filter(Boolean).length,
      current: [...document.querySelectorAll('.wheel-tab')]
        .filter((node) => node.getAttribute('aria-current') === 'true')
        .map((node) => node.textContent.trim()),
      errors: [...document.querySelectorAll('.toast--error')].map((node) => node.textContent.trim()),
    }))()`);

    equal(blocked.name, '', '名称应保持用户清空后的状态，不能被切换覆盖');
    equal(blocked.options, 2, '选项不应丢失');
    assert(
      blocked.current.includes('自动保存测试名'),
      `不应切走：${blocked.current.join(' / ')}`,
    );
    assert(
      blocked.errors.some((text) => text.includes('名称')),
      `应提示名称没填：${blocked.errors.join(' / ')}`,
    );

    // 补回名称后可以正常切换
    await cdp.eval(`(() => {
      const name = document.getElementById('wheel-name');
      name.value = '自动保存测试名';
      name.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await sleep(100);
    await click('.wheel-tab--preset');
    await waitFor(`document.getElementById('wheel-name').value === '今天吃什么'`);
  });

  /* ---------- T. 只剩一个选项后切换 ---------- */
  await test('删到只剩一个选项后切换被阻止', async () => {
    await prepareSavedWheel();

    await cdp.eval(`(() => {
      document.querySelectorAll('.option-row__del')[0].click();
      return true;
    })()`);
    await sleep(140);
    equal((await optionValues()).length, 1, '应只剩一个选项');

    await click('.wheel-tab--preset');
    await sleep(260);

    const blocked = await cdp.eval(`(() => ({
      name: document.getElementById('wheel-name').value,
      options: [...document.querySelectorAll('.option-row__input')]
        .map((node) => node.value.trim()).filter(Boolean).length,
      current: [...document.querySelectorAll('.wheel-tab')]
        .filter((node) => node.getAttribute('aria-current') === 'true')
        .map((node) => node.textContent.trim()),
      errors: [...document.querySelectorAll('.toast--error')].map((node) => node.textContent.trim()),
    }))()`);

    equal(blocked.name, '自动保存测试名', '名称不应变化');
    equal(blocked.options, 1, '只剩一个选项的状态应被保留');
    assert(
      blocked.current.includes('自动保存测试名'),
      `不应切走：${blocked.current.join(' / ')}`,
    );
    assert(
      blocked.errors.some((text) => text.includes('2 个')),
      `应提示至少需要 2 个选项：${blocked.errors.join(' / ')}`,
    );

    // 补一个选项后可以正常切换
    await cdp.eval(`(() => {
      const input = document.getElementById('option-input');
      input.value = '丙';
      document.getElementById('options-add').requestSubmit();
      return true;
    })()`);
    await sleep(140);
    await click('.wheel-tab--preset');
    await waitFor(`document.getElementById('wheel-name').value === '今天吃什么'`);
  });

  /* ---------- U. 空白选项后切换 ---------- */
  await test('留空白选项时切换被阻止', async () => {
    await prepareSavedWheel();

    await cdp.eval(`(() => {
      const input = document.querySelectorAll('.option-row__input')[0];
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await sleep(140);

    await click('.wheel-tab--preset');
    await sleep(260);

    const blocked = await cdp.eval(`(() => ({
      name: document.getElementById('wheel-name').value,
      rows: document.querySelectorAll('.option-row__input').length,
      filled: [...document.querySelectorAll('.option-row__input')]
        .map((node) => node.value.trim()).filter(Boolean).length,
      current: [...document.querySelectorAll('.wheel-tab')]
        .filter((node) => node.getAttribute('aria-current') === 'true')
        .map((node) => node.textContent.trim()),
      errors: [...document.querySelectorAll('.toast--error')].map((node) => node.textContent.trim()),
    }))()`);

    equal(blocked.name, '自动保存测试名', '名称不应变化');
    equal(blocked.rows, 2, '两行选项都应保留，包括空白那行');
    equal(blocked.filled, 1, '空白行不应被悄悄填上内容');
    assert(
      blocked.current.includes('自动保存测试名'),
      `不应切走：${blocked.current.join(' / ')}`,
    );
    assert(
      blocked.errors.some((text) => text.includes('空白')),
      `应提示空白选项：${blocked.errors.join(' / ')}`,
    );

    // 填回内容后可以正常切换
    await cdp.eval(`(() => {
      const input = document.querySelectorAll('.option-row__input')[0];
      input.value = '甲';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await sleep(140);
    await click('.wheel-tab--preset');
    await waitFor(`document.getElementById('wheel-name').value === '今天吃什么'`);
  });

  /* ---------- V. 重复选项时禁止自动保存 ---------- */
  await test('重复选项时禁止自动保存和切换', async () => {
    await prepareSavedWheel();

    const storedBefore = await cdp.eval(
      `JSON.parse(localStorage.getItem('wdbd:wheel:list') || '[]')[0].options`,
    );
    equal(JSON.stringify(storedBefore), JSON.stringify(['甲', '乙']), '起点应是两个唯一选项');

    // 把第二个改成和第一个一样
    await cdp.eval(`(() => {
      const input = document.querySelectorAll('.option-row__input')[1];
      input.value = '甲';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await sleep(150);

    await click('.wheel-tab--preset');
    await sleep(280);

    const blocked = await cdp.eval(`(() => ({
      name: document.getElementById('wheel-name').value,
      values: [...document.querySelectorAll('.option-row__input')]
        .map((node) => node.value.trim()).filter(Boolean),
      current: [...document.querySelectorAll('.wheel-tab')]
        .filter((node) => node.getAttribute('aria-current') === 'true')
        .map((node) => node.textContent.trim()),
      stored: JSON.parse(localStorage.getItem('wdbd:wheel:list') || '[]')[0].options,
      errors: [...document.querySelectorAll('.toast--error')].map((node) => node.textContent.trim()),
    }))()`);

    equal(blocked.name, '自动保存测试名', '不应切走');
    equal(
      JSON.stringify(blocked.values),
      JSON.stringify(['甲', '甲']),
      '重复的编辑内容应保留在页面上',
    );
    assert(
      blocked.current.includes('自动保存测试名'),
      `不应切走：${blocked.current.join(' / ')}`,
    );
    equal(
      JSON.stringify(blocked.stored),
      JSON.stringify(['甲', '乙']),
      'LocalStorage 里应还是原来的唯一选项',
    );
    assert(
      blocked.errors.some((text) => text.includes('重复')),
      `应提示存在重复选项：${blocked.errors.join(' / ')}`,
    );
  });

  /* ---------- W. 修正重复后恢复切换 ---------- */
  await test('修正重复选项后可以正常切换并保存', async () => {
    // 承接上一项：页面在「自动保存测试名」，选项是 甲 / 甲
    await cdp.eval(`(() => {
      const input = document.querySelectorAll('.option-row__input')[1];
      input.value = '丙';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await sleep(150);

    await click('.wheel-tab--preset');
    await waitFor(`document.getElementById('wheel-name').value === '今天吃什么'`);

    const stored = await cdp.eval(
      `JSON.parse(localStorage.getItem('wdbd:wheel:list') || '[]')[0].options`,
    );
    equal(
      JSON.stringify(stored),
      JSON.stringify(['甲', '丙']),
      '自动保存应写入修正后的选项',
    );

    // 重新打开原盘，确认存下来的就是修正后的内容
    await cdp.eval(`(() => {
      const tab = [...document.querySelectorAll('.wheel-tab')]
        .find((node) => node.textContent.trim() === '自动保存测试名');
      if (tab) tab.click();
      return Boolean(tab);
    })()`);
    await waitFor(`document.getElementById('wheel-name').value === '自动保存测试名'`);
    equal(
      JSON.stringify(await optionValues()),
      JSON.stringify(['甲', '丙']),
      '重新打开应是修正后的选项',
    );
  });

  /* ---------- R. 达到 20 个上限 ---------- */
  await test('已存 20 个转盘时不能静默挤掉旧盘', async () => {
    const seeds = Array.from({ length: 20 }, (_, index) => ({
      id: `w-seed-${String(index + 1).padStart(2, '0')}`,
      name: `预置盘${String(index + 1).padStart(2, '0')}`,
      options: ['甲', '乙'],
      updatedAt: 1700000000000 - index * 1000,
    }));

    await cdp.eval(
      `localStorage.setItem('wdbd:wheel:list', ${JSON.stringify(JSON.stringify(seeds))});
       localStorage.removeItem('wdbd:wheel:active');
       'seeded'`,
    );
    await goto(`${BASE}/wheel.html`);
    await sleep(200);

    equal(
      await cdp.eval(`document.querySelectorAll('.wheel-tab').length`),
      23,
      '应为 20 个已保存盘 + 3 个示例盘',
    );

    // 切到未保存的示例盘，再存成第 21 个
    await click('.wheel-tab--preset');
    await waitFor(`document.getElementById('wheel-name').value === '今天吃什么'`);

    await cdp.eval(`(() => {
      const name = document.getElementById('wheel-name');
      name.value = '第二十一个';
      name.dispatchEvent(new Event('input', { bubbles: true }));

      const input = document.getElementById('option-input');
      for (const value of ['丙', '丁']) {
        input.value = value;
        document.getElementById('options-add').requestSubmit();
      }
      return true;
    })()`);
    await sleep(120);

    await click('#save-btn');
    await sleep(260);

    const result = await cdp.eval(`(() => {
      const list = JSON.parse(localStorage.getItem('wdbd:wheel:list') || '[]');
      return {
        count: list.length,
        ids: list.map((item) => item.id),
        names: list.map((item) => item.name),
        errors: [...document.querySelectorAll('.toast--error')].map((node) => node.textContent.trim()),
      };
    })()`);

    equal(result.count, 20, '上限仍是 20 个');
    equal(
      JSON.stringify(result.ids),
      JSON.stringify(seeds.map((item) => item.id)),
      '20 个旧转盘必须原样保留，不能被悄悄挤掉',
    );
    assert(
      !result.names.includes('第二十一个'),
      '超出上限的新转盘不应被保存',
    );
    assert(
      result.errors.some((text) => text.includes('20') && text.includes('最多')),
      `应提示达到上限：${result.errors.join(' / ')}`,
    );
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
