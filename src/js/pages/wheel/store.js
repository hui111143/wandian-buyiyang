/**
 * 转盘数据存取
 * ---------------------------------------------------------------------------
 * 存储位置：wdbd:wheel:list（数组）、wdbd:wheel:active（上次使用的 id）
 * 结构版本沿用 schema 1：第一阶段已把 wheel:list 初始化为空数组，
 * 这里只是往里放对象，没有改变旧数据的形状，因此不需要新增迁移步骤。
 * 读取时逐条校验，遇到被手改坏的数据就丢弃，不让页面崩。
 */

import { KEYS, read, write } from '../../core/storage.js';

export const MAX_WHEELS = 20;
export const MAX_OPTIONS = 20;
export const MAX_NAME_LENGTH = 20;
export const MAX_OPTION_LENGTH = 20;

/** 去掉首尾空白并截断到上限 */
export function normalizeName(value) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, MAX_NAME_LENGTH);
}

/** 清洗选项：转字符串、去空白、丢掉空项、截断、限制条数 */
export function normalizeOptions(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((item) => typeof item === 'string')
    .map((item) => item.trim().slice(0, MAX_OPTION_LENGTH))
    .filter((item) => item.length > 0)
    .slice(0, MAX_OPTIONS);
}

/**
 * 找出重复选项（忽略首尾空格，忽略空项）。
 * 产品规则：第一版不允许重复选项，添加、编辑、保存、旋转前都用它把关。
 * @param {unknown[]} list
 * @returns {string|null} 重复出现的值，没有重复返回 null
 */
export function findDuplicateOption(list) {
  if (!Array.isArray(list)) return null;

  const seen = new Set();
  for (const raw of list) {
    if (typeof raw !== 'string') continue;
    const key = raw.trim();
    if (!key) continue;
    if (seen.has(key)) return key;
    seen.add(key);
  }
  return null;
}

function isValidWheel(wheel) {
  if (!wheel || typeof wheel !== 'object') return false;
  if (typeof wheel.id !== 'string' || wheel.id.length === 0) return false;
  if (typeof wheel.name !== 'string') return false;
  if (wheel.name.length === 0 || wheel.name.length > MAX_NAME_LENGTH) return false;
  if (!Array.isArray(wheel.options)) return false;
  if (wheel.options.length < 1 || wheel.options.length > MAX_OPTIONS) return false;
  return wheel.options.every(
    (option) =>
      typeof option === 'string' &&
      option.length > 0 &&
      option.length <= MAX_OPTION_LENGTH,
  );
}

/** @returns {Array<{id:string,name:string,options:string[],updatedAt:number}>} */
export function loadWheels() {
  const raw = read(KEYS.wheelList, [], (value) => Array.isArray(value));
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isValidWheel)
    .slice(0, MAX_WHEELS)
    .map((wheel) => ({
      id: wheel.id,
      name: wheel.name,
      options: [...wheel.options],
      updatedAt: Number.isFinite(wheel.updatedAt) ? wheel.updatedAt : 0,
    }));
}

/**
 * 写入转盘列表。
 * 超过 MAX_WHEELS 时**不截断**：静默丢掉最旧的盘等于替用户删数据，
 * 这里直接返回 too-many，由调用方提示用户先自己删一个。
 * @param {Array} wheels
 * @returns {{ ok: boolean, error: string|null }}
 */
export function persistWheels(wheels) {
  if (!Array.isArray(wheels)) {
    return { ok: false, error: 'invalid' };
  }
  if (wheels.length > MAX_WHEELS) {
    return { ok: false, error: 'too-many' };
  }

  const safe = wheels.map((wheel) => ({
    id: wheel.id,
    name: wheel.name,
    options: [...wheel.options],
    updatedAt: wheel.updatedAt || Date.now(),
  }));
  return write(KEYS.wheelList, safe);
}

export function loadActiveId() {
  return read(KEYS.wheelActiveId, '', (value) => typeof value === 'string');
}

export function saveActiveId(id) {
  return write(KEYS.wheelActiveId, typeof id === 'string' ? id : '');
}

/** 生成不会和示例冲突的本地 id */
export function createWheelId() {
  const random = Math.random().toString(36).slice(2, 6);
  return `w-${Date.now().toString(36)}-${random}`;
}
