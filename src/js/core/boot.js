/**
 * 页面启动入口：先铺站点骨架（页头/页脚/标签栏），再补齐静态图标。
 * 每个页面的入口文件只需要 import { boot } 然后调用一次。
 */

import '../layout.js';
import { hydrateIcons } from './icons.js';

export function boot() {
  hydrateIcons();
}
