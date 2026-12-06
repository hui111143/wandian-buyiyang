/**
 * 页面自检：用无头浏览器真实加载每个页面，检查渲染结果与控制台错误
 * ---------------------------------------------------------------------------
 * 用法：node dev/check-pages.mjs
 * 前置：本地开发服务器已启动（npm run dev，默认 http://127.0.0.1:5173）
 * 可用环境变量覆盖：BASE_URL、EDGE_PATH
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

const BROWSER_CANDIDATES = [
  process.env.EDGE_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
].filter(Boolean);

const browser = BROWSER_CANDIDATES.find((path) => existsSync(path));
if (!browser) {
  console.error('✗ 找不到 Edge/Chrome，可用 EDGE_PATH 环境变量指定浏览器路径');
  process.exit(2);
}

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:5173';

const PAGES = [
  { path: '/', name: '首页', title: '玩点不一样', active: '首页' },
  { path: '/wheel.html', name: '随机转盘', title: '随机转盘', active: '随机转盘' },
  {
    path: '/inspiration.html',
    name: '今日灵感',
    title: '今日灵感',
    active: '今日灵感',
    // 只校验结构存在；「生成后内容非空」由 E2E 负责（dump-dom 不点击）
    mustInclude: ['id="inspiration-card"', 'id="inspiration-text"', 'id="inspiration-next"'],
  },
  {
    path: '/draw.html',
    name: '幸运抽签',
    title: '幸运抽签',
    active: '幸运抽签',
    // 只校验结构存在；抽取行为由 E2E 负责（dump-dom 不交互）
    mustInclude: [
      'id="draw-input"',
      'id="draw-result"',
      'id="draw-pick"',
      'id="draw-groups"',
      'id="draw-groups-result"',
      'id="draw-groups-grid"',
    ],
  },
];

function loadPage(url) {
  return new Promise((resolve) => {
    const args = [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--hide-scrollbars',
      '--window-size=1280,900',
      '--virtual-time-budget=3500',
      '--enable-logging=stderr',
      '--log-level=0',
      '--dump-dom',
      url,
    ];
    const child = spawn(browser, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('close', () => resolve({ dom: stdout, stderr, code: 0 }));
    child.on('error', (error) => resolve({ dom: '', stderr: String(error), code: 1 }));
  });
}

function count(dom, needle) {
  return dom.split(needle).length - 1;
}

function collectConsoleErrors(stderr) {
  return stderr
    .split('\n')
    .filter((line) => /:ERROR:CONSOLE|Uncaught|Failed to load resource|net::ERR/.test(line))
    .map((line) => line.trim())
    .filter(Boolean);
}

const checks = [];

for (const page of PAGES) {
  const url = BASE_URL + page.path;
  const { dom, stderr } = await loadPage(url);
  const errors = collectConsoleErrors(stderr);

  const assertions = [
    ['页面标题正确', new RegExp(`<title>[^<]*${page.title}`).test(dom)],
    ['页头已渲染', dom.includes('class="header-inner"')],
    ['桌面导航 4 项', count(dom, 'class="site-nav__link"') === 4],
    ['手机标签栏 4 项', count(dom, 'class="tabbar__item"') === 4],
    ['当前页高亮（导航 + 标签栏各一处）', count(dom, 'aria-current="page"') === 2],
    ['页脚含版本号', dom.includes('v0.1')],
    ['无控制台错误', errors.length === 0],
    // 按页补充的结构断言；没配 mustInclude 的页面行为与之前完全一致
    ...(page.mustInclude || []).map((needle) => [`包含 ${needle}`, dom.includes(needle)]),
  ];

  checks.push({ name: page.name, url, assertions, errors, dom });
}

/* ---------- 输出 ---------- */
let failed = 0;
console.log('='.repeat(66));
console.log(`页面自检：${BASE_URL}`);
console.log('='.repeat(66));

for (const result of checks) {
  const bad = result.assertions.filter(([, ok]) => !ok);
  if (bad.length === 0) {
    console.log(`✓ ${result.name}（${result.url}）全部通过`);
  } else {
    failed += 1;
    console.log(`✗ ${result.name}（${result.url}）`);
    bad.forEach(([label]) => console.log(`    - ${label}`));
    result.errors.forEach((line) => console.log(`    ! ${line}`));
    if (result.dom.length < 200) console.log(`    DOM 输出为空或过短：${result.dom.slice(0, 120)}`);
  }
}

/* 额外检查：当前页高亮是否落在正确的导航项上 */
const headerOnly = checks.map((item) => item.dom.match(/<nav class="site-nav"[\s\S]*?<\/nav>/)?.[0] || '');
PAGES.forEach((page, index) => {
  const nav = headerOnly[index];
  const activeMatch = nav.match(/<a class="site-nav__link"[^>]*aria-current="page"[^>]*><span>([^<]+)<\/span>/);
  const activeLabel = activeMatch ? activeMatch[1] : '(未找到)';
  if (activeLabel === page.active) {
    console.log(`✓ ${page.name}的导航高亮指向「${activeLabel}」`);
  } else {
    failed += 1;
    console.log(`✗ ${page.name}的导航高亮是「${activeLabel}」，应为「${page.active}」`);
  }
});

console.log('='.repeat(66));
console.log(failed === 0 ? '页面自检全部通过' : `页面自检失败 ${failed} 项`);
process.exit(failed === 0 ? 0 : 1);
