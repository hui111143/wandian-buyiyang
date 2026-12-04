/**
 * 极小的 DOM 操作工具。
 *
 * 安全边界（重要）：
 *   1. el() 只创建节点、只接受 text，不接受 HTML 字符串。
 *   2. 需要插入 HTML 时，只能走 setStaticMarkup()，且只允许传「本仓库里写死的
 *      静态模板」（图标 SVG、站点骨架）。禁止把用户输入、URL 参数、接口数据
 *      拼进这类字符串。
 *   3. 所有用户内容一律用 textContent / value / dataset 写入。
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
 * 创建一个元素。只支持纯文本内容，不提供 HTML 插入入口。
 * @param {string} tag
 * @param {Object} [props] class / text / attrs / dataset / on
 * @param {(Node|string)[]} [children]
 */
export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);

  if (props.class) node.className = props.class;
  if (props.text != null) node.textContent = String(props.text);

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

/**
 * 插入可信的静态模板（HTML 字符串）。
 *
 * 仅限：core/icons.js 里的图标 SVG、layout.js 里的站点骨架这类写死在源码里的常量。
 * 禁止：用户输入、剪贴板内容、URL 查询参数、localStorage 里读出来的字符串。
 *
 * 这里额外挡一层明显的危险片段，属于「防手滑」而非消毒：
 * 真正的安全保证来自调用方只传常量。
 *
 * @param {Element} node 目标容器
 * @param {string} markup 静态模板
 * @param {string} [label] 出错时的定位信息
 */
export function setStaticMarkup(node, markup, label = '') {
  if (typeof markup !== 'string') {
    throw new TypeError('setStaticMarkup 只接受字符串模板');
  }
  if (/<script|javascript:|onerror\s*=|onload\s*=/i.test(markup)) {
    throw new Error(`静态模板里出现可疑内容${label ? `（${label}）` : ''}`);
  }
  node.innerHTML = markup;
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
