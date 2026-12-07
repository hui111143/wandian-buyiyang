# 玩点不一样



一个纯静态的随机趣味小站：摇转盘、抽灵感、抽名字。没有后端、没有账号，打开就能用。


## 在线体验

<https://hui111143.github.io/wandian-buyiyang/>

纯静态站点，电脑和手机都能直接打开，不需要注册或安装。

## 三个工具



### 随机转盘 · `wheel.html`



- 提供三个内置示例：今天吃什么、周末做什么、今天动一动，也可以自由增删选项

- 支持保存多组转盘，最多 20 组

- 使用 Web Crypto 随机抽取结果，再反算旋转角度，动画只负责展示抽取过程

- 旋转期间锁定编辑，避免中途修改选项导致结果不一致

- 生成分享链接前会校验选项是否重复

- 系统开启「减少动态效果」时，直接展示结果，不播放动画



### 今日灵感 · `inspiration.html`



- 内置 110 条可以立即动手的小事，分为 5 类：出门走走、动手做做、放松充电、找人聊聊、收拾整理

- 支持按分类筛选、单条收藏和「只看收藏」

- 收藏数据保存在本地，刷新页面不会丢失



### 幸运抽签 · `draw.html`



- 粘贴名单即可抽签，自动去重，最多 100 人，单个名字不超过 30 字

- 不重复模式：每个人只会被抽中一次，刷新页面后抽取进度仍会保留

- 随机分组：支持 1–10 组，组数不能超过人数，各组人数尽量均衡



## 技术栈



- 原生 HTML / CSS / JavaScript（ES Modules），没有使用前端框架

- Vite 5 负责开发服务器与打包，配置 `base: './'`，支持部署到子目录

- 运行时无第三方依赖，开发依赖仅包含 Vite

- 数据保存在浏览器 LocalStorage，使用 `wdbd:` 命名空间，并带有 schema 版本与迁移机制



## 目录结构



```text

index.html

wheel.html

inspiration.html

draw.html

src/

&#x20; js/

&#x20;   app.js

&#x20;   layout.js

&#x20;   config.js

&#x20;   core/       随机、存储、DOM 等基础能力

&#x20;   data/       转盘示例、110 条灵感数据

&#x20;   pages/      四个页面各自的入口与子模块

&#x20; styles/       按页面拆分的 CSS

dev/            构建检查、单元测试、E2E 脚本

public/         静态资源（favicon）

```



## 本地运行



需要 Node.js 18 或更高版本。



```bash

npm install

npm run dev

```



默认开发地址：`http://127.0.0.1:5173`



## 测试与构建



```bash

npm run check:arch     # 分层依赖检查

npm run check:pages    # 四个页面加载、控制台错误、横向溢出检查

npm run test:unit      # 纯逻辑单元测试

npm run test:e2e       # 端到端测试

npm run build          # 构建产物输出到 dist/

```



`check:pages` 和 `test:e2e` 需要本地服务已启动，默认连接 `http://127.0.0.1:5173`，也可以通过环境变量 `BASE_URL` 指定其他地址。



E2E 测试通过 DevTools 协议驱动本机 Edge / Chrome。



## 数据说明



- 转盘配置、灵感收藏和抽签进度只保存在当前浏览器的 LocalStorage，不会上传到服务器

- 更换浏览器或设备、清理浏览器数据后，数据不会自动同步，也无法找回

- 项目没有账号系统、云同步功能或后端接口



## 浏览器支持



- 面向现代 Chrome、Edge、Firefox、Safari 及移动端浏览器

- 尊重系统「减少动态效果」设置

- 随机功能依赖 Web Crypto（`crypto.getRandomValues`），需要在 HTTPS 或 localhost 环境下运行



## 暂未实现



- 后端与账号登录

- 云同步

- PWA / 离线安装

- 多语言



## 许可证



暂未指定，保留所有权利。

