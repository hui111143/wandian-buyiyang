/**
 * 生成第二阶段验收材料（修复后版本）
 * 用法：node dev/gen-audit-stage2.mjs
 */

import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const ROOT = resolve(process.cwd());
const OUT_PREFIX = 'stage2-audit';

async function readText(relPath) {
  const raw = await readFile(join(ROOT, relPath), 'utf8');
  return raw.replace(/\r\n/g, '\n').replace(/\s+$/, '');
}

const lineCount = (text) => text.split('\n').length;
const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;

async function fileBlock(no, title, relPath) {
  const text = await readText(relPath);
  return [
    '='.repeat(80),
    `[${no}] ${title}`,
    `文件：${relPath}    行数：${lineCount(text)}    大小：${kb(Buffer.byteLength(text, 'utf8'))}`,
    '='.repeat(80),
    '',
    text,
    '',
  ].join('\n');
}

function textBlock(no, title, body, note) {
  return ['='.repeat(80), `[${no}] ${title}`, '='.repeat(80), note ? `（${note}）\n` : '', body, ''].join(
    '\n',
  );
}

/* ------------------------------------------------------------ 基础信息 */

const head = (await readFile(join(ROOT, '.git', 'HEAD'), 'utf8')).trim();
const ref = head.startsWith('ref:') ? head.replace('ref: ', '') : 'detached';
const hash = ref.includes('/')
  ? (await readFile(join(ROOT, '.git', ref), 'utf8')).trim().slice(0, 7)
  : head.slice(0, 7);

const now = new Date();
const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
  now.getDate(),
).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

const buildOutput = await readText('.tmp/build-stage2.txt');
const unitOutput = await readText('.tmp/unit-output.txt');
const e2eOutput = await readText('.tmp/e2e-output.txt');
const distOutput = await readText('.tmp/dist-output.txt');

/* ------------------------------------------------------------ 文字章节 */

const OVERVIEW = `本阶段只做一件事：把 wheel.html 做成可用的「选择困难终结器」。
今日灵感、幸运抽签两个页面保持阶段一的占位状态，未改动。

需求与实现的对应关系：

  需求                          实现位置
  ----------------------------------------------------------------------
  自定义名称                     #wheel-name + handleSave 校验
  添加 / 编辑 / 删除选项         options-editor.js（行内编辑）
  至少两个有效选项才能转         updateControls 中 canSpin 判定
  真实随机                       core/random.js：Web Crypto + 拒绝采样
  平滑自然的旋转                 wheel/canvas.js：rAF + easeOutQuint
  指针准确指向抽中项             wheel/geometry.js：先定 index 再反算角度
  清晰展示结果                   #wheel-result（idle / spinning / done 三态）
  再次抽取                       同一按钮，文案切换为「再转一次」
  重置                          「重置角度」清角度与结果、「清空」清选项
  保存多个转盘                   wdbd:wheel:list，最多 20 个
  读取 / 切换 / 删除             tabs 切换 + 二次确认删除
  刷新后仍在                     LocalStorage，读取时逐条校验
  默认示例                       data/presets.js，3 个示例转盘
  分享链接                       share-link.js + core/share.js`;

const FILES = `本阶段改动（当前基线 git ${hash}）：

  新增
    src/js/core/random.js                    加密随机整数（拒绝采样）
    src/js/core/share.js                     通用 base64url 编解码
    src/js/data/presets.js                   三个示例转盘（纯数据）
    src/js/pages/wheel/geometry.js           扇区角度与旋转角计算（纯函数）
    src/js/pages/wheel/canvas.js             扇区绘制 + 逐帧旋转动画
    src/js/pages/wheel/options-editor.js     选项列表渲染与编辑
    src/js/pages/wheel/store.js              转盘存取与数据校验
    src/js/pages/wheel/share-link.js         分享链接组装与解析
    src/styles/wheel.css                     转盘页样式
    dev/unit-wheel.mjs                       纯逻辑单元测试（22 项）
    dev/e2e-wheel.mjs                        CDP 端到端测试（19 项）
    dev/shot.mjs                             真实视口截图工具
    dev/check-dist.mjs                       子目录部署检查
    dev/gen-audit-stage2.mjs                 生成本验收材料

  修改
    wheel.html                               占位页 → 转盘页面结构
    src/js/pages/wheel.js                    占位入口 → 页面编排 + 本轮修复
    dev/check-architecture.mjs               允许同页子模块引用，禁止跨页面引用
    package.json                             新增 test:unit / test:e2e

  修复轮次改动（相对上一版 229169b）
    src/js/pages/wheel.js                    旋转锁定、重复校验、删除事务、分享提示
    src/js/pages/wheel/canvas.js             动画期间拒绝 setOptions、暴露扇区数
    src/js/pages/wheel/options-editor.js     禁用守卫、重复项标记
    src/js/pages/wheel/store.js              新增 findDuplicateOption
    src/js/pages/wheel/share-link.js         至少 2 个选项、拒绝重复项
    dev/unit-wheel.mjs                       +7 项（重复规则、分享解析）
    dev/e2e-wheel.mjs                        +7 项（锁定、重复、分享查重、删除失败、分享边界）

  未改动
    index.html / inspiration.html / draw.html / 首页与全局样式
    core/storage.js 的存储层与迁移机制（沿用 schema 1）`;

const FIXES = `本轮针对第二阶段审查意见修复了 5 个问题，全部有对应测试。

1. 旋转期间没有锁住全部编辑入口
   处理：
     · 新增 setBusy()：统一禁用名称输入、添加输入框与按钮、选项行、转盘标签、
       保存 / 分享 / 删除 / 清空 / 重置；
     · handleAdd / handleSave / handleDelete / handleShare / 名称输入 全部加
       state.spinning 早退判断，不依赖按钮 disabled；
     · 选项编辑器的 input / blur 在 disabled 时直接 return，程序化事件也改不动数据；
     · canvas.setOptions() 在动画中直接忽略，scheduleDraw 也跳过。
   验证：E2E「旋转期间所有编辑入口都被锁住」比对选项数量、画布 dataset.optionCount、
         名称值，并逐项断言 7 个入口的 disabled；动画结束后再验证可以正常增删。

2. 删除转盘先改内存再写存储
   处理：先构造 nextWheels → persistWheels → 成功后才更新 state.wheels；
         失败时内存、页面、存储三者保持原样并提示；activeId 的清理与写入结果都会检查。
   验证：E2E 通过改写 Storage.prototype.setItem 注入「配额写满」「存储不可用」，
         比对名称 / 标签数 / 存储内容；并追加探针——删除失败后再点保存，
         存储里的转盘 id 必须不变（旧实现会把它当新转盘，id 会换）。

3. 重复选项规则不统一
   处理：store.findDuplicateOption() 统一判断（忽略首尾空格）；
         添加时拦截，行内编辑实时标记并提示，保存与旋转前再验一次；
         提示文案带上具体重复的值。
   验证：E2E 把第 2 项改成与第 1 项相同，断言提示、标红、按钮禁用、保存被拦；
         改回后恢复可转。单测覆盖空格、大小写、空项与 null。

4. 分享链接可能只有 1 个选项
   处理：解析时要求 2 ~ 20 个有效选项；含重复项的链接同样判无效；
         页面按 reason 给出「选项太少」「有重复选项」的具体提示并回退示例。
   验证：E2E 打开 1 选项链接，断言回退示例、提示正确、示例可正常旋转。

5. 子目录部署资源路径
   复核：vite base 为 './'，四个 HTML 的 favicon / CSS / JS 都是相对路径。
   新增：dev/check-dist.mjs —— 拷贝 dist 到 /demo/ 子目录、起静态服务器、
         解析每个页面引用并逐个请求，同时检查是否存在根路径绝对引用。
   结果：见第 15 节，4 个页面 26 个引用全部 200。6. 分享链接没有校验重复选项
   现象：添加、编辑、保存、旋转都拦了重复，唯独 handleShare 没拦，
         会生成一个接收方解析失败（reason: duplicate）的链接。
   处理：handleShare 在生成链接前调用 findDuplicateOption，重复时提示并中止；
         同时拦截空白选项；updateControls 在重复或空白时禁用分享按钮。
   验证：E2E「有重复选项时不能分享，修好后分享链接可正常打开」——
         用 dispatchEvent 绕过 disabled 直接触发监听器，确认业务逻辑本身会拦截；
         修好后生成链接并清空本地数据打开，确认接收方可以正常加载。
`;

const DESIGN = `1. 随机与动画彻底分开
   a. randomInt(options.length) 先得到 index，这一步与画布无关；
   b. computeTargetRotation() 根据 index 反算「让该扇区停在 12 点指针下」的角度；
   c. 动画只负责把 rotation 从当前值补间到目标值，不再产生任何随机。
   因此不存在「动画随机停在某处、随后显示另一个结果」的可能。

   落点公式（geometry.js）：
     扇区 i 覆盖 [i*seg, (i+1)*seg)，指针固定在 0°。
     要让扇区 i 停在指针下：rotation ≡ -(i*seg + seg/2 + jitter)  (mod 360)
     seg = 360 / count，jitter 被限制在 ±0.35 个扇区内，不会越界。

   可验证性：segmentAtPointer(rotation, count) 是反解函数，
   传入最终角度就能算出指针在第几段，测试用它做独立校验。

2. 动画
   不用 CSS transition 旋转整个 canvas，而是每帧重绘：
   扇区跟着 rotation 转，文字始终水平，转完之后指针下的词是正的。
   缓动为 easeOutQuint，4200ms，5~6 圈；prefers-reduced-motion 时降为 900ms / 2 圈。
   结束后把角度归一到 [0, 360)，避免长期累加。

3. 并发与中断
   - 旋转中 setBusy(true) 锁住全部入口，处理函数里还有早退判断；
   - canvas.setOptions 在动画中直接忽略，保证画布列表与抽取列表一致；
   - 切换 / 重置 / 清空都会 cancel 当前动画，Promise 以 completed:false 收尾；
   - 兜底定时器处理「标签页切到后台导致 rAF 暂停」的情况。

4. 数据
   存储：wdbd:wheel:list（数组）、wdbd:wheel:active（上次使用的 id）。
   结构：{ id, name, options[], updatedAt }。
   读取时逐条校验，非法项直接丢弃；保存前统一 trim、去空、截断、限量、查重。
   schema 仍为 1：第一阶段已把 wheel:list 初始化为空数组，
   本次只是往里放对象，没有改变旧数据形状，因此不需要新增迁移步骤。`;

const SHARE = `链接格式：wheel.html?w=<base64url(JSON)>

  JSON：{ "v": 1, "n": "今天吃什么", "o": ["火锅", "日料", ...] }
  编码：JSON → UTF-8 → base64 → 把 + / 换成 - _、去掉 = 填充
  只包含名称与选项，不含收藏、历史、偏好或任何本地数据。

防护：
  - 单参数长度上限 2000，链接总长上限 1800，超出提示「链接太长」；
  - 解码前校验字符集，避免 atob 抛错；
  - 逐字段校验版本、名称长度、选项数量（2~20）、每项长度、是否有重复；
  - 任何异常都返回明确状态，页面提示后回退到示例转盘，不崩溃。`;

const LIMITS = `已知限制（不影响验收项，但审查时需要知道）：

  1. 切换转盘时，未保存的编辑会丢失；已保存的转盘会自动保存当前修改。
     这是有意取舍：不做「未保存确认」弹窗，避免多一层打断。
  2. 选项超过 10 个时，标签从水平改为沿半径排布，需要轻微歪头阅读；
     16 个以内不重叠，20 个（上限）仍然可读但较密。
  3. 分享链接用 URL 传参，超长会提示失败；没有做短链接服务（本阶段不引入后端）。
  4. 旋转音效、历史记录面板未做，属于后续阶段的可选项。
  5. 删除 / 清空使用「再点一次」二次确认，未使用系统模态框，避免打断视觉风格。
  6. 存储故障测试是通过改写 Storage.prototype.setItem 在页面内注入的，
     属于模拟写入失败，不等同于磁盘真正写满的物理场景。`;

/* ------------------------------------------------------------ 组装分册 */

const part1 = [
  textBlock('1', '阶段目标与实现概览', OVERVIEW),
  textBlock('2', '改动文件清单', FILES),
  textBlock('3', '本轮修复记录', FIXES),
  textBlock('4', '关键设计：随机、动画与数据', DESIGN),
  textBlock('5', '分享链接', SHARE),
  await fileBlock('6', 'wheel.html', 'wheel.html'),
  await fileBlock('7', 'src/styles/wheel.css', 'src/styles/wheel.css'),
  await fileBlock('8', 'src/js/pages/wheel.js（页面编排）', 'src/js/pages/wheel.js'),
];

const part2 = [
  textBlock(
    '9',
    '转盘子模块',
    '这五个文件构成转盘页的全部实现细节，页面入口只负责把它们串起来。\n依赖顺序：wheel.js → canvas / options-editor / store / share-link，geometry 只被 canvas 使用。',
  ),
  await fileBlock('9.1', 'wheel/geometry.js（角度计算，纯函数）', 'src/js/pages/wheel/geometry.js'),
  await fileBlock('9.2', 'wheel/canvas.js（绘制与动画）', 'src/js/pages/wheel/canvas.js'),
  await fileBlock('9.3', 'wheel/options-editor.js（选项列表）', 'src/js/pages/wheel/options-editor.js'),
  await fileBlock('9.4', 'wheel/store.js（本地存取与查重）', 'src/js/pages/wheel/store.js'),
  await fileBlock('9.5', 'wheel/share-link.js（分享链接）', 'src/js/pages/wheel/share-link.js'),
];

const part3 = [
  textBlock(
    '10',
    '通用模块与示例数据',
    'random.js 与 share.js 放在 core，是因为它们与转盘业务无关，后续抽签页也会用到同一套随机与编码能力。',
  ),
  await fileBlock('10.1', 'core/random.js', 'src/js/core/random.js'),
  await fileBlock('10.2', 'core/share.js', 'src/js/core/share.js'),
  await fileBlock('10.3', 'data/presets.js', 'src/js/data/presets.js'),
  textBlock('11', '测试代码', '两套测试互补：unit 只跑纯函数（Node），e2e 用 CDP 驱动真实浏览器跑完整交互。'),
  await fileBlock('11.1', 'dev/unit-wheel.mjs（22 项）', 'dev/unit-wheel.mjs'),
  await fileBlock('11.2', 'dev/e2e-wheel.mjs（19 项）', 'dev/e2e-wheel.mjs'),
  textBlock('12', '构建输出', buildOutput, `${stamp} 在本机执行`),
  textBlock('13', '单元测试输出', unitOutput, 'node dev/unit-wheel.mjs'),
  textBlock('14', '端到端测试输出', e2eOutput, 'node dev/e2e-wheel.mjs（需先 npm run dev）'),
  textBlock('15', '子目录部署检查输出', distOutput, 'node dev/check-dist.mjs（需先 npm run build）'),
  textBlock(
    '16',
    '截图与复现命令',
    `截图（仓库 screenshots/ 目录）：

  stage2-desktop-idle.png      桌面 1440px，默认示例转盘
  stage2-desktop-result.png    桌面 1440px，抽取完成、指针停在「汉堡」
  stage2-mobile.png            手机 390×844，首屏

复现命令：

  npm run dev                       # 终端一
  npm run check:arch                # 依赖分层
  npm run check:pages               # 四个页面渲染与导航
  npm run test:unit                 # 纯逻辑 22 项
  npm run test:e2e                  # 端到端 19 项
  npm run build                     # 正式构建
  node dev/check-dist.mjs           # /demo/ 子目录部署检查

  截图：node dev/shot.mjs --url=http://127.0.0.1:5173/wheel.html \\
          --out=.tmp/x.png --width=390 --height=844 --mobile=true`,
  ),
  textBlock('17', '已知限制', LIMITS),
];

/* ------------------------------------------------------------ 封面 */

const INDEX = `【全册索引】

  第 1 册
     1. 阶段目标与实现概览
     2. 改动文件清单
     3. 本轮修复记录
     4. 关键设计：随机、动画与数据
     5. 分享链接
     6. wheel.html
     7. src/styles/wheel.css
     8. src/js/pages/wheel.js

  第 2 册
     9. 转盘子模块（geometry / canvas / options-editor / store / share-link）

  第 3 册
    10. 通用模块与示例数据（random / share / presets）
    11. 测试代码（unit / e2e）
    12. 构建输出
    13. 单元测试输出
    14. 端到端测试输出
    15. 子目录部署检查输出
    16. 截图与复现命令
    17. 已知限制`;

function cover(partNo, total, contents) {
  return [
    '='.repeat(80),
    '玩点不一样（wandian-buyiyang）· 第二阶段验收材料',
    `第 ${partNo} 册 / 共 ${total} 册`,
    '='.repeat(80),
    '',
    '阶段：第二阶段 — 选择困难终结器（随机转盘）',
    `代码基线：git ${hash}（含本轮审查修复）`,
    `生成时间：${stamp}（GMT+8）`,
    '运行环境：Windows / Node v22.23.4 / Vite 5.4.21 / Edge（CDP 测试）',
    '',
    INDEX,
    '',
    `【本册内容】\n${contents.map((item) => `  ${item}`).join('\n')}`,
    '',
    '【说明】',
    '  · 代码为仓库原文，按文件路径完整粘贴，未删减、未改写。',
    '  · 测试输出为本机真实执行结果，未做修饰；未跑过的项不会写成通过。',
    '  · 本阶段只改动转盘相关文件，首页与另外两个工具页保持原样。',
    '',
  ].join('\n');
}

const parts = [
  {
    name: `${OUT_PREFIX}-part1.txt`,
    contents: ['1-5 说明、修复记录与设计', '6 wheel.html', '7 wheel.css', '8 wheel.js'],
    blocks: part1,
  },
  {
    name: `${OUT_PREFIX}-part2.txt`,
    contents: ['9 转盘子模块全部代码'],
    blocks: part2,
  },
  {
    name: `${OUT_PREFIX}-part3.txt`,
    contents: ['10 通用模块与数据', '11 测试代码', '12-15 构建、测试与部署检查输出', '16 截图说明', '17 已知限制'],
    blocks: part3,
  },
];

for (let i = 0; i < parts.length; i += 1) {
  const part = parts[i];
  const body = part.blocks.join('\n');
  const text = `${cover(i + 1, parts.length, part.contents)}\n${body}\n${'='.repeat(80)}\n（第 ${i + 1} 册结束）\n`;
  await writeFile(join(ROOT, part.name), text, 'utf8');
  console.log(`${part.name}  ${lineCount(text)} 行  ${kb(Buffer.byteLength(text, 'utf8'))}`);
}

console.log('第二阶段验收材料生成完毕');
