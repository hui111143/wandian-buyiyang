import { defineConfig } from 'vite';
import { resolve } from 'node:path';

/**
 * 构建配置
 * ---------------------------------------------------------------------------
 * 1. 四个 HTML 都是独立入口，各自带自己的 JS/CSS，互不打包到一起。
 * 2. base 用相对路径 './'：dist 放在域名根目录或任意子目录都能跑，
 *    不需要知道最终部署在哪个路径下。
 * 3. 没有后端、没有代理、没有环境变量，构建产物是纯静态文件。
 */

const root = process.cwd();

export default defineConfig({
  base: './',

  server: {
    port: 5173,
    host: '127.0.0.1',
    open: false,
  },

  preview: {
    port: 4173,
    host: '127.0.0.1',
  },

  build: {
    outDir: 'dist',
    // 每次构建前清空 dist，避免旧文件混进产物
    emptyOutDir: true,
    // 静态资源目录，产出形如 ./assets/index-xxxx.js
    assetsDir: 'assets',
    // 单文件超过 4KB 才抽成独立文件，小图标直接内联
    assetsInlineLimit: 4096,
    // 明确告诉 Rollup：这是四个页面，不是单页应用
    rollupOptions: {
      input: {
        home: resolve(root, 'index.html'),
        wheel: resolve(root, 'wheel.html'),
        inspiration: resolve(root, 'inspiration.html'),
        draw: resolve(root, 'draw.html'),
      },
    },
  },
});
