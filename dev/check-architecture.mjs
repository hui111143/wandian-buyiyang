/**
 * 架构自检：检查 src/js 的依赖图
 * ---------------------------------------------------------------------------
 * 用法：node dev/check-architecture.mjs
 *
 * 检查三件事：
 *   1. 有没有循环依赖
 *   2. 是否违反分层规则（core 不能依赖页面，页面之间不能互相引用等）
 *   3. 有没有引入 npm 包（本项目 src 内只允许相对路径导入，保证零运行时依赖）
 */

import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src', 'js');

async function collectJsFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await collectJsFiles(full)));
    else if (entry.name.endsWith('.js')) files.push(full);
  }
  return files;
}

const importPattern = /(?:^|[\s;])import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;

const files = await collectJsFiles(SRC);
const graph = new Map();
const bareImports = [];

for (const file of files) {
  const code = await readFile(file, 'utf8');
  const deps = [];
  for (const match of code.matchAll(importPattern)) {
    const spec = match[1];
    if (!spec.startsWith('.')) {
      bareImports.push({ file: relative(SRC, file), spec });
      continue;
    }
    const target = resolve(dirname(file), spec);
    deps.push(relative(SRC, target).split(sep).join('/'));
  }
  graph.set(relative(SRC, file).split(sep).join('/'), deps);
}

/* ---------- 1. 循环依赖 ---------- */
const cycles = [];
const visiting = new Set();
const visited = new Set();
const stack = [];

function walk(node) {
  if (visiting.has(node)) {
    const start = stack.indexOf(node);
    cycles.push([...stack.slice(start), node].join(' → '));
    return;
  }
  if (visited.has(node)) return;

  visiting.add(node);
  stack.push(node);
  for (const dep of graph.get(node) || []) {
    if (graph.has(dep)) walk(dep);
  }
  stack.pop();
  visiting.delete(node);
  visited.add(node);
}

for (const node of graph.keys()) walk(node);

/* ---------- 2. 分层规则 ---------- */
function pageKey(file) {
  // pages/wheel.js -> wheel；pages/wheel/canvas.js -> wheel
  return file
    .replace(/^pages\//, '')
    .split('/')[0]
    .replace(/\.js$/, '');
}

const RULES = [
  {
    name: 'core 不能依赖页面 / 骨架 / 组合根 / 业务数据',
    match: (file) => file.startsWith('core/'),
    forbid: (dep) =>
      dep.startsWith('pages/') ||
      dep.startsWith('data/') ||
      dep === 'layout.js' ||
      dep === 'app.js',
  },
  {
    name: 'layout 只允许依赖 config、core/icons、core/dom',
    match: (file) => file === 'layout.js',
    forbid: (dep) => !['config.js', 'core/icons.js', 'core/dom.js'].includes(dep),
  },
  {
    name: 'app 只允许依赖 layout 与 core/*',
    match: (file) => file === 'app.js',
    forbid: (dep) => !(dep === 'layout.js' || dep.startsWith('core/')),
  },
  {
    name: '页面之间不能互相引用（同页子模块除外）',
    match: (file) => file.startsWith('pages/'),
    forbid: (dep, file) => dep.startsWith('pages/') && pageKey(dep) !== pageKey(file),
  },
  {
    name: 'data 只放纯数据，不依赖 DOM / 存储',
    match: (file) => file.startsWith('data/'),
    forbid: (dep) =>
      dep.startsWith('pages/') ||
      dep === 'layout.js' ||
      /^core\/(dom|toast|storage|boot)\.js$/.test(dep),
  },
  {
    name: 'config 不依赖任何模块',
    match: (file) => file === 'config.js',
    forbid: () => true,
  },
];

const violations = [];
for (const [file, deps] of graph) {
  for (const rule of RULES) {
    if (!rule.match(file)) continue;
    for (const dep of deps) {
      if (rule.forbid(dep, file)) {
        violations.push({ rule: rule.name, file, dep });
      }
    }
  }
}

/* ---------- 3. 结果 ---------- */
const line = '-'.repeat(64);
console.log(line);
console.log(`架构自检：共 ${graph.size} 个模块`);
console.log(line);

let failed = false;

if (cycles.length === 0) {
  console.log('✓ 无循环依赖');
} else {
  failed = true;
  console.log('✗ 发现循环依赖：');
  cycles.forEach((cycle) => console.log(`   ${cycle}`));
}

if (violations.length === 0) {
  console.log('✓ 分层规则全部通过');
} else {
  failed = true;
  console.log('✗ 违反分层规则：');
  violations.forEach((v) => console.log(`   [${v.rule}] ${v.file} → ${v.dep}`));
}

if (bareImports.length === 0) {
  console.log('✓ src 内没有引入 npm 包（零运行时依赖）');
} else {
  failed = true;
  console.log('✗ src 内出现非相对路径导入：');
  bareImports.forEach((i) => console.log(`   ${i.file} → ${i.spec}`));
}

console.log(line);
console.log('依赖图：');
for (const [file, deps] of [...graph].sort()) {
  console.log(`  ${file}${deps.length ? ` → ${deps.join(', ')}` : ''}`);
}

process.exit(failed ? 1 : 0);
