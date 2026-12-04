/**
 * 转盘分享链接
 * ---------------------------------------------------------------------------
 * 链接里只放「名称 + 选项」，不含任何收藏、历史、偏好或用户标识。
 * 解析时逐字段校验，任何异常都返回明确状态，由页面给出友好提示。
 */

import { decodeShare, encodeShare } from '../../core/share.js';
import { MAX_NAME_LENGTH, MAX_OPTION_LENGTH, MAX_OPTIONS } from './store.js';

export const SHARE_PARAM = 'w';

/** 链接总长上限：过长的链接在聊天软件里容易被截断 */
const MAX_URL_LENGTH = 1800;

/**
 * 生成分享链接。
 * @param {{ name: string, options: string[] }} wheel
 * @returns {{ ok: true, url: string } | { ok: false, error: 'encode'|'too-long' }}
 */
export function buildShareUrl(wheel) {
  const payload = {
    v: 1,
    n: wheel.name,
    o: wheel.options,
  };

  const token = encodeShare(payload);
  if (!token) return { ok: false, error: 'encode' };

  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set(SHARE_PARAM, token);

  const full = url.toString();
  if (full.length > MAX_URL_LENGTH) return { ok: false, error: 'too-long' };

  // 只保留 pathname + query，去掉可能存在的 hash 与多余参数
  return { ok: true, url: full };
}

/**
 * 从查询串里读取分享数据。
 * @param {string} [search]
 * @returns {{ status: 'none' } | { status: 'ok', name: string, options: string[] } | { status: 'invalid', reason: string }}
 */
export function readSharedWheel(search = window.location.search) {
  let params;
  try {
    params = new URLSearchParams(search);
  } catch {
    return { status: 'invalid', reason: 'query' };
  }

  const token = params.get(SHARE_PARAM);
  if (!token) return { status: 'none' };

  const payload = decodeShare(token);
  if (!payload || typeof payload !== 'object') {
    return { status: 'invalid', reason: 'decode' };
  }

  if (payload.v !== 1) return { status: 'invalid', reason: 'version' };
  if (typeof payload.n !== 'string') return { status: 'invalid', reason: 'name' };
  if (!Array.isArray(payload.o)) return { status: 'invalid', reason: 'options' };
  // 只有 1 个选项的转盘没法转，直接视为无效，避免「提示可以转但转不了」
  if (payload.o.length < 2 || payload.o.length > MAX_OPTIONS) {
    return { status: 'invalid', reason: 'options-count' };
  }

  const name = payload.n.trim();
  if (name.length === 0 || name.length > MAX_NAME_LENGTH) {
    return { status: 'invalid', reason: 'name-length' };
  }

  const options = [];
  const seen = new Set();
  for (const item of payload.o) {
    if (typeof item !== 'string') return { status: 'invalid', reason: 'option-type' };
    const option = item.trim();
    if (option.length === 0 || option.length > MAX_OPTION_LENGTH) {
      return { status: 'invalid', reason: 'option-length' };
    }
    // 与产品规则一致：不允许重复选项，避免打开后才发现转不了
    if (seen.has(option)) return { status: 'invalid', reason: 'duplicate' };
    seen.add(option);
    options.push(option);
  }

  return { status: 'ok', name, options };
}
