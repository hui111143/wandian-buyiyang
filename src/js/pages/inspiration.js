/**
 * 页面：今日灵感（inspiration.html）
 * ---------------------------------------------------------------------------
 * 页面只做编排：读数据、绑事件、调卡片。
 * 具体能力拆在 inspiration/ 目录：
 *   picker.js     建池与抽样（纯函数，随机源可注入）
 *   favorites.js  收藏与分类偏好的存取（3C 接入）
 *   card.js       提示卡 / 结果卡 / 空态的渲染与动画
 *
 * 当前阶段（3B）：提示卡 → 点按钮生成 → 再来一条 → 分类筛选。
 * 收藏按钮与收藏列表已占位，逻辑在 3C 接通。
 */

import { boot } from '../app.js';
import { CATEGORIES, INSPIRATIONS } from '../data/inspirations.js';
import { ALL_CATEGORY, buildPool, pickInspiration } from './inspiration/picker.js';
import { createInspirationCard } from './inspiration/card.js';

boot();

/* ---------------------------------------------------- 减少动态效果偏好 */

const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

function applyMotionPreference() {
  // CSS 与 E2E 都读这个属性，避免去比对动画中间帧
  document.documentElement.dataset.motion = motionQuery.matches ? 'reduce' : 'full';
}

applyMotionPreference();
if (typeof motionQuery.addEventListener === 'function') {
  motionQuery.addEventListener('change', applyMotionPreference);
}

/* ---------------------------------------------------------------- 元素 */

const els = {
  filters: document.getElementById('inspiration-filters'),
  segmented: document.querySelector('#inspiration-filters .segmented'),
  next: document.getElementById('inspiration-next'),
  nextLabel: document.getElementById('inspiration-next-label'),
  fav: document.getElementById('inspiration-fav'),
  favLabel: document.getElementById('inspiration-fav-label'),
  hint: document.getElementById('inspiration-hint'),
  reset: document.getElementById('inspiration-reset'),
  intro: document.getElementById('inspiration-intro'),
  card: document.getElementById('inspiration-card'),
  cat: document.getElementById('inspiration-cat'),
  text: document.getElementById('inspiration-text'),
  empty: document.getElementById('inspiration-empty'),
  emptyText: document.getElementById('inspiration-empty-text'),
};

const card = createInspirationCard({
  intro: els.intro,
  card: els.card,
  cat: els.cat,
  text: els.text,
  empty: els.empty,
  emptyText: els.emptyText,
});

/* ---------------------------------------------------------------- 状态 */

const state = {
  phase: 'intro', // intro | result | empty
  category: ALL_CATEGORY,
  current: null,
  animating: false,
};

/** 分类 key → 中文名，用于卡片上的角标 */
const CATEGORY_LABELS = new Map([
  [ALL_CATEGORY, '全部'],
  ...CATEGORIES.map((item) => [item.key, item.label]),
]);

const ENTER_ANIMATION_MS = 320;

/* ---------------------------------------------------------------- 工具 */

function currentPool() {
  return buildPool(INSPIRATIONS, { category: state.category });
}

function renderFilters() {
  if (!els.segmented) return;
  els.segmented.replaceChildren();

  const items = [{ key: ALL_CATEGORY, label: '全部' }, ...CATEGORIES];
  for (const item of items) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'segmented__item';
    button.dataset.cat = item.key;
    button.textContent = item.label;
    button.setAttribute('aria-pressed', String(item.key === state.category));
    button.addEventListener('click', () => selectCategory(item.key));
    els.segmented.append(button);
  }
}

function updateControls() {
  if (els.nextLabel) {
    els.nextLabel.textContent = state.phase === 'intro' ? '给我一点灵感' : '再来一条';
  }

  if (state.phase === 'result') {
    els.hint.textContent = '不喜欢就再来一条，喜欢就记住它';
  } else if (state.phase === 'empty') {
    els.hint.textContent = '换个分类，或者回到全部看看';
  } else {
    els.hint.textContent = '5 个分类，110 条小灵感，每个机会均等';
  }
}

/* ---------------------------------------------------------------- 主流程 */

function generate() {
  if (state.animating) return; // 动画期间不重复触发

  const pool = currentPool();

  if (pool.length === 0) {
    state.phase = 'empty';
    state.current = null;
    card.showEmpty('这个分类暂时没有内容，换个分类试试');
    updateControls();
    return;
  }

  const item = pickInspiration(pool, {
    excludeId: state.current ? state.current.id : null,
  });

  if (!item) {
    state.phase = 'empty';
    card.showEmpty('暂时没有可抽的内容');
    updateControls();
    return;
  }

  state.current = item;
  state.phase = 'result';
  card.showResult(item, CATEGORY_LABELS.get(item.cat) || item.cat);

  state.animating = true;
  window.setTimeout(() => {
    state.animating = false;
  }, ENTER_ANIMATION_MS);

  updateControls();
}

function selectCategory(key) {
  if (key === state.category) return;

  state.category = key;
  renderFilters();

  // 已经有内容时，切分类立即在新范围里抽一条；还在提示卡就只更新筛选
  if (state.phase === 'result' || state.phase === 'empty') {
    generate();
  } else {
    updateControls();
  }
}

function resetToAll() {
  state.category = ALL_CATEGORY;
  renderFilters();
  generate();
}

function bindEvents() {
  els.next.addEventListener('click', generate);
  els.reset.addEventListener('click', resetToAll);
}

/* ---------------------------------------------------------------- 初始化 */

bindEvents();
renderFilters();
card.showIntro();
updateControls();
