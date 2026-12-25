// [CUSTOM- Details 栏：右侧边栏里的卡片检视区。
//
// 支持两种卡片来源：
// · Open in Details 临时激活的卡片（高亮框，默认显示在最上）；
// · 用户 Pin 的卡片（按 Pin 时间倒序排列，跨焦点/重载按会话保留）。
// Pin 卡片与临时卡片用同一套副本渲染器；所有记录类型都通过 transcriptView.renderCopy 渲染。
//
// 本模块只做列表/固定/高亮状态与容器；卡片本身由 transcriptView.renderCopy 构建。
// markdown 往返用 'detail:' slot 前缀（与内联副本分开），同一段文本只问一次、两边都收。
//
// 注意：本文件是嵌在模板字符串里的客户端代码，**每个反斜杠都要写成 `\\`**，禁用反引号。
export const detailPaneClient = `
(function (NS) {
  'use strict';

  var SLOT_PREFIX = 'detail:';

  var root = null;        // #detailPane
  var bodyEl = null;      // .detail-pane-body（独立滚动）
  var currentSessionId = null;
  var currentActiveId = null;
  // 按会话记"Open in details 临时激活/最后检视过哪一条"（客户端本地，随 vscode.setState 存活）。
  var activeBySession = {};
  // 按会话记已 Pin 的 entryId（数组顺序 = Pin 时间倒序，新 Pin 的在最前）。
  var pinnedBySession = {};
  var cards = {};
  var renderedOrder = [];
  // 卡片标题栏展开/收起状态（按 entryId 记；重建卡片时沿用）。
  var collapsedByEntry = {};
  // 焦点门控：只有点进某张 Details 卡片，它的 .detail-card-body 才吃滚轮（与消息面板一致）。
  var activeScroller = null;
  var activeEntryId = null;
  var ACTIVE_CLASS = 'scroll-active';

  /** IME 合成中（含死键 / AltGraph）的 Escape 属于输入法，不是详情栏的快捷键。 */
  function composing(event) {
    return !!(event && (event.isComposing || event.keyCode === 229 || event.key === 'Dead'
      || (event.getModifierState && event.getModifierState('AltGraph'))));
  }

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function persist() {
    if (NS.boot && NS.boot.persistUi) {
      NS.boot.persistUi({
        detailPaneBySession: activeBySession,
        detailPanePinnedBySession: pinnedBySession,
        detailPaneWidth: lastWidth(),
        filesPaneWidth: NS.outline && NS.outline.getFilesWidth
          ? NS.outline.getFilesWidth() : 0,
        outlineWidthLocal: NS.outline && NS.outline.getOutlineWidth
          ? NS.outline.getOutlineWidth() : 0
      });
    }
  }

  function lastWidth() {
    if (NS.outline && NS.outline.getDetailWidth) {
      var detail = NS.outline.getDetailWidth();
      if (detail) { return detail; }
    }
    return NS.outline && NS.outline.getWidth ? NS.outline.getWidth() : 0;
  }

  function entryOf(id) {
    if (!id || !NS.transcriptView || !NS.transcriptView.entry) { return null; }
    return NS.transcriptView.entry(id);
  }

  function paneIsDetails() {
    return !!(NS.outline && NS.outline.pane && NS.outline.pane() === 'details');
  }

  function rememberActive(entryId) {
    if (!currentSessionId) { return; }
    if (entryId) { activeBySession[currentSessionId] = entryId; }
    else if (hasOwn(activeBySession, currentSessionId)) { delete activeBySession[currentSessionId]; }
    persist();
  }

  function pinnedFor(sessionId) {
    if (!sessionId || !hasOwn(pinnedBySession, sessionId)) { return []; }
    return Array.isArray(pinnedBySession[sessionId]) ? pinnedBySession[sessionId] : [];
  }

  function savePinned(list) {
    if (!currentSessionId) { return; }
    if (list.length > 0) { pinnedBySession[currentSessionId] = list; }
    else if (hasOwn(pinnedBySession, currentSessionId)) { delete pinnedBySession[currentSessionId]; }
    persist();
  }

  function validPinned() {
    var raw = pinnedFor(currentSessionId);
    var out = [];
    var changed = false;
    for (var i = 0; i < raw.length; i++) {
      var id = raw[i];
      if (!id || out.indexOf(id) >= 0) { changed = true; continue; }
      if (!entryOf(id)) { changed = true; continue; }
      out.push(id);
    }
    if (changed && currentSessionId) { savePinned(out); }
    return out;
  }

  function validActive() {
    if (!currentActiveId) { return null; }
    if (entryOf(currentActiveId)) { return currentActiveId; }
    currentActiveId = null;
    rememberActive(null);
    return null;
  }

  function displayState() {
    var pinned = validPinned();
    var active = validActive();
    var ids = [];
    if (active && pinned.indexOf(active) < 0) { ids.push(active); }
    for (var i = 0; i < pinned.length; i++) { ids.push(pinned[i]); }
    return { ids: ids, active: active, pinned: pinned };
  }

  function typeLabelOf(entryId) {
    if (NS.transcriptView && NS.transcriptView.cardInfo) {
      var info = NS.transcriptView.cardInfo(entryId);
      if (info && info.typeLabel) { return String(info.typeLabel); }
    }
    var entry = entryOf(entryId);
    return entry ? String(entry.kind || '') : '';
  }

  function showEmpty() {
    if (!bodyEl) { return; }
    NS.dom.clear(bodyEl);
    cards = {};
    renderedOrder = [];
    activeScroller = null;
    activeEntryId = null;
    bodyEl.appendChild(NS.dom.el('div', 'detail-empty', 'Open a card\\u2019s details\\u2026'));
  }

  function isVertScrollable(node) {
    if (!node) { return false; }
    if (node.hidden) { return false; }
    if (!window.getComputedStyle) { return node.scrollHeight > node.clientHeight + 1; }
    var cs = window.getComputedStyle(node);
    if (!cs || (cs.overflowY !== 'auto' && cs.overflowY !== 'scroll')) { return false; }
    return node.scrollHeight > node.clientHeight + 1;
  }

  function clearActive() {
    if (activeScroller && activeScroller.classList) { activeScroller.classList.remove(ACTIVE_CLASS); }
    activeScroller = null;
    activeEntryId = null;
  }

  function setActive(scroller, entryId) {
    if (activeScroller === scroller && activeEntryId === entryId) { return; }
    if (activeScroller && activeScroller.classList) { activeScroller.classList.remove(ACTIVE_CLASS); }
    activeScroller = scroller;
    activeEntryId = entryId || null;
    if (activeScroller && activeScroller.classList) { activeScroller.classList.add(ACTIVE_CLASS); }
  }

  /** Re-attach the active ring after a rebuild; drop it when the card is gone/collapsed/not scrollable. */
  function reclaimActive() {
    if (!activeEntryId) { activeScroller = null; return; }
    var rec = cards[activeEntryId];
    if (!rec || !rec.body || rec.body.hidden || !isVertScrollable(rec.body)) { clearActive(); return; }
    if (activeScroller && activeScroller !== rec.body && activeScroller.classList) {
      activeScroller.classList.remove(ACTIVE_CLASS);
    }
    activeScroller = rec.body;
    if (activeScroller.classList) { activeScroller.classList.add(ACTIVE_CLASS); }
  }

  function renderCopy(entryId) {
    if (!NS.transcriptView || !NS.transcriptView.renderCopy) { return null; }
    return NS.transcriptView.renderCopy(entryId, { slotPrefix: SLOT_PREFIX });
  }

  function buildCard(entryId, activeId, pinnedSet) {
    var entry = entryOf(entryId);
    if (!entry) { return null; }
    var pinned = pinnedSet.indexOf(entryId) >= 0;
    var collapsed = collapsedByEntry[entryId] === true;
    var card = NS.dom.el('div', 'detail-card' + (pinned ? ' pinned' : '') + (activeId === entryId ? ' current' : ''));
    card.setAttribute('data-detail-entry', entryId);
    var head = NS.dom.el('div', 'detail-card-head');
    var toggleBtn = NS.dom.el('button', 'detail-card-toggle');
    toggleBtn.type = 'button';
    toggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    var caret = NS.dom.el('span', 'detail-card-caret', collapsed ? '\\u25b8' : '\\u25be');
    toggleBtn.appendChild(caret);
    var kind = NS.dom.el('span', 'detail-card-kind', typeLabelOf(entryId));
    toggleBtn.appendChild(kind);
    toggleBtn.addEventListener('click', function (event) {
      if (event && event.preventDefault) { event.preventDefault(); }
      toggleCollapse(entryId);
    });
    head.appendChild(toggleBtn);
    var pinBtn = NS.dom.el('button', 'detail-pin-btn' + (pinned ? ' pinned' : ''));
    pinBtn.type = 'button';
    pinBtn.setAttribute('aria-pressed', pinned ? 'true' : 'false');
    pinBtn.title = pinned ? 'Unpin this card' : 'Pin this card';
    pinBtn.setAttribute('data-detail-pin', entryId);
    var pinIcon = NS.icons && NS.icons.icon
      ? NS.icons.icon(pinned ? 'pinFilled' : 'pin', 'detail-pin-icon') : null;
    if (pinIcon) { pinBtn.appendChild(pinIcon); }
    var pinLabel = NS.dom.el('span', 'detail-pin-label', pinned ? 'Unpin' : 'Pin');
    pinBtn.appendChild(pinLabel);
    pinBtn.addEventListener('click', function (event) {
      if (event && event.preventDefault) { event.preventDefault(); }
      if (event && event.stopPropagation) { event.stopPropagation(); }
      togglePin(entryId);
    });
    head.appendChild(pinBtn);
    card.appendChild(head);
    var body = NS.dom.el('div', 'detail-card-body');
    if (collapsed) { body.hidden = true; }
    var copyNode = renderCopy(entryId);
    if (copyNode) { body.appendChild(copyNode); }
    card.appendChild(body);
    cards[entryId] = {
      card: card,
      head: head,
      toggleBtn: toggleBtn,
      caret: caret,
      body: body,
      copy: copyNode,
      kind: kind,
      pinBtn: pinBtn,
      pinLabel: pinLabel,
      pinIcon: pinIcon
    };
    return card;
  }

  function toggleCollapse(entryId) {
    var rec = cards[entryId];
    if (!rec || !rec.body) { return; }
    var next = rec.body.hidden !== true;
    rec.body.hidden = next;
    collapsedByEntry[entryId] = next;
    if (rec.toggleBtn) { rec.toggleBtn.setAttribute('aria-expanded', next ? 'false' : 'true'); }
    if (rec.caret) { rec.caret.textContent = next ? '\\u25b8' : '\\u25be'; }
    if (next && activeEntryId === entryId) { clearActive(); }
  }

  function updateCardMeta(entryId, activeId, pinnedSet) {
    var rec = cards[entryId];
    if (!rec || !rec.card) { return; }
    var pinned = pinnedSet.indexOf(entryId) >= 0;
    rec.card.classList.toggle('pinned', pinned);
    rec.card.classList.toggle('current', activeId === entryId);
    if (rec.kind) { rec.kind.textContent = typeLabelOf(entryId); }
    if (rec.pinBtn) {
      rec.pinBtn.classList.toggle('pinned', pinned);
      rec.pinBtn.setAttribute('aria-pressed', pinned ? 'true' : 'false');
      rec.pinBtn.title = pinned ? 'Unpin this card' : 'Pin this card';
      if (rec.pinIcon && rec.pinIcon.parentNode) { rec.pinIcon.parentNode.removeChild(rec.pinIcon); }
      var icon = NS.icons && NS.icons.icon
        ? NS.icons.icon(pinned ? 'pinFilled' : 'pin', 'detail-pin-icon') : null;
      rec.pinIcon = icon;
      if (icon) { rec.pinBtn.insertBefore(icon, rec.pinLabel || rec.pinBtn.firstChild); }
      if (rec.pinLabel) { rec.pinLabel.textContent = pinned ? 'Unpin' : 'Pin'; }
    }
  }

  function sync() {
    if (!bodyEl) { return; }
    if (!currentSessionId) {
      showEmpty();
      return;
    }
    var state = displayState();
    var ids = state.ids;
    var same = ids.length === renderedOrder.length;
    for (var s = 0; same && s < ids.length; s++) {
      if (ids[s] !== renderedOrder[s]) { same = false; }
    }
    if (same && renderedOrder.length > 0) {
      for (var i = 0; i < ids.length; i++) { updateCardMeta(ids[i], state.active, state.pinned); }
      reclaimActive();
      return;
    }
    var scrollTop = bodyEl.scrollTop || 0;
    NS.dom.clear(bodyEl);
    cards = {};
    renderedOrder = [];
    if (ids.length === 0) {
      showEmpty();
      return;
    }
    for (var k = 0; k < ids.length; k++) {
      var card = buildCard(ids[k], state.active, state.pinned);
      if (card) {
        bodyEl.appendChild(card);
        renderedOrder.push(ids[k]);
      }
    }
    bodyEl.scrollTop = scrollTop;
    reclaimActive();
  }

  function syncFromMemory() {
    if (!currentSessionId) {
      currentActiveId = null;
      if (bodyEl) { showEmpty(); }
      return;
    }
    var remembered = activeBySession[currentSessionId];
    if (remembered && entryOf(remembered)) {
      currentActiveId = remembered;
    } else {
      currentActiveId = null;
      if (remembered) { rememberActive(null); }
    }
    sync();
  }

  function togglePin(entryId) {
    if (!currentSessionId || !entryOf(entryId)) { return; }
    var pinned = validPinned();
    var at = pinned.indexOf(entryId);
    if (at >= 0) {
      pinned.splice(at, 1);
      if (currentActiveId === entryId) {
        currentActiveId = null;
        rememberActive(null);
      }
      savePinned(pinned);
      sync();
      return;
    }
    pinned.unshift(entryId);
    savePinned(pinned);
    sync();
  }

  /** Open one record in the rail's Details pane. */
  function open(entryId) {
    if (!entryOf(entryId)) { return; }
    var wasPinned = pinnedFor(currentSessionId).indexOf(entryId) >= 0;
    if (currentActiveId !== entryId) { clearActive(); }
    currentActiveId = entryId;
    rememberActive(entryId);
    if (NS.outline && NS.outline.openRail) { NS.outline.openRail(); }
    sync();
    if (bodyEl && !wasPinned) { bodyEl.scrollTop = 0; }
  }

  /**
   * Focus changed (the single choke point, same shape as outline.setSession / times.setFocus).
   * Details are remembered per session; a session whose entries no longer exist falls back
   * to the calm empty state.
   */
  function setFocus(sessionId) {
    var nextId = sessionId || null;
    if (nextId === currentSessionId) {
      if (paneIsDetails() && NS.outline && NS.outline.isOpen && NS.outline.isOpen()) {
        syncFromMemory();
      }
      return;
    }
    currentSessionId = nextId;
    currentActiveId = null;
    if (paneIsDetails()) {
      syncFromMemory();
    } else if (bodyEl) {
      showEmpty();
    }
  }

  /** Transcript reset / hydrate: detail copies point at nodes that no longer exist. */
  function onTranscriptReset() {
    currentActiveId = null;
    clearActive();
    if (bodyEl) { showEmpty(); }
  }

  /** A record changed; keep matching detail copies in step. */
  function onEntryUpdated(entryId) {
    if (!entryId) { return; }
    if (!entryOf(entryId)) {
      var pinned = validPinned();
      var at = pinned.indexOf(entryId);
      if (at >= 0) { pinned.splice(at, 1); savePinned(pinned); }
      if (currentActiveId === entryId) { currentActiveId = null; rememberActive(null); }
      sync();
      return;
    }
    var rec = cards[entryId];
    if (!rec) { return; }
    var entry = entryOf(entryId);
    if (entry.kind === 'tool' && entry.toolView && rec.copy && rec.copy.querySelector('.tool-head')) {
      NS.toolCallView.update(rec.copy, entry.toolView, entryId, { slotPrefix: SLOT_PREFIX });
      return;
    }
    var scrollTop = bodyEl ? bodyEl.scrollTop : 0;
    var next = renderCopy(entryId);
    if (next) {
      if (rec.copy && rec.copy.parentNode === rec.body) { rec.body.replaceChild(next, rec.copy); }
      else { rec.body.appendChild(next); }
      rec.copy = next;
    }
    if (bodyEl) { bodyEl.scrollTop = scrollTop; }
  }

  /** Details pane became visible / hidden (the rail owns the mode + width). */
  function onPaneChanged(pane) {
    if (pane !== 'details') { return; }
    syncFromMemory();
  }

  /** Drag handle committed while Details owned the width. */
  function onWidthCommitted(width) {
    if (NS.outline && NS.outline.setDetailWidth) { NS.outline.setDetailWidth(width); }
    persist();
  }

  function focusInInput() {
    var active = document.activeElement;
    if (!active) { return false; }
    var tag = String(active.tagName || '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!active.isContentEditable;
  }

  function floatingActive() {
    if (NS.popover && NS.popover.isOpen && NS.popover.isOpen()) { return true; }
    if (!NS.dom.qs) { return false; }
    var drawers = ['elicDrawer', 'permDrawer'];
    for (var i = 0; i < drawers.length; i++) {
      var drawer = NS.dom.qs(drawers[i]);
      if (drawer && !drawer.hidden) { return true; }
    }
    return false;
  }

  function focusTranscript() {
    if (!NS.dom.qs) { return; }
    var messages = NS.dom.qs('messages');
    if (messages && messages.focus) { messages.focus(); }
  }

  /**
   * [CUSTOM- Esc in Details mode: back to Outline, caret to the transcript.
   * Returns false (without consuming the key) when a floating layer or an input
   * owns the keystroke — outline.ts then leaves the rail alone.
   */
  function handleEscape(event) {
    if (!paneIsDetails() || composing(event)) { return false; }
    if (floatingActive() || focusInInput()) { return false; }
    if (NS.outline && NS.outline.setPane) { NS.outline.setPane('outline'); }
    focusTranscript();
    return true;
  }

  /** Settings: per-card max height (px; 0 clears the limit). */
  function applyUiPrefs(prefs) {
    if (!prefs) { return; }
    if (!document.body || !document.body.style || !document.body.style.setProperty) { return; }
    var height = Number(prefs.detailCardMaxHeight);
    if (isFinite(height)) {
      document.body.style.setProperty('--vac-detail-card-max-h',
        height > 0 ? height + 'px' : 'none');
    }
  }

  function readPrefs() {
    var ui = (NS.boot && NS.boot.recallUi) ? NS.boot.recallUi() : {};
    if (!ui) { return; }
    if (ui.detailPaneBySession && typeof ui.detailPaneBySession === 'object') {
      for (var key in ui.detailPaneBySession) {
        if (!hasOwn(ui.detailPaneBySession, key)) { continue; }
        var value = ui.detailPaneBySession[key];
        if (typeof value === 'string' && value) { activeBySession[key] = value; }
      }
    }
    if (ui.detailPanePinnedBySession && typeof ui.detailPanePinnedBySession === 'object') {
      for (var pkey in ui.detailPanePinnedBySession) {
        if (!hasOwn(ui.detailPanePinnedBySession, pkey)) { continue; }
        var list = ui.detailPanePinnedBySession[pkey];
        if (!Array.isArray(list)) { continue; }
        var clean = [];
        for (var i = 0; i < list.length; i++) {
          if (typeof list[i] === 'string' && list[i] && clean.indexOf(list[i]) < 0) { clean.push(list[i]); }
        }
        if (clean.length > 0) { pinnedBySession[pkey] = clean; }
      }
    }
    if (typeof ui.detailPaneWidth === 'number' && ui.detailPaneWidth > 0
      && NS.outline && NS.outline.setDetailWidth) {
      NS.outline.setDetailWidth(ui.detailPaneWidth);
    }
    if (typeof ui.filesPaneWidth === 'number' && ui.filesPaneWidth > 0
      && NS.outline && NS.outline.setFilesWidth) {
      NS.outline.setFilesWidth(ui.filesPaneWidth);
    }
    if (typeof ui.outlineWidthLocal === 'number' && ui.outlineWidthLocal > 0
      && NS.outline && NS.outline.setOutlineWidth) {
      NS.outline.setOutlineWidth(ui.outlineWidthLocal);
    }
  }

  /** Wheel gate: unfocused cards let the outer Details pane scroll; only the focused card scrolls itself. */
  function onWheel(event) {
    if (!bodyEl || !event) { return; }
    if (event.ctrlKey || event.metaKey || event.shiftKey) { return; }
    var delta = Number(event.deltaY);
    if (!delta || event.cancelable === false) { return; }
    var target = event.target;
    if (!target || !bodyEl.contains || !bodyEl.contains(target)) { return; }
    var card = target.closest ? target.closest('.detail-card') : null;
    if (!card) { return; }
    if (event.preventDefault) { event.preventDefault(); }
    var id = card.getAttribute('data-detail-entry');
    var body = card.querySelector ? card.querySelector('.detail-card-body') : null;
    if (activeScroller && activeEntryId && activeEntryId === id && body && isVertScrollable(body)) {
      var innerMax = body.scrollHeight - body.clientHeight;
      if (innerMax < 0) { innerMax = 0; }
      var innerNext = (body.scrollTop || 0) + delta;
      if (innerNext < 0) { innerNext = 0; }
      if (innerNext > innerMax) { innerNext = innerMax; }
      body.scrollTop = innerNext;
      return;
    }
    var outerMax = bodyEl.scrollHeight - bodyEl.clientHeight;
    if (outerMax < 0) { outerMax = 0; }
    var outerNext = (bodyEl.scrollTop || 0) + delta;
    if (outerNext < 0) { outerNext = 0; }
    if (outerNext > outerMax) { outerNext = outerMax; }
    bodyEl.scrollTop = outerNext;
  }

  /** Clicking a Details card focuses its inner scroller; clicking elsewhere gives it back. */
  function onPointerDown(event) {
    if (!bodyEl) { return; }
    var target = event && event.target;
    if (!target || !bodyEl.contains || !bodyEl.contains(target)) { clearActive(); return; }
    var card = target.closest ? target.closest('.detail-card') : null;
    if (!card) { clearActive(); return; }
    var id = card.getAttribute('data-detail-entry');
    var body = card.querySelector ? card.querySelector('.detail-card-body') : null;
    if (body && !body.hidden && isVertScrollable(body)) { setActive(body, id); }
    else { clearActive(); }
  }

  function init() {
    root = NS.dom.qs('detailPane');
    bodyEl = root && root.querySelector ? root.querySelector('.detail-pane-body') : null;
    readPrefs();
    showEmpty();
    if (bodyEl && bodyEl.addEventListener) {
      bodyEl.addEventListener('wheel', onWheel, { passive: false, capture: true });
    }
    if (document.addEventListener) {
      document.addEventListener('pointerdown', onPointerDown, true);
    }
  }

  NS.detailPane = {
    init: init,
    open: open,
    setFocus: setFocus,
    onEntryUpdated: onEntryUpdated,
    onTranscriptReset: onTranscriptReset,
    onPaneChanged: onPaneChanged,
    onWidthCommitted: onWidthCommitted,
    handleEscape: handleEscape,
    applyUiPrefs: applyUiPrefs
  };
})(window.__vac = window.__vac || {});
`;
