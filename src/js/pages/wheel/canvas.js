/**
 * 转盘绘制与旋转动画
 * ---------------------------------------------------------------------------
 * 只负责「把选项画成扇区」和「按指定角度转过去」，不做随机、不做业务流程。
 * 旋转角由 geometry.js 计算，动画用 requestAnimationFrame 逐帧重绘：
 * 扇区跟着角度转，文字则始终水平摆放，转完之后停在指针下的那个词是正的。
 */

import { computeTargetRotation } from './geometry.js';

/** 扇区配色：与整站一致的柔和色，深色文字在其上都有足够对比度 */
const PALETTE = ['#ffd9e4', '#ffe9b8', '#cfe6ff', '#d9ccff', '#c8efdd', '#ffd9be'];
const INK = '#3d3350';
const FONT_STACK =
  '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif';

const PREVIEW_MAX_HORIZONTAL = 10;

/**
 * @param {{ canvas: HTMLCanvasElement, wrap: HTMLElement }} config
 */
export function createWheelCanvas({ canvas, wrap }) {
  const ctx = canvas.getContext('2d');

  let size = 0;
  let rotation = 0;
  let options = [];
  let spinning = false;
  let activeSpin = null;
  let spinToken = 0;
  let rafId = null;
  let timer = null;

  function truncate(text, max) {
    const chars = Array.from(text);
    return chars.length > max ? `${chars.slice(0, max).join('')}…` : text;
  }

  function drawEmpty(cx, cy, radius) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#fbf3e7';
    ctx.fill();
    ctx.setLineDash([10, 10]);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(127, 99, 212, 0.28)';
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawSectors(cx, cy, radius, segRad, rotRad) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotRad);

    for (let i = 0; i < options.length; i += 1) {
      const start = -Math.PI / 2 + i * segRad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, radius, start, start + segRad);
      ctx.closePath();
      ctx.fillStyle = PALETTE[i % PALETTE.length];
      ctx.fill();
      ctx.lineWidth = Math.max(2, size * 0.005);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawLabels(cx, cy, radius, segRad, rotRad) {
    const count = options.length;
    ctx.fillStyle = INK;
    ctx.textBaseline = 'middle';

    // 扇区不多：文字水平摆放，跟着扇区位置绕圈，但始终保持正方向
    if (count <= PREVIEW_MAX_HORIZONTAL) {
      const fontSize = Math.max(12, size * (count <= 6 ? 0.042 : 0.036));
      const distance = radius * 0.62;
      ctx.font = `600 ${fontSize}px ${FONT_STACK}`;
      ctx.textAlign = 'center';

      for (let i = 0; i < count; i += 1) {
        const mid = rotRad - Math.PI / 2 + (i + 0.5) * segRad;
        const label = truncate(options[i], count <= 6 ? 6 : 5);
        ctx.fillText(
          label,
          cx + Math.cos(mid) * distance,
          cy + Math.sin(mid) * distance,
        );
      }
      return;
    }

    // 扇区很多：沿半径排布，避免互相压字
    const fontSize = Math.max(11, size * (count <= 16 ? 0.03 : 0.026));
    ctx.font = `600 ${fontSize}px ${FONT_STACK}`;

    for (let i = 0; i < count; i += 1) {
      const mid = rotRad - Math.PI / 2 + (i + 0.5) * segRad;
      const label = truncate(options[i], 5);
      const pad = size * 0.065;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(mid);

      if (Math.cos(mid) < 0) {
        ctx.rotate(Math.PI);
        ctx.textAlign = 'left';
        ctx.fillText(label, -(radius - pad), 0);
      } else {
        ctx.textAlign = 'right';
        ctx.fillText(label, radius - pad, 0);
      }

      ctx.restore();
    }
  }

  function draw() {
    if (!ctx || !size) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    // 把当前角度与扇区数写到 dataset，便于调试与自动化校验
    canvas.dataset.rotation = rotation.toFixed(2);
    canvas.dataset.optionCount = String(options.length);

    const cx = size / 2;
    const cy = size / 2;
    const radius = size / 2 - 3;

    if (options.length === 0) {
      drawEmpty(cx, cy, radius);
      return;
    }

    const segRad = (Math.PI * 2) / options.length;
    const rotRad = (rotation * Math.PI) / 180;

    drawSectors(cx, cy, radius, segRad, rotRad);
    drawLabels(cx, cy, radius, segRad, rotRad);
  }

  function resize() {
    const rect = wrap.getBoundingClientRect();
    const next = Math.round(Math.min(rect.width, rect.height));
    if (!Number.isFinite(next) || next < 80) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixels = Math.round(next * dpr);
    if (next === size && canvas.width === pixels && canvas.height === pixels) return;

    size = next;
    canvas.width = pixels;
    canvas.height = pixels;
    draw();
  }

  function setOptions(next) {
    // 动画进行中禁止替换选项，否则扇区数量会和正在转的动画对不上
    if (spinning) return;
    options = Array.isArray(next) ? [...next] : [];
    draw();
  }

  /**
   * 转到指定扇区。
   * @param {number} index
   * @param {{ spins?: number, duration?: number, jitterRatio?: number }} [config]
   * @returns {Promise<{ completed: boolean, reason?: string }>}
   */
  function spinTo(index, config = {}) {
    if (spinning) return Promise.resolve({ completed: false, reason: 'busy' });
    if (options.length === 0) return Promise.resolve({ completed: false, reason: 'empty' });

    const { spins = 5, duration = 4200, jitterRatio = 0.3 } = config;
    const from = rotation;
    const target = computeTargetRotation({
      index,
      count: options.length,
      currentRotation: from,
      spins,
      jitterRatio,
    });

    spinning = true;
    const token = (spinToken += 1);
    const startTime = performance.now();

    return new Promise((resolve) => {
      let settled = false;

      const finish = (completed) => {
        if (settled) return;
        settled = true;
        if (rafId) cancelAnimationFrame(rafId);
        if (timer) clearTimeout(timer);
        if (activeSpin && activeSpin.token === token) activeSpin = null;

        spinning = false;
        if (completed) rotation = ((target % 360) + 360) % 360;
        draw();
        resolve({ completed });
      };

      activeSpin = { token, finish };

      const step = (now) => {
        const progress = Math.min(1, (now - startTime) / duration);
        // easeOutQuint：起步快、收尾慢，停下来时有「慢慢停住」的手感
        const eased = 1 - (1 - progress) ** 5;
        rotation = from + (target - from) * eased;
        draw();

        if (progress < 1) rafId = requestAnimationFrame(step);
        else finish(true);
      };

      rafId = requestAnimationFrame(step);
      // 兜底：标签页切到后台时 rAF 会暂停，靠定时器把状态收尾
      timer = setTimeout(() => finish(true), duration + 400);
    });
  }

  function cancel() {
    spinToken += 1;
    if (activeSpin) activeSpin.finish(false);
  }

  function reset() {
    cancel();
    rotation = 0;
    draw();
  }

  const observer = new ResizeObserver(() => resize());
  observer.observe(wrap);
  resize();

  return {
    setOptions,
    spinTo,
    reset,
    cancel,
    resize,
    getRotation: () => rotation,
    isSpinning: () => spinning,
    destroy() {
      observer.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
    },
  };
}
