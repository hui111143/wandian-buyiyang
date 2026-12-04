/**
 * 构建产物子目录部署检查
 * ---------------------------------------------------------------------------
 * 用法：node dev/check-dist.mjs
 * 前置：npm run build 已执行
 *
 * 做三件事：
 *   1. 把 dist 整个拷到 .tmp/deploy-<时间戳>/demo/，模拟部署到 /demo/ 子目录；
 *   2. 起一个静态服务器，逐个页面抓取 HTML，解析里面引用的 CSS / JS / favicon，
 *      全部按页面地址解析后再请求一次，确认都能 200；
 *   3. 顺便检查有没有 /xxx 这种根路径绝对引用（换到子目录会 404）。
 */

import { createServer } from 'node:http';
import { cpSync, existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';

const ROOT = process.cwd();
const DIST = join(ROOT, 'dist');
const STAMP = Date.now();
const DEPLOY_ROOT = join(ROOT, '.tmp', `deploy-${STAMP}`);
const SUB_DIR = 'demo';
const PORT = Number(process.env.PORT || 4181);
const BASE = `http://127.0.0.1:${PORT}/${SUB_DIR}`;

const PAGES = ['index.html', 'wheel.html', 'inspiration.html', 'draw.html'];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

if (!existsSync(DIST)) {
  console.error('✗ 找不到 dist，请先执行 npm run build');
  process.exit(2);
}

cpSync(DIST, join(DEPLOY_ROOT, SUB_DIR), { recursive: true });

const server = createServer((request, response) => {
  const urlPath = decodeURIComponent((request.url || '/').split('?')[0]);
  let filePath = join(DEPLOY_ROOT, normalize(urlPath));
  if (!filePath.startsWith(DEPLOY_ROOT)) {
    response.writeHead(403);
    response.end('forbidden');
    return;
  }
  if (existsSync(filePath) && statSync(filePath).isDirectory()) {
    filePath = join(filePath, 'index.html');
  }
  if (!existsSync(filePath)) {
    response.writeHead(404);
    response.end('not found');
    return;
  }
  response.writeHead(200, { 'Content-Type': MIME[extname(filePath)] || 'application/octet-stream' });
  response.end(readFileSync(filePath));
});

await new Promise((resolveReady) => server.listen(PORT, '127.0.0.1', resolveReady));

const REF_PATTERN = /(?:href|src)="([^"]+)"/g;
let failed = 0;

console.log('='.repeat(70));
console.log(`子目录部署检查：${BASE}/`);
console.log('='.repeat(70));

for (const page of PAGES) {
  const pageUrl = `${BASE}/${page}`;
  const response = await fetch(pageUrl);

  if (!response.ok) {
    failed += 1;
    console.log(`✗ ${page}  页面本身返回 ${response.status}`);
    continue;
  }

  const html = await response.text();
  const refs = new Set();

  for (const match of html.matchAll(REF_PATTERN)) {
    const ref = match[1];
    if (!ref || ref.startsWith('#') || ref.startsWith('http') || ref.startsWith('data:')) continue;
    refs.add(ref);
  }

  const problems = [];
  let absoluteCount = 0;

  for (const ref of refs) {
    if (ref.startsWith('/') && !ref.startsWith('//')) {
      absoluteCount += 1;
      problems.push(`${ref}（根路径绝对引用，子目录会 404）`);
      continue;
    }
    const resolved = new URL(ref, pageUrl);
    const asset = await fetch(resolved);
    if (!asset.ok) problems.push(`${ref}（${asset.status}）`);
  }

  if (problems.length === 0) {
    console.log(`✓ ${page}  引用 ${refs.size} 个资源，全部 200${absoluteCount ? '' : ''}`);
  } else {
    failed += 1;
    console.log(`✗ ${page}`);
    problems.forEach((item) => console.log(`    - ${item}`));
  }
}

// favicon 单独确认一次
const favicon = await fetch(`${BASE}/favicon.svg`);
console.log(
  `${favicon.ok ? '✓' : '✗'} favicon.svg  ${favicon.status}  ${favicon.headers.get('content-type') || ''}`,
);
if (!favicon.ok) failed += 1;

server.close();
console.log('='.repeat(70));
console.log(failed === 0 ? '子目录部署检查通过' : `子目录部署检查失败 ${failed} 项`);
process.exit(failed === 0 ? 0 : 1);
