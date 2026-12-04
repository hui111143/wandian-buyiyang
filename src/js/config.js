/** 站点级常量：改名字、改版本号、加导航项都在这里 */

export const SITE = {
  name: '玩点不一样',
  enName: 'Play It Different',
  tagline: '生活有点无聊？来点随机的惊喜。',
  version: '0.1.0',
  buildYear: 2026,
};

export const NAV_ITEMS = [
  { key: 'home', href: 'index.html', label: '首页', shortLabel: '首页', icon: 'home' },
  { key: 'wheel', href: 'wheel.html', label: '随机转盘', shortLabel: '转盘', icon: 'wheel' },
  {
    key: 'inspiration',
    href: 'inspiration.html',
    label: '今日灵感',
    shortLabel: '灵感',
    icon: 'bulb',
  },
  { key: 'draw', href: 'draw.html', label: '幸运抽签', shortLabel: '抽签', icon: 'ticket' },
];
