/**
 * 内置示例转盘（纯数据，不含任何 DOM 逻辑）
 * id 以 preset: 开头，和用户保存的转盘区分开；示例本身不可删除。
 */

export const WHEEL_PRESETS = [
  {
    id: 'preset:food',
    name: '今天吃什么',
    options: ['火锅', '日料', '麻辣烫', '汉堡', '面条', '沙拉', '烧烤', '饺子'],
  },
  {
    id: 'preset:weekend',
    name: '周末做什么',
    options: ['看电影', '逛公园', '在家躺平', '约朋友', '看书', '大扫除', '骑车', '睡到自然醒'],
  },
  {
    id: 'preset:sport',
    name: '今天动一动',
    options: ['散步 20 分钟', '跳绳', '跟着视频拉伸', '骑车', '爬楼梯', '深蹲 3 组'],
  },
];

/** @param {string} id */
export function findPreset(id) {
  return WHEEL_PRESETS.find((preset) => preset.id === id) || null;
}
