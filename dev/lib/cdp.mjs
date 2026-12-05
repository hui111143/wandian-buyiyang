/**
 * CDP 客户端与浏览器生命周期
 * ---------------------------------------------------------------------------
 * 从 e2e-wheel.mjs 里抽出来的通用部分，供新增的灵感 E2E 使用。
 * 刻意不改动 e2e-wheel.mjs：那是已经验收过的测试，不在这里冒险。
 *
 * 约定：
 *   - 每个脚本用独立端口 + 独立 profile，互不干扰
 *   - profile 放在 .tmp 下，带时间戳，不清理（沙箱下删除常常失败）
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const BROWSER_CANDIDATES = [
  process.env.EDGE_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
].filter(Boolean);

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function findBrowser() {
  return BROWSER_CANDIDATES.find((path) => existsSync(path)) || null;
}

export class Session {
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

  async eval(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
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

  /** 页面报错（未捕获异常 / console.error / 资源加载失败） */
  pageErrors() {
    // 浏览器扩展/DevTools 通道的内部消息，页面代码不可能触发，不算页面错误
    const IGNORED = [
      'Could not establish connection. Receiving end does not exist.',
      'Unchecked runtime.lastError',
    ];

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
        errors.push(event.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' '));
      }
    }
    return errors.filter(
      (text) => text && !IGNORED.some((ignored) => text.includes(ignored)),
    );
  }

  close() {
    try {
      this.ws.close();
    } catch {
      /* 忽略 */
    }
  }
}

async function waitForDevtools(port, timeoutMs = 12000) {
  const start = Date.now();
  for (;;) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (response.ok) return;
    } catch {
      /* 还没起来 */
    }
    if (Date.now() - start > timeoutMs) throw new Error('浏览器调试端口没有就绪');
    await sleep(200);
  }
}

async function createPage(port, url) {
  const response = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, {
    method: 'PUT',
  });
  if (!response.ok) throw new Error(`创建页面失败：${response.status}`);
  return response.json();
}

/**
 * 启动浏览器并连上第一个页面。
 * @param {{port:number, profilePrefix:string, startUrl:string}} options
 * @returns {Promise<{browser: import('node:child_process').ChildProcess, session: Session}>}
 */
export async function launch({ port, profilePrefix, startUrl }) {
  const browserPath = findBrowser();
  if (!browserPath) throw new Error('找不到 Edge/Chrome，可用 EDGE_PATH 指定');

  const profile = join(process.cwd(), '.tmp', `${profilePrefix}-profile-${Date.now()}`);
  const browser = spawn(
    browserPath,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-features=Translate',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  await waitForDevtools(port);
  const page = await createPage(port, startUrl);
  const session = new Session(page.webSocketDebuggerUrl);
  await session.connect();

  return { browser, session };
}

/**
 * 导航并等待页面就绪。
 * @param {Session} session
 * @param {string} url
 * @param {string} readyExpression 页面就绪判据
 */
export async function goto(session, url, readyExpression = 'document.readyState === "complete"') {
  await session.send('Page.navigate', { url });
  const start = Date.now();
  for (;;) {
    try {
      if (await session.eval(readyExpression)) break;
    } catch {
      /* 导航过程中上下文可能被销毁 */
    }
    if (Date.now() - start > 20000) throw new Error(`等待页面就绪超时：${url}`);
    await sleep(120);
  }
  await sleep(150);
}
