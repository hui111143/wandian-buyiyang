/**
 * 轻量全局提示（Toast）。
 * 统一处理三种语义：普通 / 成功 / 错误，自动消失，最多同时显示 3 条。
 */

import { icon } from './icons.js';
import { setStaticMarkup } from './dom.js';

const ICONS = {
  default: 'info',
  success: 'check',
  error: 'alert',
};

const MAX_TOASTS = 3;

function getRoot() {
  let root = document.getElementById('toast-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'toast-root';
    root.className = 'toast-root';
    root.setAttribute('aria-live', 'polite');
    document.body.append(root);
  }
  return root;
}

/**
 * @param {string} message
 * @param {{ type?: 'default'|'success'|'error', duration?: number }} [options]
 */
export function toast(message, options = {}) {
  const { type = 'default', duration = 2600 } = options;
  const root = getRoot();

  // 移除多余的旧提示，避免堆叠遮挡
  while (root.children.length >= MAX_TOASTS) {
    root.firstElementChild.remove();
  }

  const node = document.createElement('div');
  node.className = `toast toast--${type}`;
  node.setAttribute('role', type === 'error' ? 'alert' : 'status');
  // 图标来自本仓库的常量表，不是用户内容
  setStaticMarkup(node, icon(ICONS[type] || ICONS.default), 'toast');

  const text = document.createElement('span');
  text.textContent = message; // 用户相关内容一律走 textContent
  node.append(text);
  root.append(node);

  const remove = () => {
    if (!node.isConnected) return;
    node.classList.add('toast--leaving');
    node.addEventListener('animationend', () => node.remove(), { once: true });
    // 兜底：动画被禁用时也能移除
    setTimeout(() => node.remove(), 400);
  };

  setTimeout(remove, duration);
  return remove;
}

export const toastSuccess = (message, options) => toast(message, { ...options, type: 'success' });
export const toastError = (message, options) => toast(message, { ...options, type: 'error' });
