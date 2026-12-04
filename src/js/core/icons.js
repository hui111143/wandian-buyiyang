/**
 * 原创线性图标集（全部手写 SVG，无版权风险）
 * 用法：icon('wheel') 返回一段可信的静态 SVG 字符串。
 * 注意：只允许传入本文件里定义的图标名，不要传入用户输入。
 */

import { setStaticMarkup } from './dom.js';

const PATHS = {
  dice: `<rect x="3.6" y="3.6" width="16.8" height="16.8" rx="5" />
    <circle cx="8.6" cy="8.6" r="1.15" fill="currentColor" stroke="none" />
    <circle cx="15.4" cy="15.4" r="1.15" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.15" fill="currentColor" stroke="none" />`,

  home: `<path d="M4 10.6 12 4l8 6.6V19a1.6 1.6 0 0 1-1.6 1.6h-3.7v-6.1H9.3v6.1H5.6A1.6 1.6 0 0 1 4 19z" />`,

  wheel: `<circle cx="12" cy="12" r="8.6" />
    <path d="M12 12V3.4M12 12l7.45 4.3M12 12l-7.45 4.3" />
    <circle cx="12" cy="12" r="1.5" />`,

  bulb: `<path d="M9.2 18.2h5.6" />
    <path d="M10.2 21h3.6" />
    <path d="M12 3a6.1 6.1 0 0 0-3.7 11c.62.47 1.03 1.14 1.03 1.86V16h5.34v-.14c0-.72.41-1.39 1.03-1.86A6.1 6.1 0 0 0 12 3z" />
    <path d="M12 6.4v3" />`,

  ticket: `<rect x="3.4" y="6.4" width="17.2" height="11.2" rx="2.6" />
    <path d="M14.8 6.4v11.2" stroke-dasharray="2 2.4" />
    <path d="M6.8 10.4h4M6.8 13.6h3" />`,

  sparkles: `<path d="M11.6 3.4 13.1 8l4.6 1.5-4.6 1.5-1.5 4.6-1.5-4.6L5.5 9.5 10.1 8z" />
    <path d="m18.2 14.8.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" />`,

  heart: `<path d="M12 20.2S4.8 15.7 4.8 10.9A4.35 4.35 0 0 1 12 7.6a4.35 4.35 0 0 1 7.2 3.3c0 4.8-7.2 9.3-7.2 9.3z" />`,

  plus: `<path d="M12 5.2v13.6M5.2 12h13.6" />`,

  trash: `<path d="M4.2 7h15.6" />
    <path d="M9.2 7V5.6A1.6 1.6 0 0 1 10.8 4h2.4a1.6 1.6 0 0 1 1.6 1.6V7" />
    <path d="m6.6 7 .8 11.1A1.9 1.9 0 0 0 9.3 20h5.4a1.9 1.9 0 0 0 1.9-1.9L17.4 7" />
    <path d="M10.6 10.8v4.8M13.4 10.8v4.8" />`,

  pencil: `<path d="M4 20h4.1L19.6 8.5a2.15 2.15 0 0 0-3-3L5 17z" />
    <path d="m14.4 6.4 3.1 3.1" />`,

  share: `<circle cx="18" cy="5.6" r="2.6" />
    <circle cx="6" cy="12" r="2.6" />
    <circle cx="18" cy="18.4" r="2.6" />
    <path d="m8.3 10.7 7.4-3.8M8.3 13.3l7.4 3.8" />`,

  refresh: `<path d="M20 11.2A8 8 0 1 0 18.2 17" />
    <path d="M20 5.2v6h-6" />`,

  check: `<path d="m5 12.6 4.6 4.6L19 6.6" />`,

  close: `<path d="M6.2 6.2 17.8 17.8M17.8 6.2 6.2 17.8" />`,

  arrowRight: `<path d="M4.6 12h14M12.6 5.8 19 12l-6.4 6.2" />`,

  users: `<circle cx="9.2" cy="8.6" r="3.3" />
    <path d="M3.4 19.6c.62-3.05 2.86-4.9 5.8-4.9s5.18 1.85 5.8 4.9" />
    <path d="M16.2 5.8a3.1 3.1 0 0 1 0 5.8" />
    <path d="M17.6 14.9c1.98.52 3.28 2.12 3.74 4.7" />`,

  grid: `<rect x="4" y="4" width="7" height="7" rx="2.2" />
    <rect x="13" y="4" width="7" height="7" rx="2.2" />
    <rect x="4" y="13" width="7" height="7" rx="2.2" />
    <rect x="13" y="13" width="7" height="7" rx="2.2" />`,

  shuffle: `<path d="M3.6 6.8h3.2c1.4 0 2.5.6 3.4 1.8l3.6 4.8c.9 1.2 2 1.8 3.4 1.8h2.8" />
    <path d="M3.6 17.2h3.2c1.4 0 2.5-.6 3.4-1.8l3.6-4.8c.9-1.2 2-1.8 3.4-1.8h2.8" />
    <path d="m18 4.4 3.2 2.4-3.2 2.4M18 14.8l3.2 2.4-3.2 2.4" />`,

  info: `<circle cx="12" cy="12" r="8.6" />
    <path d="M12 11v5.6" />
    <circle cx="12" cy="7.9" r=".95" fill="currentColor" stroke="none" />`,

  alert: `<path d="M12 4.2 21 19.4H3z" />
    <path d="M12 9.8v4.3" />
    <circle cx="12" cy="16.9" r=".95" fill="currentColor" stroke="none" />`,

  bookmark: `<path d="M6.6 4.6h10.8a1 1 0 0 1 1 1V20l-6.4-4-6.4 4V5.6a1 1 0 0 1 1-1z" />`,

  copy: `<rect x="9" y="9" width="11" height="11" rx="2.4" />
    <path d="M15 6.4A2.4 2.4 0 0 0 12.6 4H6.4A2.4 2.4 0 0 0 4 6.4v6.2A2.4 2.4 0 0 0 6.4 15" />`,

  play: `<path d="M8.4 5.6 18.6 12 8.4 18.4z" fill="currentColor" stroke="none" />`,
};

/**
 * @param {keyof typeof PATHS} name
 * @param {string} [className]
 */
export function icon(name, className = '') {
  const path = PATHS[name];
  if (!path) return '';
  const cls = className ? `icon ${className}` : 'icon';
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${path}</svg>`;
}

export const ICON_NAMES = Object.keys(PATHS);

/**
 * 把 HTML 里 <span data-icon="check"></span> 这样的占位符替换成真正的 SVG。
 * 只认图标表里存在的名字，其余一律忽略，避免把外部字符串塞进 DOM。
 */
export function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((node) => {
    const markup = icon(node.dataset.icon, node.dataset.iconClass || '');
    if (!markup) {
      node.remove();
      return;
    }
    const template = document.createElement('template');
    setStaticMarkup(template, markup, `icon:${node.dataset.icon}`);
    node.replaceWith(template.content);
  });
}
