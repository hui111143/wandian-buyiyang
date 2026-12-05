/**
 * 页面：今日灵感（inspiration.html）
 * ---------------------------------------------------------------------------
 * 页面只做编排：读数据、绑事件、调卡片。
 * 具体能力拆在 inspiration/ 目录：
 *   picker.js     建池与抽样（纯函数，随机源可注入）
 *   favorites.js  收藏与分类偏好的存取、清洗
 *   card.js       提示卡 / 结果卡 / 空态的渲染与动画
 *
 * 三个阶段的能力都在这一个文件里编排：
 *   3B 提示卡 → 生成 → 再来一条 → 分类筛选
 *   3C 收藏 / 取消收藏 / 只看收藏 / 失效收藏清洗 / 写入失败回滚
 */

import { boot } from '../app.js';
import { toastError, toastSuccess } from '../core/toast.js';
import { CATEGORIES, CATEGORY_KEYS, INSPIRATIONS, INSPIRATION_IDS } from '../data/inspirations.js';
import { ALL_CATEGORY, buildPool, pickInspiration } from './inspiration/picker.js';
import { createInspirationCard } from './inspiration/card.js';
import { loadCategory, loadFavorites, saveCategory, saveFavorites } from './inspiration/favorites.js';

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
  favCount: document.getElementById('favorites-count'),
  favList: document.getElementById('favorites-list'),
  favEmpty: document.getElementById('favorites-empty'),
  onlyFavorites: document.getElementById('favorites-only'),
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
  onlyFavorites: false,
  current: null,
  favorites: [], // 已清洗的有效 id，顺序为「最近收藏在前」
  animating: false,
};

/** 分类 key → 中文名，用于卡片角标与收藏列表 */
const CATEGORY_LABELS = new Map([
  [ALL_CATEGORY, '全部'],
  ...CATEGORIES.map((item) => [item.key, item.label]),
]);

/** id → 条目，供收藏列表与跳转复用 */
const INSPIRATION_BY_ID = new Map(INSPIRATIONS.map((item) => [item.id, item]));

const ENTER_ANIMATION_MS = 320;

/**
 * 入场动画的短锁。
 * 只用来挡住「连点抽卡」，不挡「切分类」——切分类是用户的明确意图，
 * 必须立刻生效，否则会出现「按钮选中新分类、卡片还是旧内容」的不一致。
 */
let animTimer = null;

function lockAnimation() {
  state.animating = true;
  window.clearTimeout(animTimer);
  animTimer = window.setTimeout(() => {
    state.animating = false;
  }, ENTER_ANIMATION_MS);
}

/* ---------------------------------------------------------------- 工具 */

function currentPool() {
  return buildPool(INSPIRATIONS, {
    category: state.category,
    onlyFavorites: state.onlyFavorites,
    favorites: state.favorites,
  });
}

function storageMessage(error) {
  if (error === 'quota') return '浏览器存储空间已满，收藏没能保存';
  if (error === 'unavailable') return '当前浏览器禁用了本地存储，收藏没能保存';
  return '收藏保存失败，请稍后再试';
}

function emptyMessage() {
  if (state.onlyFavorites) {
    // 「一条收藏都没有」和「这个分类下没有收藏」是两回事，文案要分开，
    // 否则明明有收藏却提示「还没有收藏」，用户会以为数据丢了
    if (state.favorites.length === 0) return '还没有收藏，先随便抽几条看看';
    return '这个分类下还没有收藏，换个分类看看';
  }
  return '这个分类暂时没有内容，换个分类试试';
}

/* ---------------------------------------------------------------- 渲染 */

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

function renderFavorites() {
  els.favCount.textContent = String(state.favorites.length);

  els.favList.replaceChildren();

  for (const id of state.favorites) {
    const item = INSPIRATION_BY_ID.get(id);
    if (!item) continue; // 理论上已被清洗掉，双保险

    const li = document.createElement('li');

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'favorites-item';
    button.dataset.id = id;

    const cat = document.createElement('span');
    cat.className = 'favorites-item__cat';
    cat.textContent = CATEGORY_LABELS.get(item.cat) || '';

    const text = document.createElement('span');
    text.textContent = item.text; // 用户可见内容只走 textContent

    button.append(cat, text);
    button.addEventListener('click', () => showFavorite(id));

    li.append(button);
    els.favList.append(li);
  }

  els.favEmpty.hidden = state.favorites.length > 0;
}

function updateFavoriteButton() {
  const isFavorite =
    state.phase === 'result' && state.current
      ? state.favorites.includes(state.current.id)
      : false;

  els.fav.disabled = state.phase !== 'result';
  els.fav.setAttribute('aria-pressed', String(isFavorite));
  if (els.favLabel) els.favLabel.textContent = isFavorite ? '已收藏' : '收藏';
}

function updateControls() {
  if (els.nextLabel) {
    els.nextLabel.textContent = state.phase === 'intro' ? '给我一点灵感' : '再来一条';
  }
  els.next.disabled = state.phase === 'empty';

  if (state.phase === 'result') {
    els.hint.textContent = state.onlyFavorites
      ? `正在只看收藏（${state.favorites.length} 条）`
      : '不喜欢就再来一条，喜欢就收藏起来';
  } else if (state.phase === 'empty') {
    if (!state.onlyFavorites) {
      els.hint.textContent = '换个分类，或者回到全部看看';
    } else if (state.favorites.length === 0) {
      els.hint.textContent = '收藏是空的，先回全部抽几条';
    } else {
      els.hint.textContent = '这个分类下还没有收藏，换个分类看看';
    }
  } else {
    els.hint.textContent = `5 个分类，${INSPIRATIONS.length} 条小灵感，每个机会均等`;
  }

  updateFavoriteButton();
}

/* ---------------------------------------------------------------- 主流程 */

function generate(options = {}) {
  const force = Boolean(options && options.force);
  if (state.animating && !force) return; // 动画期间不重复触发，切分类等明确操作除外

  const pool = currentPool();

  if (pool.length === 0) {
    state.phase = 'empty';
    state.current = null;
    card.showEmpty(emptyMessage());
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
  lockAnimation();

  updateControls();
}

function selectCategory(key) {
  if (key === state.category) return;

  state.category = key;
  renderFilters();

  if (!saveCategory(key).ok) {
    console.warn('[玩点不一样] 记录分类偏好失败，下次会回到全部');
  }

  // 已经有内容时，切分类立即在新范围里抽一条；还在提示卡就只更新筛选。
  // force 会打断入场动画的短锁，保证「选中哪个分类，卡片就是哪个分类」。
  if (state.phase === 'result' || state.phase === 'empty') {
    generate({ force: true });
  } else {
    updateControls();
  }
}

function toggleFavorite() {
  if (state.phase !== 'result' || !state.current) return;

  const id = state.current.id;
  const wasFavorite = state.favorites.includes(id);
  const nextFavorites = wasFavorite
    ? state.favorites.filter((item) => item !== id)
    : [id, ...state.favorites];

  // 先写存储，成功后才提交内存；失败时按钮与列表都不动
  const saved = saveFavorites(nextFavorites);
  if (!saved.ok) {
    toastError(storageMessage(saved.error));
    return;
  }

  state.favorites = nextFavorites;
  renderFavorites();

  // 只看收藏模式下取消当前这条：立即移除，空了就切空态
  if (state.onlyFavorites && wasFavorite) {
    if (state.favorites.length === 0) {
      state.phase = 'empty';
      state.current = null;
      card.showEmpty(emptyMessage());
      updateControls();
    } else {
      generate({ force: true });
    }
  } else {
    updateFavoriteButton();
  }

  toastSuccess(wasFavorite ? '已取消收藏' : '已收藏');
}

function toggleFavoritesOnly(checked) {
  state.onlyFavorites = Boolean(checked);

  // 没有收藏时开启只看收藏，直接给空态，不抽
  if (state.onlyFavorites && state.favorites.length === 0) {
    state.phase = 'empty';
    state.current = null;
    card.showEmpty(emptyMessage());
    updateControls();
    return;
  }

  generate({ force: true });
}

/** 点击收藏列表里的某条：同步分类并直接展示，不重新抽 */
function showFavorite(id) {
  const item = INSPIRATION_BY_ID.get(id);
  if (!item) return;

  if (state.category !== item.cat && state.category !== ALL_CATEGORY) {
    state.category = item.cat;
    renderFilters();
    if (!saveCategory(item.cat).ok) {
      console.warn('[玩点不一样] 记录分类偏好失败，下次会回到全部');
    }
  }

  state.current = item;
  state.phase = 'result';
  card.showResult(item, CATEGORY_LABELS.get(item.cat) || item.cat);
  lockAnimation();
  updateControls();
}

function resetToAll() {
  state.category = ALL_CATEGORY;
  state.onlyFavorites = false;
  if (els.onlyFavorites) els.onlyFavorites.checked = false;

  renderFilters();
  generate({ force: true });
}

function bindEvents() {
  els.next.addEventListener('click', () => generate());
  els.reset.addEventListener('click', resetToAll);
  els.fav.addEventListener('click', toggleFavorite);

  if (els.onlyFavorites) {
    els.onlyFavorites.addEventListener('change', () => {
      toggleFavoritesOnly(els.onlyFavorites.checked);
    });
  }
}

/* ---------------------------------------------------------------- 初始化 */

const storedFavorites = loadFavorites(INSPIRATION_IDS);
state.favorites = storedFavorites;

const storedCategory = loadCategory(CATEGORY_KEYS);
state.category = storedCategory;

if (els.onlyFavorites) els.onlyFavorites.checked = false;

bindEvents();
renderFilters();
renderFavorites();
card.showIntro();
updateControls();
