/**
 * 选项列表编辑器
 * ---------------------------------------------------------------------------
 * 负责选项的渲染、行内编辑、删除与计数。
 * 只管 DOM 和数组，不判断「能不能转」，业务校验交给页面。
 * 用户输入全部通过 value / textContent 写入，不拼 HTML。
 */

import { el, setStaticMarkup } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { MAX_OPTIONS, MAX_OPTION_LENGTH } from './store.js';

/**
 * @param {{
 *   listEl: HTMLElement,
 *   countEl: HTMLElement,
 *   onChange: (options: string[], structural: boolean) => void,
 * }} config
 */
export function createOptionsEditor({ listEl, countEl, onChange }) {
  let options = [];
  let disabled = false;

  function notify(structural) {
    countEl.textContent = `${options.length} / ${MAX_OPTIONS}`;
    onChange([...options], structural);
  }

  function createRow(value, index) {
    const row = el('li', { class: 'option-row' });

    const badge = el('span', {
      class: 'option-row__index',
      text: String(index + 1),
      attrs: { 'aria-hidden': 'true' },
    });

    const input = el('input', {
      class: 'option-row__input',
      attrs: {
        type: 'text',
        maxlength: String(MAX_OPTION_LENGTH),
        value,
        'aria-label': `第 ${index + 1} 个选项`,
        autocomplete: 'off',
      },
    });
    input.disabled = disabled;

    input.addEventListener('input', () => {
      if (disabled) return; // 锁定时连程序化事件也不生效
      options[index] = input.value;
      input.removeAttribute('aria-invalid');
      notify(false);
    });

    input.addEventListener('blur', () => {
      if (disabled) return;
      const trimmed = input.value.trim();
      if (trimmed !== input.value) {
        input.value = trimmed;
        options[index] = trimmed;
        notify(false);
      }
    });

    const removeBtn = el('button', {
      class: 'option-row__del',
      attrs: { type: 'button', 'aria-label': `删除第 ${index + 1} 个选项` },
    });
    setStaticMarkup(removeBtn, icon('trash'), 'option-delete');
    removeBtn.disabled = disabled;
    removeBtn.addEventListener('click', () => removeAt(index));

    row.append(badge, input, removeBtn);
    return row;
  }

  function render() {
    listEl.replaceChildren();

    if (options.length === 0) {
      listEl.append(
        el('li', {
          class: 'options-empty',
          text: '还没有选项，在下面输入框里加一个吧',
        }),
      );
      return;
    }

    options.forEach((value, index) => {
      listEl.append(createRow(value, index));
    });
  }

  function removeAt(index) {
    if (disabled) return;
    if (index < 0 || index >= options.length) return;
    options.splice(index, 1);
    render();
    notify(true);
  }

  function focusLast() {
    const inputs = listEl.querySelectorAll('.option-row__input');
    const last = inputs[inputs.length - 1];
    if (last) last.focus();
  }

  return {
    /** 整体替换（用于切换转盘），不触发额外焦点 */
    setOptions(next) {
      options = Array.isArray(next) ? [...next] : [];
      render();
      notify(true);
    },

    getOptions() {
      return [...options];
    },

    add(value) {
      if (options.length >= MAX_OPTIONS) return false;
      options.push(value);
      render();
      notify(true);
      focusLast();
      return true;
    },

    removeAt,

    setDisabled(flag) {
      disabled = Boolean(flag);
      listEl.querySelectorAll('.option-row__input, .option-row__del').forEach((node) => {
        node.disabled = disabled;
      });
    },

    /** 把重复的选项标红；传 null 清除所有标记 */
    markDuplicate(value) {
      const target = value ? String(value).trim() : '';
      listEl.querySelectorAll('.option-row__input').forEach((input) => {
        if (target && input.value.trim() === target) input.setAttribute('aria-invalid', 'true');
        else input.removeAttribute('aria-invalid');
      });
    },

    focusLast,
  };
}
