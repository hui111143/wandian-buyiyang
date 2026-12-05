/**
 * 分组结果渲染
 * ---------------------------------------------------------------------------
 * 只负责把 string[][] 画成一组卡片，不碰数据、不碰存储。
 * 名字全部走 textContent，用户输入不会被当成 HTML。
 */

const TONES = ['mint', 'lavender', 'pink', 'butter'];

const GROUP_NAME = (index) => `第 ${index + 1} 组`;

/**
 * @param {HTMLElement} container 承载分组的容器
 * @param {string[][]} groups 每个成员恰好出现一次的二维数组
 */
export function renderGroups(container, groups) {
  container.replaceChildren();
  if (!Array.isArray(groups)) return;

  groups.forEach((names, index) => {
    const members = Array.isArray(names) ? names : [];

    const box = document.createElement('article');
    box.className = `draw-group draw-group--${TONES[index % TONES.length]}`;

    const head = document.createElement('header');
    head.className = 'draw-group__head';

    const title = document.createElement('span');
    title.className = 'draw-group__name';
    title.textContent = GROUP_NAME(index);

    const count = document.createElement('span');
    count.className = 'draw-group__count';
    count.textContent = `${members.length} 人`;

    head.append(title, count);

    const list = document.createElement('ul');
    list.className = 'draw-group__list';

    for (const name of members) {
      const item = document.createElement('li');
      item.className = 'draw-group__item';
      item.textContent = name;
      list.append(item);
    }

    box.append(head, list);
    container.append(box);
  });
}
