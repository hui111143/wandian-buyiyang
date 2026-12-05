/**
 * 截图工具（CDP 驱动，支持真实手机视口）
 * ---------------------------------------------------------------------------
 * 用法：
 *   node dev/shot.mjs --url=http://127.0.0.1:5173/wheel.html --out=.tmp/a.png --width=1440 --height=1000
 *   node dev/shot.mjs --url=... --out=.tmp/b.png --width=390 --height=844 --mobile=true --full=true
 *
 * 为什么不用 `msedge --screenshot`：Windows 的无头窗口有最小宽度限制，
 * 390px 会被悄悄撑到约 500px，截出来的图是裁切过的。这里用 CDP 的
 * Emulation.setDeviceMetricsOverride，视口就是真实的 390px。
 */

import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const rawArgs = process.argv.slice(2);
const args = {};
for (const item of rawArgs) {
  // 只按第一个 = 切分，否则带查询串的 URL 会被截断
  const body = item.replace(/^--/, '');
  const eq = body.indexOf('=');
  const key = eq === -1 ? body : body.slice(0, eq);
  args[key] = eq === -1 ? true : body.slice(eq + 1);
}

const url = args.url;
const out = args.out;
const width = Number(args.width || 1440);
const height = Number(args.height || 900);
const mobile = String(args.mobile) === 'true';
const full = String(args.full) === 'true';
const spin = String(args.spin) === 'true';
const port = Number(args.port || 9444);

if (!url || !out) {
  console.error('用法：node dev/shot.mjs --url=<地址> --out=<输出文件> [--width=] [--height=] [--mobile=true] [--full=true]');
  process.exit(2);
}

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

let nextId = 0;
const pending = new Map();
let socket = null;

function send(method, params = {}) {
  const id = (nextId += 1);
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || '页面执行失败');
  }
  return result.result.value;
}

const browser = spawn(
  browserPath,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--hide-scrollbars',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${join(process.cwd(), '.tmp', `shot-profile-${Date.now()}`)}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
);

try {
  let target = null;
  for (let i = 0; i < 60; i += 1) {
    try {
      const response = await fetch(
        `http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`,
        { method: 'PUT' },
      );
      if (response.ok) {
        target = await response.json();
        break;
      }
    } catch {
      /* 等待浏览器启动 */
    }
    await sleep(200);
  }
  if (!target) throw new Error('浏览器没有就绪');

  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('连接失败')), { once: true });
  });

  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(JSON.stringify(message.error)));
    else resolve(message.result);
  });

  await send('Page.enable');
  await send('Runtime.enable');

  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: mobile ? 2 : 1,
    mobile,
  });

  await send('Page.navigate', { url });
  for (let i = 0; i < 80; i += 1) {
    const ready = await evaluate('document.readyState').catch(() => 'loading');
    if (ready === 'complete') break;
    await sleep(150);
  }
  await sleep(600);

  // 可选：先点一次「开始转」，等结果出来再截，用来记录真实抽取状态
  if (spin) {
    await evaluate(`document.getElementById('spin-btn')?.click()`);
    for (let i = 0; i < 200; i += 1) {
      const done = await evaluate(
        `document.getElementById('wheel-result')?.dataset.state === 'done'`,
      ).catch(() => false);
      if (done) break;
      await sleep(150);
    }
    await sleep(400);
  }

  // 可选：在交互前执行一段脚本（填表、切换模式等），顺序在 click 之前
  if (args.eval) {
    await evaluate(String(args.eval));
    await sleep(Number(args.wait || 400));
  }

  // 可选：依次点击若干元素（用 | 分隔），用于展开面板、生成并收藏等场景
  if (args.click) {
    const selectors = String(args.click).split('|').filter(Boolean);
    for (const selector of selectors) {
      await evaluate(`document.querySelector(${JSON.stringify(selector)})?.click()`);
      await sleep(Number(args.wait || 400));
    }
  }

  if (full) {
    const metrics = await send('Page.getLayoutMetrics');
    const contentHeight = Math.ceil(metrics.cssContentSize.height);
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height: contentHeight,
      deviceScaleFactor: mobile ? 2 : 1,
      mobile,
    });
    await sleep(400);
  }

  const shot = await send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: full,
  });
  writeFileSync(out, Buffer.from(shot.data, 'base64'));

  const size = await evaluate('({ w: innerWidth, h: innerHeight, sw: document.documentElement.scrollWidth })');
  console.log(`已保存 ${out}（视口 ${size.w}×${size.h}，文档宽 ${size.sw}）`);
} finally {
  if (socket) socket.close();
  browser.kill();
}
