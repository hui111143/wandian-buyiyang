/**
 * 灵感卡片：提示卡 / 结果卡 / 空态三块互斥显示
 * ---------------------------------------------------------------------------
 * 只负责渲染与动画触发，不碰数据、不碰存储。
 * 用户输入（文案、分类名）一律走 textContent，不拼 HTML。
 */

export function createInspirationCard({ intro, card, cat, text, empty, emptyText }) {
  function hideAll() {
    intro.hidden = true;
    card.hidden = true;
    empty.hidden = true;
  }

  /** 初始提示卡 */
  function showIntro() {
    hideAll();
    intro.hidden = false;
  }

  /**
   * 展示一条灵感。
   * @param {{id: string, cat: string, text: string}} item
   * @param {string} categoryLabel 分类中文名
   */
  function showResult(item, categoryLabel) {
    hideAll();

    cat.textContent = categoryLabel;
    text.textContent = item.text;
    card.hidden = false;

    // 先移除再强制回流，保证每次换内容都能重新播放入场动画
    card.classList.remove('is-enter');
    void card.offsetWidth;
    card.classList.add('is-enter');
  }

  /** 池为空时的空态 */
  function showEmpty(message) {
    hideAll();
    emptyText.textContent = message;
    empty.hidden = false;
  }

  return { showIntro, showResult, showEmpty };
}
