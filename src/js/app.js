/**
 * 应用启动入口（组合根）
 * ---------------------------------------------------------------------------
 * 放在 src/js 根目录而不是 core/ 里，是为了让职责边界一眼可见：
 *   - core/* 是「能力」，不认识页面和站点骨架
 *   - app.js 是「组装」，负责把骨架、图标、存储版本检查拼起来
 *
 * 职责：
 *   1. 铺站点骨架（页头 / 手机标签栏 / 页脚），由 layout.js 完成
 *   2. 把 HTML 里的 data-icon 占位替换成 SVG
 *   3. 检查本地数据结构版本并按需升级
 * 不负责：任何具体工具的业务逻辑，那些写在 pages/*.js 里。
 *
 * 依赖方向（只允许向下，禁止反向）：
 *   pages/*  →  app  →  layout  →  config
 *                   ↘  core/*（storage、icons、toast、dom）
 */

import './layout.js';
import { hydrateIcons } from './core/icons.js';
import { isStorageAvailable, migrate } from './core/storage.js';

/**
 * @returns {{ storageAvailable: boolean, schema: number }}
 */
export function boot() {
  hydrateIcons();

  const migration = migrate();
  if (!migration.ok) {
    // 迁移失败不阻断页面，只是本次不写新结构，避免把老数据写坏
    console.warn('[玩点不一样] 本地数据升级未完成：', migration.error, migration);
  }

  return {
    storageAvailable: isStorageAvailable(),
    schema: migration.to,
  };
}
