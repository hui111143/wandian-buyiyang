/**
 * 页面：随机转盘（wheel.html）
 * ---------------------------------------------------------------------------
 * 页面只做编排：读数据、绑事件、调画布。
 * 具体能力拆在 wheel/ 目录：
 *   canvas.js         画扇区 + 旋转动画
 *   geometry.js       旋转角计算（纯函数，可单测）
 *   options-editor.js 选项列表
 *   store.js          本地存取与数据校验
 *   share-link.js     分享链接的组装与解析
 *
 * 随机与动画严格分开：先 randomInt 定下 index，再反推旋转角，
 * 动画只负责把指针转到那个扇区，不存在「停在别处却显示另一个结果」。
 */

import { boot } from '../app.js';
import { randomInt } from '../core/random.js';
import { toast, toastError, toastSuccess } from '../core/toast.js';
import { WHEEL_PRESETS, findPreset } from '../data/presets.js';
import { createWheelCanvas } from './wheel/canvas.js';
import { createOptionsEditor } from './wheel/options-editor.js';
import { buildShareUrl, readSharedWheel, SHARE_PARAM } from './wheel/share-link.js';
import * as store from './wheel/store.js';

boot();

const els = {
  canvas: document.getElementById('wheel-canvas'),
  wrap: document.querySelector('.wheel-canvas-wrap'),
  tabs: document.getElementById('wheel-tabs'),
  name: document.getElementById('wheel-name'),
  list: document.getElementById('options-list'),
  count: document.getElementById('options-count'),
  clear: document.getElementById('clear-options'),
  addForm: document.getElementById('options-add'),
  addInput: document.getElementById('option-input'),
  addError: document.getElementById('option-error'),
  spin: document.getElementById('spin-btn'),
  reset: document.getElementById('reset-btn'),
  save: document.getElementById('save-btn'),
  share: document.getElementById('share-btn'),
  remove: document.getElementById('delete-btn'),
  result: document.getElementById('wheel-result'),
  resultValue: document.getElementById('wheel-result-value'),
  hint: document.getElementById('wheel-hint'),
  shareBox: document.getElementById('share-fallback'),
  shareInput: document.getElementById('share-link-input'),
};

const spinLabel = els.spin ? els.spin.querySelector('.btn__label') : null;
const removeLabel = els.remove ? els.remove.querySelector('.btn__label') : null;
const addSubmit = els.addForm ? els.addForm.querySelector('button[type="submit"]') : null;

const state = {
  wheels: store.loadWheels(),
  current: { id: null, name: '', options: [] },
  spinning: false,
  hasSpun: false,
  dirty: false,
};

let drawTimer = null;
let deleteTimer = null;
let clearTimer = null;

const wheelCanvas = createWheelCanvas({ canvas: els.canvas, wrap: els.wrap });
const editor = createOptionsEditor({
  listEl: els.list,
  countEl: els.count,
  onChange: handleOptionsChange,
});

/* ------------------------------------------------------------------ 工具 */

/** 去掉空白后的选项，也是画布与实际抽取使用的唯一列表 */
function cleanOptions() {
  return state.current.options.map((item) => item.trim()).filter((item) => item.length > 0);
}

function isSaved(id) {
  return Boolean(id) && state.wheels.some((item) => item.id === id);
}

function storageMessage(error) {
  if (error === 'quota') return '浏览器存储空间已满，保存失败';
  if (error === 'unavailable') return '当前浏览器禁用了本地存储，保存失败';
  if (error === 'too-many') return `最多只能保存 ${store.MAX_WHEELS} 个转盘，先删一个再存`;
  return '保存失败，请稍后再试';
}

function presetWheel(preset) {
  return { id: preset.id, name: preset.name, options: [...preset.options] };
}

function scheduleDraw() {
  clearTimeout(drawTimer);
  // 旋转期间画布锁定，避免任何异步回调把动画用的选项换掉
  if (state.spinning) return;
  drawTimer = setTimeout(() => {
    if (state.spinning) return;
    wheelCanvas.setOptions(cleanOptions());
  }, 120);
}

/* ------------------------------------------------------------------ 渲染 */

function renderTabs() {
  els.tabs.replaceChildren();

  state.wheels.forEach((wheel) => {
    els.tabs.append(createTab({ id: wheel.id, name: wheel.name, preset: false }));
  });

  if (state.wheels.length > 0) {
    const divider = document.createElement('span');
    divider.className = 'wheel-tabs__divider';
    divider.textContent = '示例';
    els.tabs.append(divider);
  }

  WHEEL_PRESETS.forEach((preset) => {
    els.tabs.append(createTab({ id: preset.id, name: preset.name, preset: true }));
  });
}

function createTab({ id, name, preset }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = preset ? 'wheel-tab wheel-tab--preset' : 'wheel-tab';
  button.dataset.wheelId = id;
  if (id === state.current.id) button.setAttribute('aria-current', 'true');
  button.disabled = state.spinning;

  const label = document.createElement('span');
  label.textContent = name; // 用户内容只走 textContent
  button.append(label);

  button.addEventListener('click', () => switchWheel(id));
  return button;
}

function updateControls() {
  const options = cleanOptions();
  const hasEmpty = options.length !== state.current.options.length;
  const hasDuplicate = Boolean(store.findDuplicateOption(state.current.options));
  const canSpin = options.length >= 2 && !hasEmpty && !hasDuplicate && !state.spinning;

  els.spin.disabled = !canSpin;
  if (spinLabel) spinLabel.textContent = state.hasSpun ? '再转一次' : '开始转';

  els.reset.disabled = state.spinning || (!state.hasSpun && wheelCanvas.getRotation() === 0);
  els.save.disabled = state.spinning;
  els.share.disabled = state.spinning || options.length < 2 || hasEmpty || hasDuplicate;
  els.remove.disabled = state.spinning || !isSaved(state.current.id);
  els.clear.disabled = state.spinning || state.current.options.length === 0;

  if (state.spinning) {
    els.hint.textContent = '转盘正在转，稍等一下…';
  } else if (state.current.options.length === 0) {
    els.hint.textContent = '先添加选项，转盘才有东西可转';
  } else if (hasEmpty) {
    els.hint.textContent = '有空白选项，填好或删掉才能开始';
  } else if (hasDuplicate) {
    els.hint.textContent = `「${store.findDuplicateOption(state.current.options)}」重复了，改一下才能开始`;
  } else if (options.length < 2) {
    els.hint.textContent = '至少需要 2 个选项才能转';
  } else {
    els.hint.textContent = `共 ${options.length} 个选项，每个机会均等`;
  }
}

/**
 * 统一切换「旋转中」的交互锁。
 * 除了按钮，连名称、添加输入框、选项行和转盘标签一起锁上，
 * 保证动画期间当前转盘的任何状态都不会被改动。
 */
function setBusy(flag) {
  state.spinning = flag;

  els.name.disabled = flag;
  els.addInput.disabled = flag;
  if (addSubmit) addSubmit.disabled = flag;
  editor.setDisabled(flag);
  els.tabs.querySelectorAll('.wheel-tab').forEach((tab) => {
    tab.disabled = flag;
  });

  updateControls();
}

function setResultIdle() {
  els.result.dataset.state = 'idle';
  els.resultValue.textContent = '准备转啦';
}

function setResultSpinning() {
  els.result.dataset.state = 'spinning';
  els.resultValue.textContent = '转啊转…';
}

function setResultDone(text) {
  els.result.dataset.state = 'done';
  els.resultValue.textContent = text;
  // 重新触发一次弹入动画
  els.result.classList.remove('is-pop');
  void els.result.offsetWidth;
  els.result.classList.add('is-pop');
}

/* -------------------------------------------------------------- 数据加载 */

function loadWheel(wheel) {
  if (wheelCanvas.isSpinning()) wheelCanvas.cancel();

  state.current = {
    id: wheel.id || null,
    name: wheel.name || '',
    options: Array.isArray(wheel.options) ? wheel.options.map(String) : [],
  };
  state.spinning = false;
  state.hasSpun = false;

  els.name.value = state.current.name;
  editor.setOptions(state.current.options);
  // setOptions 会同步触发一次 onChange，这里把 dirty 复位
  state.dirty = false;

  wheelCanvas.reset();
  wheelCanvas.setOptions(cleanOptions());
  setResultIdle();
  resetDeleteButton();
  resetClearButton();
  renderTabs();
  setBusy(false);
}

function switchWheel(id) {
  if (state.spinning) return;
  if (id === state.current.id) return;

  // 有未保存的修改就先处理：存不下去（内容不完整或写入失败）时停下来，
  // 否则下面的 loadWheel 会把这些编辑直接覆盖掉
  const autoSave = autoSaveIfNeeded();
  if (autoSave === 'incomplete' || autoSave === 'failed') return;

  clearShareParam();

  const saved = state.wheels.find((item) => item.id === id);
  if (saved) {
    loadWheel(saved);
    store.saveActiveId(saved.id);
    return;
  }

  const preset = findPreset(id);
  if (preset) {
    loadWheel(presetWheel(preset));
    store.saveActiveId('');
  }
}

/**
 * 切换前处理当前转盘的未保存修改。
 *
 * 关键是把「没有修改」「改好了已存下」「改了但存不下去」区分开：
 * 第三种绝不能当成可以切换，否则用户清空名称、删到只剩一项之后再点别的盘，
 * 编辑就被 loadWheel 静默冲掉了。
 *
 * @returns {'clean'|'saved'|'incomplete'|'failed'}
 *   clean      没有未保存的修改，直接放行
 *   saved      有修改，且已成功写入，放行
 *   incomplete 有修改但内容不满足保存条件，必须阻止切换（已提示）
 *   failed     有修改但写入失败，必须阻止切换（已提示）
 */
function autoSaveIfNeeded() {
  if (!state.dirty) return 'clean';
  // 示例盘本来就不落盘，编辑后切走属于既有行为
  if (!isSaved(state.current.id)) return 'clean';

  const options = cleanOptions();
  const name = store.normalizeName(els.name.value);

  if (!name) {
    toastError('名称还是空的，先补个名字再切换，不然这次改动会丢');
    return 'incomplete';
  }
  if (options.length !== state.current.options.length) {
    toastError('还有空白选项，先填好或删掉再切换');
    return 'incomplete';
  }
  if (options.length < 2) {
    toastError('至少要 2 个有效选项，先补一个再切换');
    return 'incomplete';
  }

  // 自动保存同样不能绕过重复校验，否则重复项会被直接写进存储
  const duplicate = store.findDuplicateOption(state.current.options);
  if (duplicate) {
    setOptionsError(`「${duplicate}」重复了，改一下才能切换`);
    toastError(`存在重复选项「${duplicate}」，请修改后再切换`);
    return 'incomplete';
  }

  const target = state.wheels.find((item) => item.id === state.current.id);
  if (!target) return 'clean';

  // 先拼出新数组，写成功之前不动 state.wheels
  const nextWheels = state.wheels.map((item) =>
    item.id === target.id
      ? { ...item, name, options: [...options], updatedAt: Date.now() }
      : item,
  );

  const saved = store.persistWheels(nextWheels);
  if (!saved.ok) {
    toastError(`${storageMessage(saved.error)}。改动还在，处理好存储再切换`);
    return 'failed';
  }

  state.wheels = nextWheels;
  state.current.name = name;
  // 存储里存的是清洗后的选项，内存跟着对齐，避免两边不一致
  state.current.options = [...options];
  state.dirty = false;
  return 'saved';
}

/* ---------------------------------------------------------------- 选项 */

function handleOptionsChange(options) {
  if (state.spinning) return; // 动画期间不接受任何选项变更

  state.current.options = options;
  state.dirty = true;

  scheduleDraw();
  syncDuplicateState();
}

/**
 * 统一处理「重复选项」：标记输入框、给出提示、刷新按钮状态。
 * 重复判断忽略首尾空格，且不会拦截输入过程，只在结果上做限制。
 */
function syncDuplicateState() {
  const duplicate = store.findDuplicateOption(state.current.options);

  editor.markDuplicate(duplicate);
  setOptionsError(duplicate ? `「${duplicate}」重复了，换一个吧` : '');
  updateControls();
}

/** 选项区统一的错误提示位，内容只用 textContent 写入 */
function setOptionsError(message) {
  if (!message) {
    els.addError.hidden = true;
    els.addError.textContent = '';
    return;
  }
  els.addError.textContent = message;
  els.addError.hidden = false;
}

function showAddError(message) {
  setOptionsError(message);
  els.addInput.setAttribute('aria-invalid', 'true');
}

function clearAddError() {
  els.addInput.removeAttribute('aria-invalid');
  syncDuplicateState();
}

function handleAdd(event) {
  event.preventDefault();
  if (state.spinning) return; // 双保险：按钮禁用之外再挡一层

  const value = els.addInput.value.trim();

  if (!value) {
    showAddError('选项不能为空');
    els.addInput.focus();
    return;
  }
  if (state.current.options.length >= store.MAX_OPTIONS) {
    showAddError(`最多只能放 ${store.MAX_OPTIONS} 个选项`);
    return;
  }
  if (state.current.options.some((item) => item.trim() === value)) {
    showAddError(`「${value}」已经在列表里了`);
    return;
  }

  clearAddError();
  editor.add(value);
  els.addInput.value = '';
  els.addInput.focus();
}

function resetClearButton() {
  clearTimeout(clearTimer);
  els.clear.classList.remove('is-confirming');
  els.clear.textContent = '清空';
}

/** 清空选项采用「再点一次确认」，避免误触把列表清光 */
function handleClearOptions() {
  if (state.spinning || state.current.options.length === 0) return;

  if (!els.clear.classList.contains('is-confirming')) {
    els.clear.classList.add('is-confirming');
    els.clear.textContent = '确认清空?';
    clearTimeout(clearTimer);
    clearTimer = setTimeout(resetClearButton, 3000);
    return;
  }

  resetClearButton();
  editor.setOptions([]);
  toastSuccess('已清空选项，重新加几个吧');
}

/* ---------------------------------------------------------------- 抽取 */

async function handleSpin() {
  if (state.spinning) return;

  const options = cleanOptions();
  if (state.current.options.length !== options.length) {
    toastError('有空白选项，先填写或删掉它');
    return;
  }
  if (options.length < 2) {
    toastError('至少需要 2 个有效选项');
    return;
  }

  // 开始前再验一次唯一性，防止绕过界面直接改状态
  const duplicate = store.findDuplicateOption(state.current.options);
  if (duplicate) {
    toastError(`「${duplicate}」重复了，先改一下`);
    return;
  }

  // 画布与实际参与抽取的列表必须完全一致
  wheelCanvas.setOptions(options);

  setBusy(true);
  setResultSpinning();

  const index = randomInt(options.length);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const { completed } = await wheelCanvas.spinTo(index, {
    spins: reduceMotion ? 2 : 5 + randomInt(2),
    duration: reduceMotion ? 900 : 4200,
  });

  setBusy(false);

  if (!completed) {
    setResultIdle();
    updateControls();
    return;
  }

  state.hasSpun = true;
  setResultDone(options[index]);
  updateControls();
}

function handleReset() {
  if (state.spinning) return;
  wheelCanvas.reset();
  state.hasSpun = false;
  setResultIdle();
  updateControls();
}

/* ---------------------------------------------------------------- 保存 */

function handleSave() {
  if (state.spinning) return; // 动画期间不允许改动保存状态

  const name = store.normalizeName(els.name.value);
  const options = cleanOptions();

  if (!name) {
    els.name.focus();
    toastError('先给转盘起个名字');
    return;
  }
  if (state.current.options.length !== options.length) {
    toastError('有空白选项，先填写或删掉它');
    return;
  }
  if (options.length < 2) {
    toastError('至少要有 2 个有效选项');
    return;
  }

  // 保存也必须拦重复，不能成为绕过校验的入口
  const duplicate = store.findDuplicateOption(state.current.options);
  if (duplicate) {
    setOptionsError(`「${duplicate}」重复了，不能保存`);
    toastError(`有重复选项「${duplicate}」，改一下再保存`);
    return;
  }

  const existing = state.wheels.find((item) => item.id === state.current.id);

  // 新建前先看上限：满了就让用户自己删，绝不静默挤掉最旧的盘
  if (!existing && state.wheels.length >= store.MAX_WHEELS) {
    toastError(`最多只能保存 ${store.MAX_WHEELS} 个转盘，先删一个再存`);
    return;
  }

  const now = Date.now();
  const savedId = existing ? existing.id : store.createWheelId();

  // 先算出新数组，持久化成功之前不动 state.wheels
  const nextWheels = existing
    ? state.wheels.map((item) =>
        item.id === existing.id
          ? { ...item, name, options: [...options], updatedAt: now }
          : item,
      )
    : [{ id: savedId, name, options: [...options], updatedAt: now }, ...state.wheels];

  const saved = store.persistWheels(nextWheels);
  if (!saved.ok) {
    toastError(storageMessage(saved.error));
    return;
  }

  // 写成功之后才提交内存状态
  state.wheels = nextWheels;
  state.current = { id: savedId, name, options: [...options] };
  state.dirty = false;
  if (!store.saveActiveId(savedId).ok) {
    console.warn('[玩点不一样] 记录当前转盘失败，下次会回到第一个');
  }
  clearShareParam();

  renderTabs();
  updateControls();
  toastSuccess(existing ? '已保存修改' : '转盘已保存');
}

/* ---------------------------------------------------------------- 删除 */

function resetDeleteButton() {
  clearTimeout(deleteTimer);
  els.remove.classList.remove('is-confirming');
  if (removeLabel) removeLabel.textContent = '删除';
}

function handleDelete() {
  if (state.spinning) return; // 动画期间不允许删除

  if (!isSaved(state.current.id)) {
    toast('示例转盘不能删除，保存一份就可以改了');
    return;
  }

  if (!els.remove.classList.contains('is-confirming')) {
    els.remove.classList.add('is-confirming');
    if (removeLabel) removeLabel.textContent = '再点一次';
    clearTimeout(deleteTimer);
    deleteTimer = setTimeout(resetDeleteButton, 3500);
    return;
  }

  resetDeleteButton();

  const targetId = state.current.id;
  // 先算好新数组，写成功之前不动内存状态
  const nextWheels = state.wheels.filter((item) => item.id !== targetId);

  const saved = store.persistWheels(nextWheels);
  if (!saved.ok) {
    // 保存失败：内存、页面、存储三者都保持原样
    toastError(storageMessage(saved.error));
    return;
  }

  const activeCleared = store.saveActiveId('');
  if (!activeCleared.ok) {
    console.warn('[玩点不一样] 清理当前转盘标记失败：', activeCleared.error);
  }

  state.wheels = store.loadWheels();

  const next = state.wheels[0] || presetWheel(WHEEL_PRESETS[0]);
  loadWheel(next);

  if (isSaved(next.id) && !store.saveActiveId(next.id).ok) {
    console.warn('[玩点不一样] 记录当前转盘失败，下次会回到第一个');
  }

  toastSuccess('已删除这个转盘');
}

/* ---------------------------------------------------------------- 分享 */

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 继续用下面的兜底方案
  }

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

function showShareFallback(url) {
  els.shareBox.hidden = false;
  els.shareInput.value = url;
  els.shareInput.focus();
  els.shareInput.select();
}

function hideShareFallback() {
  els.shareBox.hidden = true;
  els.shareInput.value = '';
}

async function handleShare() {
  if (state.spinning) return;

  const options = cleanOptions();

  // 空白选项会被 cleanOptions 过滤掉，分享出去就和当前看到的不是同一个盘
  if (state.current.options.length !== options.length) {
    toastError('有空白选项，先填写或删掉它再分享');
    return;
  }
  if (options.length < 2) {
    toastError('至少要有 2 个选项才能分享');
    return;
  }

  // 产品规则：不允许重复选项。分享链接同样要拦，否则接收方打开会解析失败
  const duplicate = store.findDuplicateOption(state.current.options);
  if (duplicate) {
    setOptionsError(`「${duplicate}」重复了，修改后才能分享`);
    toastError(`存在重复选项「${duplicate}」，请修改后再分享`);
    return;
  }

  const name = store.normalizeName(els.name.value) || '我的转盘';
  const result = buildShareUrl({ name, options });

  if (!result.ok) {
    toastError(
      result.error === 'too-long'
        ? '选项太多，链接太长了，减少几个再试'
        : '生成分享链接失败，请稍后再试',
    );
    return;
  }

  const copied = await copyText(result.url);
  if (copied) {
    hideShareFallback();
    toastSuccess('链接已复制，发给朋友就能一起转');
  } else {
    showShareFallback(result.url);
    toast('自动复制没成功，请手动复制下面的链接');
  }
}

function clearShareParam() {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(SHARE_PARAM)) return;
    url.searchParams.delete(SHARE_PARAM);
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // 改不动就保持原样，不影响使用
  }
}

/* ---------------------------------------------------------------- 初始化 */

function bindEvents() {
  els.addForm.addEventListener('submit', handleAdd);
  els.addInput.addEventListener('input', clearAddError);

  els.name.addEventListener('input', () => {
    if (state.spinning) return;
    state.current.name = els.name.value;
    state.dirty = true;
  });

  els.spin.addEventListener('click', handleSpin);
  els.reset.addEventListener('click', handleReset);
  els.clear.addEventListener('click', handleClearOptions);
  els.save.addEventListener('click', handleSave);
  els.remove.addEventListener('click', handleDelete);
  els.share.addEventListener('click', handleShare);
}

function init() {
  const shared = readSharedWheel();

  if (shared.status === 'ok') {
    loadWheel({ id: null, name: shared.name, options: shared.options });
    toast('已载入分享的转盘，可以直接转，也能保存到自己这里');
    return;
  }

  if (shared.status === 'invalid') {
    const reasons = {
      'options-count': '这个分享的转盘选项太少（至少 2 个），先给你一个示例',
      duplicate: '这个分享的转盘有重复选项，先给你一个示例',
    };
    toastError(reasons[shared.reason] || '分享链接无效或已损坏，先给你一个示例转盘');
  }

  const activeId = store.loadActiveId();
  const active = state.wheels.find((item) => item.id === activeId) || state.wheels[0] || null;
  loadWheel(active || presetWheel(WHEEL_PRESETS[0]));
}

bindEvents();
init();
