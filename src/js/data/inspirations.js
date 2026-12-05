/**
 * 今日灵感的分类与内容
 * ---------------------------------------------------------------------------
 * 纯数据，不依赖任何模块（架构检查要求 data/ 不能依赖 DOM / 存储 / 页面）。
 *
 * 内容标准（新增条目时逐条自查）：
 *   1. 能立刻做——不买东西、不预约、不需要别人配合
 *   2. 有画面——读完脑子里有具体场景
 *   3. 不重复——同分类语义不撞车，全局文案不完全相同
 *   4. 不灌鸡汤——不写「好好爱自己」这类空话
 *   5. 两行以内——超过 40 字就砍
 *
 * id 一旦发布就不再修改，收藏只存 id。
 */

export const CATEGORIES = [
  { key: 'walk', label: '出门走走' },
  { key: 'make', label: '动手做做' },
  { key: 'rest', label: '放松充电' },
  { key: 'talk', label: '找人聊聊' },
  { key: 'tidy', label: '收拾整理' },
];

/** 分类 key 集合，供校验用（含「全部」） */
export const CATEGORY_KEYS = new Set(['all', ...CATEGORIES.map((item) => item.key)]);

export const INSPIRATIONS = [
  // ---------------------------------------------------------- 出门走走 22
  { id: 'walk-01', cat: 'walk', text: '绕小区走一圈，数数路上有几只猫' },
  { id: 'walk-02', cat: 'walk', text: '找一条从没走过的小巷，走到头再回来' },
  { id: 'walk-03', cat: 'walk', text: '去最近的便利店，买一瓶没喝过的饮料' },
  { id: 'walk-04', cat: 'walk', text: '走到附近能看见最开阔天空的地方，站两分钟' },
  { id: 'walk-05', cat: 'walk', text: '去菜市场逛一圈，只看不买' },
  { id: 'walk-06', cat: 'walk', text: '沿街找一家开了十年以上的老店，进去看看' },
  { id: 'walk-07', cat: 'walk', text: '走楼梯下楼，不坐电梯' },
  { id: 'walk-08', cat: 'walk', text: '去附近公园找一张没人的长椅，坐十分钟' },
  { id: 'walk-09', cat: 'walk', text: '出门拍三张同一个颜色的东西' },
  { id: 'walk-10', cat: 'walk', text: '在街角站五分钟，看看来往的人' },
  { id: 'walk-11', cat: 'walk', text: '选一条平时没坐过、返程方便的公交线路，坐两三站后下车走走' },
  { id: 'walk-12', cat: 'walk', text: '找一棵你觉得好看的树，记住它在哪' },
  { id: 'walk-13', cat: 'walk', text: '进书店翻一本封面好看的书，只看两页' },
  { id: 'walk-14', cat: 'walk', text: '去附近的天桥上看一会儿车流' },
  { id: 'walk-15', cat: 'walk', text: '去最近的面包店，闻闻刚出炉的味道' },
  { id: 'walk-16', cat: 'walk', text: '在楼下站一会儿，听听周围有什么声音' },
  { id: 'walk-17', cat: 'walk', text: '在安全距离外观察一只猫几分钟，看看它在做什么' },
  { id: 'walk-18', cat: 'walk', text: '去看看附近有没有新开的店' },
  { id: 'walk-19', cat: 'walk', text: '走到能看见日落的方向，看一眼天色' },
  { id: 'walk-20', cat: 'walk', text: '去附近的河边或湖边，看看水面' },
  { id: 'walk-21', cat: 'walk', text: '找一条有树荫的路，慢慢走一段' },
  { id: 'walk-22', cat: 'walk', text: '出门买一样明天早饭要吃的东西' },

  // ---------------------------------------------------------- 动手做做 22
  { id: 'make-01', cat: 'make', text: '用现有食材做一道没做过的菜' },
  { id: 'make-02', cat: 'make', text: '把相册里最近二十张挑一张打印出来' },
  { id: 'make-03', cat: 'make', text: '给一本常用的书做一个简单书签' },
  { id: 'make-04', cat: 'make', text: '用一张纸折一个能立起来的东西' },
  { id: 'make-05', cat: 'make', text: '把一件旧 T 恤剪成抹布或袋子' },
  { id: 'make-06', cat: 'make', text: '给常用的杯子画一个小标记' },
  { id: 'make-07', cat: 'make', text: '把一直没拼的东西拼完' },
  { id: 'make-08', cat: 'make', text: '用便利贴写三件明天要做的事，贴在门上' },
  { id: 'make-09', cat: 'make', text: '给手机里的联系人改一个有趣的备注' },
  { id: 'make-10', cat: 'make', text: '挑三样桌边小物，摆成一个有趣的构图拍下来' },
  { id: 'make-11', cat: 'make', text: '用现成材料调一杯没喝过的饮料' },
  { id: 'make-12', cat: 'make', text: '写一张明信片，寄给自己' },
  { id: 'make-13', cat: 'make', text: '把一张纸对折八次，看看能不能做到' },
  { id: 'make-14', cat: 'make', text: '给家里的绿植换个位置' },
  { id: 'make-15', cat: 'make', text: '用剪刀把一张废纸剪成不断的长条' },
  { id: 'make-16', cat: 'make', text: '把调料瓶按用得多少重新排一遍' },
  { id: 'make-17', cat: 'make', text: '用手机录一段十秒的环境音' },
  { id: 'make-18', cat: 'make', text: '给一个旧物件想一个新用途' },
  { id: 'make-19', cat: 'make', text: '找块不妨碍通行、地面不打滑的空地，用可移除胶带贴个跳房子格，玩两轮后撕掉' },
  { id: 'make-20', cat: 'make', text: '把书里喜欢的一句话抄在纸上' },
  { id: 'make-21', cat: 'make', text: '用剩饭炒一份蛋炒饭，加一样没加过的东西' },
  { id: 'make-22', cat: 'make', text: '拿一张纸，画下你现在能看到的东西' },

  // ---------------------------------------------------------- 放松充电 22
  { id: 'rest-01', cat: 'rest', text: '关掉通知，躺十五分钟什么都不干' },
  { id: 'rest-02', cat: 'rest', text: '完整听一张专辑，中间不看手机' },
  { id: 'rest-03', cat: 'rest', text: '泡一杯茶，坐在窗边发呆十分钟' },
  { id: 'rest-04', cat: 'rest', text: '把手机放到另一个房间，待半小时' },
  { id: 'rest-05', cat: 'rest', text: '躺下闭眼，从脚趾开始一点点放松到头顶' },
  { id: 'rest-06', cat: 'rest', text: '找一段雨声或海浪声，听十分钟' },
  { id: 'rest-07', cat: 'rest', text: '洗个热水澡，全程不碰手机' },
  { id: 'rest-08', cat: 'rest', text: '把窗帘拉开，让太阳晒进来，坐一会儿' },
  { id: 'rest-09', cat: 'rest', text: '慢慢喝完一整杯水，什么都不做' },
  { id: 'rest-10', cat: 'rest', text: '找一部看过的老电影，只看前二十分钟' },
  { id: 'rest-11', cat: 'rest', text: '趴在桌上闭眼五分钟' },
  { id: 'rest-12', cat: 'rest', text: '把灯调暗，坐十分钟什么都不想' },
  { id: 'rest-13', cat: 'rest', text: '深呼吸十次，每次数到四' },
  { id: 'rest-14', cat: 'rest', text: '搓热双手，轻轻覆在闭上的眼睛上，不要按压，停留一会儿' },
  { id: 'rest-15', cat: 'rest', text: '慢慢剪一次指甲，不着急' },
  { id: 'rest-16', cat: 'rest', text: '把今天的烦心事写在纸上，然后撕掉' },
  { id: 'rest-17', cat: 'rest', text: '把手机相册翻到最早的一张，看一会儿' },
  { id: 'rest-18', cat: 'rest', text: '找一段喜欢的相声或播客，闭眼听' },
  { id: 'rest-19', cat: 'rest', text: '泡一杯热牛奶，慢慢喝完' },
  { id: 'rest-20', cat: 'rest', text: '坐着慢慢转动肩膀和手腕，放松一下' },
  { id: 'rest-21', cat: 'rest', text: '找个舒服的姿势，看云飘过去' },
  { id: 'rest-22', cat: 'rest', text: '睡前把明天要穿的衣服准备好' },

  // ---------------------------------------------------------- 找人聊聊 22
  { id: 'talk-01', cat: 'talk', text: '给三个月没联系的朋友发条消息' },
  { id: 'talk-02', cat: 'talk', text: '问问家里人今天过得怎么样' },
  { id: 'talk-03', cat: 'talk', text: '夸一个同事具体的一件事' },
  { id: 'talk-04', cat: 'talk', text: '给爸妈打个电话，聊五分钟就够' },
  { id: 'talk-05', cat: 'talk', text: '找一个朋友，问问他最近在忙什么' },
  { id: 'talk-06', cat: 'talk', text: '在群里分享一张今天看到的有趣照片，配上一句话' },
  { id: 'talk-07', cat: 'talk', text: '给一个很久没见的人发张旧照片' },
  { id: 'talk-08', cat: 'talk', text: '问问身边的人中午吃了什么' },
  { id: 'talk-09', cat: 'talk', text: '约一个朋友吃顿饭，不需要理由' },
  { id: 'talk-10', cat: 'talk', text: '给一个帮过你的人说声谢谢' },
  { id: 'talk-11', cat: 'talk', text: '问问朋友最近有没有什么好事' },
  { id: 'talk-12', cat: 'talk', text: '结账时对店员说声谢谢，对方不忙时聊一句天气' },
  { id: 'talk-13', cat: 'talk', text: '给一个朋友推荐一首歌' },
  { id: 'talk-14', cat: 'talk', text: '问问同事周末有什么打算' },
  { id: 'talk-15', cat: 'talk', text: '听朋友说十分钟，中间不打断' },
  { id: 'talk-16', cat: 'talk', text: '给一个朋友打电话，就问一句在干嘛' },
  { id: 'talk-17', cat: 'talk', text: '问问家里人有没有什么需要带的' },
  { id: 'talk-18', cat: 'talk', text: '问一个老朋友还记不记得某件事' },
  { id: 'talk-19', cat: 'talk', text: '在朋友圈给三个人认真留个言' },
  { id: 'talk-20', cat: 'talk', text: '问问身边的人最近睡得好不好' },
  { id: 'talk-21', cat: 'talk', text: '给一个朋友发个表情包，不说话' },
  { id: 'talk-22', cat: 'talk', text: '问朋友最近有没有什么想吐槽的事，愿意聊再听他讲' },

  // ---------------------------------------------------------- 收拾整理 22
  { id: 'tidy-01', cat: 'tidy', text: '清空一个抽屉，只放回真正要用的' },
  { id: 'tidy-02', cat: 'tidy', text: '从相册里挑出 10 张确认重复的照片，核对后再删除' },
  { id: 'tidy-03', cat: 'tidy', text: '把充电线都缠好，收进一个盒子' },
  { id: 'tidy-04', cat: 'tidy', text: '把桌面东西全拿走，再一件件放回来' },
  { id: 'tidy-05', cat: 'tidy', text: '洗一次水杯和杯垫' },
  { id: 'tidy-06', cat: 'tidy', text: '把衣柜里一年没穿的衣服挑出来' },
  { id: 'tidy-07', cat: 'tidy', text: '挑一个确定不再使用的 App，检查相关数据后卸载' },
  { id: 'tidy-08', cat: 'tidy', text: '把书按高矮重新排一遍' },
  { id: 'tidy-09', cat: 'tidy', text: '擦一次键盘和屏幕' },
  { id: 'tidy-10', cat: 'tidy', text: '挑出确定不再需要的包装盒拆平回收，说明书和保修凭证先留好' },
  { id: 'tidy-11', cat: 'tidy', text: '把遥控器和电池放到固定的位置' },
  { id: 'tidy-12', cat: 'tidy', text: '把冰箱里过期的东西清掉' },
  { id: 'tidy-13', cat: 'tidy', text: '把书架上的灰擦一遍' },
  { id: 'tidy-14', cat: 'tidy', text: '把床单换下来洗掉' },
  { id: 'tidy-15', cat: 'tidy', text: '把邮箱里的订阅邮件退掉几个' },
  { id: 'tidy-16', cat: 'tidy', text: '把散落的笔集中到一个笔筒里' },
  { id: 'tidy-17', cat: 'tidy', text: '把快递盒拆平，一次性扔掉' },
  { id: 'tidy-18', cat: 'tidy', text: '整理手机桌面，只留一屏' },
  { id: 'tidy-19', cat: 'tidy', text: '把鞋子摆整齐，擦一下最脏的那双' },
  { id: 'tidy-20', cat: 'tidy', text: '从下载文件夹里找出 5 个确认不再需要的文件，检查后删除' },
  { id: 'tidy-21', cat: 'tidy', text: '把毛巾洗了，换一条干净的' },
  { id: 'tidy-22', cat: 'tidy', text: '检查药箱，把过期药单独放好，先确认当地药品回收或处理方式' },
];

/** 按 id 建索引，供收藏清洗等场景快速判断「这条还在不在」 */
export const INSPIRATION_IDS = new Set(INSPIRATIONS.map((item) => item.id));
