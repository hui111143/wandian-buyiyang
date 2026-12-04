/**
 * 极小的 DOM 操作工具。
 * 约定：用户输入永远通过 textContent / value 写入，绝不拼进 innerHTML。
 */

/** @param {string} selector @param {ParentNode} [scope] */
export function qs(selector, scope = document) {
  return scope.querySelector(selector);
}

/** @param {string} selector @param {ParentNode} [scope] */
export function qsa(selector, scope = document) {
  return Array.from(scope.querySelectorAll(selector));
}

/**
 * 创建一个元素。
 * @param {string} tag
 * @param {Object} [props]  class / text / attrs / dataset / on
 * @param {(Node|string)[]} [children]
 */
export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);

  if (props.class) node.className = props.class;
  if (props.text != null) node.textContent = String(props.text);
  if (props.html != null) node.innerHTML = props.html; // 仅用于本文件内的可信静态 SVG

  if (props.attrs) {
    for (const [key, value] of Object.entries(props.attrs)) {
      if (value === false || value == null) continue;
      node.setAttribute(key, value === true ? '' : String(value));
    }
  }

  if (props.dataset) {
    for (const [key, value] of Object.entries(props.dataset)) {
      node.dataset[key] = String(value);
    }
  }

  if (props.on) {
    for (const [type, handler] of Object.entries(props.on)) {
      node.addEventListener(type, handler);
    }
  }

  for (const child of children) {
    if (child == null || child === false) continue;
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }

  return node;
}

/** 清空子节点 */
export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

/** 阻止表单默认提交 */
export function preventSubmit(form) {
  form.addEventListener('submit', (event) => event.preventDefault());
}

/** 简易节流 */
export function throttle(fn, wait = 200) {
  let last = 0;
  let timer = null;
  return function throttled(...args) {
    const now = Date.now();
    const remaining = wait - (now - last);
    if (remaining <= 0) {
      last = now;
      fn.apply(this, args);
    } else if (!timer) {
      timer = setTimeout(() => {
        last = Date.now();
        timer = null;
        fn.apply(this, args);
      }, remaining);
    }
  };
}
