/**
 * 抽签结果区：待机 / 单个结果 / 抽完 / 分组 四块互斥显示
 * ---------------------------------------------------------------------------
 * 只负责渲染与揭示动画，不碰数据、不碰存储。
 * 四块由内部 phase 唯一决定，页面通过 getPhase() 判断当前是哪一块，
 * 避免"某分支顺手切一下"导致状态和显示对不上。
 *
 * 揭示动画的原则：**结果在动画开始前就已确定**，动画里出现的中间名字只是
 * 从候选池里随机取的填充，不会影响最终定格，不存在「停在别处却显示另一个」。
 */

import { renderGroups } from './group-view.js';

const STEP_MS = 45;
const STEP_COUNT = 10; // 约 450ms

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createDrawCard({
  idle,
  idleText,
  result,
  name,
  label,
  empty,
  emptyText,
  groups,
  groupsGrid,
  random,
}) {
  /** 当前显示的是哪一块：idle | result | empty | groups */
  let phase = 'idle';

  function hideAll() {
    idle.hidden = true;
    result.hidden = true;
    empty.hidden = true;
    groups.hidden = true;
  }

  /** 待机态：还没抽，或名单为空 */
  function showIdle(message) {
    hideAll();
    if (typeof message === 'string') idleText.textContent = message;
    idle.hidden = false;
    phase = 'idle';
  }

  /** 抽完了 */
  function showExhausted(message) {
    hideAll();
    emptyText.textContent = message;
    empty.hidden = false;
    phase = 'empty';
  }

  /** 分组结果 */
  function showGroups(list) {
    hideAll();
    renderGroups(groupsGrid, list);
    groups.hidden = false;
    phase = 'groups';
  }

  /** 定格并播放一次弹入 */
  function settle(finalName) {
    name.textContent = finalName;
    result.classList.remove('is-pop');
    void result.offsetWidth;
    result.classList.add('is-pop');
  }

  /**
   * 揭示一个结果。
   * @param {string} finalName 已经确定的结果
   * @param {string[]} pool 用于填充中间帧的候选池
   * @param {{reduceMotion?: boolean}} options
   */
  async function reveal(finalName, pool, options = {}) {
    const reduceMotion = Boolean(options.reduceMotion);
    const canAnimate = !reduceMotion && Array.isArray(pool) && pool.length > 1;

    hideAll();
    result.hidden = false;
    label.textContent = '抽到';
    phase = 'result';

    if (!canAnimate) {
      settle(finalName);
      return;
    }

    for (let step = 0; step < STEP_COUNT; step += 1) {
      name.textContent = pool[random(pool.length)];
      await sleep(STEP_MS);
    }

    settle(finalName);
  }

  /** 当前显示的是哪一块，供页面判断是否需要切换 */
  function getPhase() {
    return phase;
  }

  return { showIdle, showExhausted, showGroups, reveal, getPhase };
}
