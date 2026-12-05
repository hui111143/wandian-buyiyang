/**
 * 页面：幸运抽签（draw.html）
 * ---------------------------------------------------------------------------
 * 页面只做编排：读数据、绑事件、调卡片。
 * 具体能力拆在 draw/ 目录：
 *   picker.js       名单解析、洗牌、抽取、分组（纯函数）
 *   store.js        存储校验与状态变更（纯函数 + 读写）
 *   result-card.js  待机 / 结果 / 抽完 三块渲染与揭示动画
 *
 * 数据一致性策略：
 *   名单是连续输入，不能每次按键都事务化（会吞掉正在输入的内容）。
 *   所以输入时立即更新内存与界面，落盘走 400ms 防抖；
 *   而「抽取」「重置」「切模式」这些一次性动作，一律先落盘、成功后才提交内存。
 */

import { boot } from '../app.js';
import { randomInt } from '../core/random.js';
import { toastError, toastSuccess } from '../core/toast.js';
import {
  MAX_GROUPS,
  MAX_ITEMS,
  MAX_NAME_LENGTH,
  parseNames,
  pickOne,
  pickUnique,
  splitGroups,
} from './draw/picker.js';
import {
  loadPool,
  savePool,
  withDrawn,
  withGroupCount,
  withGroupResult,
  withItems,
  withMode,
} from './draw/store.js';
import { createDrawCard } from './draw/result-card.js';

boot();

/* ---------------------------------------------------- 减少动态效果偏好 */

const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

function applyMotionPreference() {
  document.documentElement.dataset.motion = motionQuery.matches ? 'reduce' : 'full';
}

applyMotionPreference();
if (typeof motionQuery.addEventListener === 'function') {
  motionQuery.addEventListener('change', applyMotionPreference);
}

/* ---------------------------------------------------------------- 元素 */

const els = {
  input: document.getElementById('draw-input'),
  count: document.getElementById('draw-count'),
  note: document.getElementById('draw-note'),
  modes: document.querySelector('#draw-modes .segmented'),
  groups: document.getElementById('draw-groups'),
  groupMinus: document.getElementById('group-minus'),
  groupPlus: document.getElementById('group-plus'),
  groupCount: document.getElementById('group-count'),
  pick: document.getElementById('draw-pick'),
  pickLabel: document.getElementById('draw-pick-label'),
  reset: document.getElementById('draw-reset'),
  hint: document.getElementById('draw-hint'),
  sideNote: document.getElementById('draw-side-note'),
  idle: document.getElementById('draw-idle'),
  idleText: document.getElementById('draw-idle-text'),
  result: document.getElementById('draw-result'),
  resultLabel: document.getElementById('draw-result-label'),
  resultName: document.getElementById('draw-result-name'),
  empty: document.getElementById('draw-empty'),
  emptyText: document.getElementById('draw-empty-text'),
  groupsResult: document.getElementById('draw-groups-result'),
  groupsGrid: document.getElementById('draw-groups-grid'),
  statTotal: document.getElementById('stat-total'),
  statDrawn: document.getElementById('stat-drawn'),
  statLeft: document.getElementById('stat-left'),
  statLabelDrawn: document.getElementById('stat-label-drawn'),
  statLabelLeft: document.getElementById('stat-label-left'),
};

const card = createDrawCard({
  idle: els.idle,
  idleText: els.idleText,
  result: els.result,
  name: els.resultName,
  label: els.resultLabel,
  empty: els.empty,
  emptyText: els.emptyText,
  groups: els.groupsResult,
  groupsGrid: els.groupsGrid,
  random: randomInt,
});

/* ---------------------------------------------------------------- 状态 */

const MODES = [
  { key: 'repeat', label: '抽一个' },
  { key: 'unique', label: '不重复' },
  { key: 'group', label: '随机分组' },
];

const state = {
  pool: loadPool(),
  pending: null, // 解析后还没落盘的名单；null 表示内存与存储一致
  animating: false,
  saveError: null, // 上一次落盘失败的原因；成功后清空，用于常驻提示
};

let saveTimer = null;
let saveFailureNotified = false;

/** 输入停顿多久之后尝试落盘 */
const SAVE_DEBOUNCE_MS = 400;

/* ---------------------------------------------------------------- 工具 */

function storageMessage(error) {
  if (error === 'quota') return '浏览器存储空间已满，名单没能保存';
  if (error === 'unavailable') return '当前浏览器禁用了本地存储，名单没能保存';
  return '保存失败，请稍后再试';
}

/** 当前应当参与抽取的名单（考虑还没落盘的输入） */
function effectiveItems() {
  return state.pending ? state.pending.items : state.pool.items;
}

/** 已抽记录里仍然有效的部分 */
function validDrawn(items = effectiveItems()) {
  const valid = new Set(items);
  return state.pool.drawn.filter((name) => valid.has(name));
}

/**
 * 把待保存的名单落盘。
 * 成功后提交内存；失败则保留 pending，调用方负责提示。
 * @returns {{ ok: boolean, error?: string|null }}
 */
function flushPending() {
  // 走到这里说明存的是最新名单，原来那次防抖已经没有意义，直接取消，
  // 避免定时器到点后再跑一遍（虽然那时 pending 已空，但取消掉更明确）
  window.clearTimeout(saveTimer);
  saveTimer = null;

  if (!state.pending) return { ok: true };

  const nextPool = withItems(state.pool, state.pending.items);
  const saved = savePool(nextPool);
  if (!saved.ok) {
    state.saveError = saved.error;
    renderHint();
    return { ok: false, error: saved.error };
  }

  state.pool = nextPool;
  state.pending = null;
  state.saveError = null;
  saveFailureNotified = false;
  renderHint();
  return { ok: true };
}

/* ---------------------------------------------------------------- 渲染 */

function renderModes() {
  if (!els.modes) return;
  els.modes.replaceChildren();

  for (const mode of MODES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'segmented__item';
    button.dataset.mode = mode.key;
    button.textContent = mode.label;
    button.setAttribute('aria-pressed', String(mode.key === state.pool.mode));
    button.addEventListener('click', () => selectMode(mode.key));
    els.modes.append(button);
  }
}

function renderNote(stats) {
  if (!stats) {
    els.note.hidden = true;
    return;
  }

  const parts = [];
  if (stats.duplicate > 0) parts.push(`${stats.duplicate} 条重复已自动去掉`);
  if (stats.tooLong > 0) parts.push(`${stats.tooLong} 条超过 ${MAX_NAME_LENGTH} 字已忽略`);
  if (stats.overflow > 0) parts.push(`超过 ${MAX_ITEMS} 条的部分没有纳入`);

  if (parts.length === 0) {
    els.note.hidden = true;
    els.note.textContent = '';
    return;
  }

  els.note.textContent = parts.join('，');
  els.note.hidden = false;
}

function updateStats() {
  const items = effectiveItems();
  const drawn = validDrawn(items);
  const total = items.length;
  const isUnique = state.pool.mode === 'unique';
  const isGroup = state.pool.mode === 'group';

  els.count.textContent = `共 ${total} 个`;
  els.statTotal.textContent = String(total);

  if (isGroup) {
    const groups = state.pool.groups;
    const base = Math.floor(total / groups);
    const rest = total % groups;

    els.statLabelDrawn.textContent = '组数';
    els.statDrawn.textContent = String(groups);
    els.statLabelLeft.textContent = '每组';
    els.statLeft.textContent =
      total === 0 ? '—' : rest === 0 ? String(base) : `${base}–${base + 1}`;
  } else {
    els.statLabelDrawn.textContent = '已抽';
    els.statDrawn.textContent = isUnique ? String(drawn.length) : '—';
    els.statLabelLeft.textContent = '剩余';
    els.statLeft.textContent = isUnique ? String(total - drawn.length) : String(total);
  }

  els.reset.disabled = isGroup || !isUnique || drawn.length === 0;

  if (isGroup) {
    els.sideNote.textContent = '随机分组只打散名单，不记录已抽';
  } else if (isUnique) {
    els.sideNote.textContent = '不重复模式下，抽过的名字不会再出现';
  } else {
    els.sideNote.textContent = '抽一个模式下不记录已抽，谁都可能被重复抽到';
  }
}

/** 组数控件的可用状态与显示 */
function renderGroupControl() {
  const isGroup = state.pool.mode === 'group';
  els.groups.hidden = !isGroup;
  if (!isGroup) return;

  const total = effectiveItems().length;
  const max = Math.min(MAX_GROUPS, Math.max(1, total));

  els.groupCount.textContent = String(state.pool.groups);
  els.groupMinus.disabled = state.pool.groups <= 1;
  els.groupPlus.disabled = state.pool.groups >= max;
}

/**
 * 只刷新提示文案，不碰结果卡。
 * 单独拆出来是因为防抖保存结束时要更新提示，但那时不能动结果卡。
 */
function renderHint() {
  const items = effectiveItems();
  const empty = items.length === 0;
  const isUnique = state.pool.mode === 'unique';
  const isGroup = state.pool.mode === 'group';
  const exhausted = isUnique && validDrawn(items).length >= items.length;

  if (state.saveError) {
    els.hint.textContent = `${storageMessage(state.saveError)}，点抽签会再试一次`;
  } else if (empty) {
    els.hint.textContent = '先在上面填几个名字，一行一个';
  } else if (isGroup) {
    if (state.pool.groups > items.length) {
      els.hint.textContent = `组数不能超过人数，当前只有 ${items.length} 个人`;
    } else if (state.pending) {
      els.hint.textContent = '名单有改动，分组前会先保存';
    } else if (state.pool.groupResult.length > 0) {
      els.hint.textContent = `已分成 ${state.pool.groups} 组，改名单或组数会重新分`;
    } else {
      els.hint.textContent = `点「开始分组」，把 ${items.length} 个人打散`;
    }
  } else if (exhausted) {
    els.hint.textContent = '都抽完了，可以重置再来一轮';
  } else if (state.pending) {
    els.hint.textContent = '名单有改动，抽签前会自动保存';
  } else if (isUnique) {
    els.hint.textContent = `还剩 ${items.length - validDrawn(items).length} 个没抽过`;
  } else {
    els.hint.textContent = '名单只存在这台设备，不会上传';
  }
}

/** 当前分组结果是否仍然完整覆盖这份名单 */
function groupsMatchItems(items) {
  const result = state.pool.groupResult;
  if (result.length === 0) return false;
  if (result.length !== state.pool.groups) return false;

  const flat = result.flat();
  if (flat.length !== items.length) return false;

  const allowed = new Set(items);
  const seen = new Set();
  for (const name of flat) {
    if (!allowed.has(name)) return false;
    if (seen.has(name)) return false;
    seen.add(name);
  }
  return true;
}

/**
 * 刷新按钮与提示，并按需切换结果卡。
 * @param {{ keepCard?: boolean }} [options]
 *   keepCard = true 时只更新控件与提示，不动结果卡。
 *   抽中最后一人时必须用它：那一步之后状态已经是「抽完」，
 *   但刚揭示的结果还得留在屏幕上，不能立刻被空态替换。
 */
function updateControls(options = {}) {
  const keepCard = Boolean(options.keepCard);
  const items = effectiveItems();
  const empty = items.length === 0;
  const isUnique = state.pool.mode === 'unique';
  const isGroup = state.pool.mode === 'group';
  const exhausted = isUnique && validDrawn(items).length >= items.length;
  const groupTooMany = isGroup && state.pool.groups > items.length;

  els.pick.disabled = empty || exhausted || groupTooMany || state.animating;

  if (els.pickLabel) {
    if (state.animating) {
      els.pickLabel.textContent = isGroup ? '分组中…' : '抽签中…';
    } else {
      els.pickLabel.textContent = isGroup ? '开始分组' : '抽一个';
    }
  }

  renderGroupControl();
  renderHint();

  if (keepCard) return;

  if (empty) {
    card.showIdle('填几个名字，就能开始抽了');
  } else if (exhausted) {
    card.showExhausted(`都抽完了，${items.length} 个名字全抽过一遍`);
  } else if (card.getPhase() === 'empty') {
    // 从「抽完」状态补充了名单：空态不再成立，切回待机。
    // 只在卡片当前是空态时才切，正常编辑不会覆盖还站得住的结果卡。
    const left = items.length - validDrawn(items).length;
    card.showIdle(`名单更新了，还剩 ${left} 个没抽过`);
  } else if (card.getPhase() === 'groups' && !groupsMatchItems(items)) {
    // 名单还在防抖里没落盘，但已经和现有分组对不上了：先退回待机，别让旧分组看起来还有效
    card.showIdle('名单变了，重新分一次');
  }
}

/* ---------------------------------------------------------------- 动作 */

async function pick() {
  if (state.animating) return;

  const flushed = flushPending();
  if (!flushed.ok) {
    toastError(storageMessage(flushed.error));
    return;
  }

  const items = state.pool.items;
  if (items.length === 0) {
    toastError('先填几个名字');
    return;
  }

  if (state.pool.mode === 'group') {
    if (state.pool.groups > items.length) {
      toastError(`组数不能超过人数，当前只有 ${items.length} 个人`);
      return;
    }

    const groups = splitGroups(items, state.pool.groups, { random: randomInt });
    if (!groups) {
      toastError(`组数不能超过人数，当前只有 ${items.length} 个人`);
      return;
    }

    // 先落盘，成功之后才渲染：写失败时页面上不会出现分组
    const nextPool = withGroupResult(state.pool, groups);
    const saved = savePool(nextPool);
    if (!saved.ok) {
      toastError(storageMessage(saved.error));
      return;
    }

    state.pool = nextPool;
    updateStats();
    updateControls();
    card.showGroups(groups);
    return;
  }

  if (state.pool.mode === 'unique') {
    const name = pickUnique(items, state.pool.drawn);
    if (!name) {
      // 已经抽完。此时按钮是禁用的，正常点不到；保留当前卡片，
      // 不要把刚抽到的最后一人替换成空态
      updateControls({ keepCard: true });
      return;
    }

    // 关键：先把新的 drawn 写进去，成功之后才更新结果卡
    const nextPool = withDrawn(state.pool, [...state.pool.drawn, name]);
    const saved = savePool(nextPool);
    if (!saved.ok) {
      toastError(storageMessage(saved.error));
      return; // 不显示结果，也不假装抽过
    }

    state.pool = nextPool;
    updateStats();
    // 抽中的可能就是最后一人，这两处都保留结果卡，等 reveal 结束后再定
    updateControls({ keepCard: true });

    state.animating = true;
    await card.reveal(name, items, { reduceMotion: motionQuery.matches });
    state.animating = false;
    // 抽完时按钮禁用、提示改成「都抽完了」，但刚抽到的名字继续显示
    updateControls({ keepCard: true });
    return;
  }

  // 可重复模式不改任何持久状态，抽完直接展示
  const name = pickOne(items);
  state.animating = true;
  await card.reveal(name, items, { reduceMotion: motionQuery.matches });
  state.animating = false;
  updateControls();
}

function selectMode(key) {
  if (key === state.pool.mode) return;

  const flushed = flushPending();
  if (!flushed.ok) {
    toastError(storageMessage(flushed.error));
    return;
  }

  const nextPool = withMode(state.pool, key);
  const saved = savePool(nextPool);
  if (!saved.ok) {
    toastError(storageMessage(saved.error));
    return;
  }

  state.pool = nextPool;
  renderModes();
  updateStats();
  updateControls();

  if (key === 'group') {
    // 上一次的分组结果如果还和当前名单对得上，切回来照样能看
    if (groupsMatchItems(effectiveItems())) {
      card.showGroups(state.pool.groupResult);
    } else {
      card.showIdle('随机分组：选好组数，点「开始分组」');
    }
    return;
  }

  card.showIdle(
    key === 'unique' ? '不重复模式：抽过的不会再出现' : '抽一个模式：每次都是全新的随机',
  );
}

/**
 * 调整分组数量。组数变化会让旧分组结果作废（withGroupCount 负责清空），
 * 所以这里必须把卡片退回待机，不能让用户以为旧分组还有效。
 */
function changeGroups(delta) {
  const items = effectiveItems();
  const max = Math.min(MAX_GROUPS, Math.max(1, items.length));
  const next = Math.min(max, Math.max(1, state.pool.groups + delta));
  if (next === state.pool.groups) return;

  const flushed = flushPending();
  if (!flushed.ok) {
    toastError(storageMessage(flushed.error));
    return;
  }

  const nextPool = withGroupCount(state.pool, next);
  const saved = savePool(nextPool);
  if (!saved.ok) {
    toastError(storageMessage(saved.error));
    return;
  }

  state.pool = nextPool;
  updateStats();
  updateControls();
  card.showIdle(`已改成 ${next} 组，点「开始分组」重新分`);
}

function reset() {
  const flushed = flushPending();
  if (!flushed.ok) {
    toastError(storageMessage(flushed.error));
    return;
  }

  if (state.pool.drawn.length === 0) return;

  const nextPool = withDrawn(state.pool, []);
  const saved = savePool(nextPool);
  if (!saved.ok) {
    toastError(storageMessage(saved.error));
    return;
  }

  state.pool = nextPool;
  updateStats();
  updateControls();
  card.showIdle(`已重置，${state.pool.items.length} 个名字重新回到签筒`);
  toastSuccess('已重置抽签记录');
}

/** 400ms 防抖：连续输入只在停下来之后写一次 */
function scheduleSave() {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    const result = flushPending();
    if (!result.ok && !saveFailureNotified) {
      toastError(storageMessage(result.error));
      saveFailureNotified = true;
    }
  }, SAVE_DEBOUNCE_MS);
}

function handleInput() {
  const { items, stats } = parseNames(els.input.value);
  state.pending = { items, stats };

  renderNote(stats);
  updateStats();
  updateControls();

  scheduleSave();
}

/* ---------------------------------------------------------------- 初始化 */

/**
 * 离开页面前的尽力保存。
 * 防抖窗口是 400ms，用户在这段时间内刷新或关页面会丢掉最后一次输入，
 * 所以在这两个时机同步落一次盘。
 *
 * 边界：
 *   - 已经存成功的（pending 为 null）不会重复写
 *   - 写失败时 pending 保留，不提示成功，也不弹确认框
 *   - 浏览器崩溃、被系统强杀时无法保证
 */
function flushOnLeave() {
  flushPending();
}

function bindEvents() {
  els.input.addEventListener('input', handleInput);
  els.pick.addEventListener('click', pick);
  els.reset.addEventListener('click', reset);
  els.groupMinus.addEventListener('click', () => changeGroups(-1));
  els.groupPlus.addEventListener('click', () => changeGroups(1));

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushOnLeave();
  });
  window.addEventListener('pagehide', flushOnLeave);
}

bindEvents();
renderModes();

els.input.value = state.pool.items.join('\n');
updateStats();
updateControls();

// 上次的分组结果如果和当前名单、组数都对得上，刷新后照常显示
if (state.pool.mode === 'group' && groupsMatchItems(state.pool.items)) {
  card.showGroups(state.pool.groupResult);
} else if (state.pool.items.length > 0) {
  const drawn = validDrawn();
  // 已经全抽完时不要覆盖 updateControls() 给出的「都抽完了」空态，
  // 否则会显示成「还剩 0 个」，和下面的提示条自相矛盾。
  if (state.pool.mode === 'unique' && drawn.length > 0 && drawn.length < state.pool.items.length) {
    card.showIdle(`上次已经抽了 ${drawn.length} 个，还剩 ${state.pool.items.length - drawn.length} 个`);
  }
}
