import { defineConfig } from 'vite';
import { resolve } from 'node:path';

/**
 * 多页面配置：
 * 首页 / 转盘 / 灵感 / 抽签 各有一个 HTML 入口，
 * 构建后输出到 dist/，可以直接丢到任意静态托管平台。
 */
export default defineConfig({
  // 使用相对路径，方便部署到子目录（如 GitHub Pages 的项目页）
  base: './',
  server: {
    port: 5173,
    open: false,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        home: resolve(process.cwd(), 'index.html'),
        wheel: resolve(process.cwd(), 'wheel.html'),
        inspiration: resolve(process.cwd(), 'inspiration.html'),
        draw: resolve(process.cwd(), 'draw.html'),
      },
    },
  },
});
