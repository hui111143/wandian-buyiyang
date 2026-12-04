/**
 * 全站共享骨架：页头、桌面导航、手机底部标签栏、页脚。
 * 四个页面都引入本文件，导航改动只需要改一处。
 */

import { SITE, NAV_ITEMS } from './config.js';
import { icon } from './core/icons.js';

const currentPage = document.body.dataset.page || 'home';

function navLinks(className, withIcon) {
  return NAV_ITEMS.map((item) => {
    const isCurrent = item.key === currentPage;
    const label = withIcon ? item.shortLabel : item.label;
    return `<a class="${className}" href="${item.href}"${
      isCurrent ? ' aria-current="page"' : ''
    }>${withIcon ? icon(item.icon) : ''}<span>${label}</span></a>`;
  }).join('');
}

function renderHeader() {
  const mount = document.getElementById('site-header');
  if (!mount) return;
  mount.innerHTML = `
    <div class="header-inner">
      <a class="brand" href="index.html" aria-label="${SITE.name} 首页">
        <span class="brand__mark">${icon('dice')}</span>
        <span class="brand__name">${SITE.name}<span class="brand__tag">${SITE.enName}</span></span>
      </a>
      <nav class="site-nav" aria-label="主导航">${navLinks('site-nav__link', false)}</nav>
      <div class="header-cta">
        <a class="btn btn--soft btn--sm" href="wheel.html">转个盘</a>
      </div>
    </div>
  `;
}

function renderTabbar() {
  const mount = document.getElementById('tabbar');
  if (!mount) return;
  mount.innerHTML = navLinks('tabbar__item', true);
}

function renderFooter() {
  const mount = document.getElementById('site-footer');
  if (!mount) return;
  mount.innerHTML = `
    <div class="footer-inner">
      <div class="footer-brand">
        <div class="footer-brand__title">${icon('sparkles')}${SITE.name}</div>
        <p>${SITE.tagline} 三个小工具全部免登录、免注册，所有数据只保存在你自己的浏览器里，关掉页面也不会丢。</p>
      </div>
      <div class="footer-meta">
        <div>版本 <strong>v${SITE.version}</strong> · ${SITE.buildYear}</div>
        <div>HTML / CSS / JavaScript 手作 · 无追踪脚本</div>
      </div>
    </div>
  `;
}

function initScrollState() {
  const header = document.getElementById('site-header');
  if (!header) return;
  const sync = () => header.classList.toggle('is-scrolled', window.scrollY > 6);
  sync();
  window.addEventListener('scroll', sync, { passive: true });
}

renderHeader();
renderTabbar();
renderFooter();
initScrollState();
