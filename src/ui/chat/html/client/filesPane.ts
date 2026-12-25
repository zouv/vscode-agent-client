// [CUSTOM- 右栏 Files 模式：当前会话/草稿所选目录的懒加载文件树。
//
// 每个目录只在该节点第一次展开时向宿主请求一次 listFiles，响应按 requestId 对账；
// 切换当前目录会清空旧树。文件单击走 openFile，右键菜单由 contextMenu.ts 统一提供。
//
// 注意：本文件是嵌在模板字符串里的客户端代码，**每个反斜杠都要写成 `\\`**，禁用反引号。
export const filesPaneClient = `
(function (NS) {
  'use strict';

  var root = null;
  var listEl = null;
  var pathEl = null;
  var refreshBtn = null;
  var currentRoot = null;
  var requestSeq = 0;
  var pending = {};
  var entriesByPath = {};
  var loadingByPath = {};
  var errorByPath = {};
  var expanded = {};

  function selectedRoot() {
    if (!NS.tabs || !NS.tabs.currentCwd) { return null; }
    var cwd = NS.tabs.currentCwd();
    return typeof cwd === 'string' && cwd ? cwd : null;
  }

  function requestPath(path, force) {
    if (!path) { return; }
    if (!force && (loadingByPath[path] || entriesByPath[path])) { return; }
    var id = 'files-' + (++requestSeq);
    pending[id] = path;
    loadingByPath[path] = true;
    delete errorByPath[path];
    if (force) { delete entriesByPath[path]; }
    render();
    NS.bridge.post({ type: 'listFiles', path: path, requestId: id });
  }

  function refresh(force) {
    var nextRoot = selectedRoot();
    if (pathEl) {
      pathEl.textContent = nextRoot || '';
      pathEl.title = nextRoot || '';
    }
    if (!nextRoot) {
      currentRoot = null;
      pending = {};
      entriesByPath = {};
      loadingByPath = {};
      errorByPath = {};
      expanded = {};
      render();
      return;
    }
    if (nextRoot !== currentRoot || force) {
      currentRoot = nextRoot;
      pending = {};
      entriesByPath = {};
      loadingByPath = {};
      errorByPath = {};
      expanded = {};
      requestPath(nextRoot, true);
      return;
    }
    render();
  }

  function onListed(message) {
    var id = message && message.requestId ? String(message.requestId) : '';
    var path = id ? pending[id] : '';
    if (!path) { return; }
    delete pending[id];
    loadingByPath[path] = false;
    if (message && message.error) {
      errorByPath[path] = String(message.error);
      delete entriesByPath[path];
    } else {
      entriesByPath[path] = Array.isArray(message && message.entries) ? message.entries : [];
      delete errorByPath[path];
    }
    render();
  }

  function openFile(path) {
    if (!path) { return; }
    var message = { type: 'openFile', path: path };
    if (NS.bridge.postForSession) { NS.bridge.postForSession(message); }
    else { NS.bridge.post(message); }
  }

  function toggleDir(entry) {
    var path = entry && entry.path;
    if (!path) { return; }
    if (expanded[path]) {
      expanded[path] = false;
      render();
      return;
    }
    expanded[path] = true;
    if (!entriesByPath[path] && !loadingByPath[path]) {
      requestPath(path, false);
    } else {
      render();
    }
  }

  function renderNode(container, entry, depth) {
    var isDir = entry && entry.kind === 'directory';
    var path = entry && entry.path ? String(entry.path) : '';
    var row = NS.dom.el('button', 'filetree-row ' + (isDir ? 'is-dir' : 'is-file'));
    row.type = 'button';
    row.setAttribute('data-tree-path', path);
    row.setAttribute('data-tree-kind', isDir ? 'directory' : 'file');
    row.title = path;
    if (row.style) { row.style.paddingLeft = (6 + depth * 14) + 'px'; }
    var caret = NS.dom.el('span', 'filetree-caret', isDir
      ? (expanded[path] ? '\\u25be' : '\\u25b8') : '');
    row.appendChild(caret);
    var icon = NS.icons && NS.icons.icon
      ? NS.icons.icon(isDir ? 'folder' : 'file', 'filetree-icon') : null;
    if (icon) { row.appendChild(icon); }
    row.appendChild(NS.dom.el('span', 'filetree-label', entry.name || path));
    if (isDir) { row.setAttribute('aria-expanded', expanded[path] ? 'true' : 'false'); }
    row.addEventListener('click', function (event) {
      if (event && event.preventDefault) { event.preventDefault(); }
      if (event && event.stopPropagation) { event.stopPropagation(); }
      if (isDir) { toggleDir(entry); } else { openFile(path); }
    });
    container.appendChild(row);
    if (!isDir || !expanded[path]) { return; }
    var childrenBox = NS.dom.el('div', 'filetree-children');
    container.appendChild(childrenBox);
    if (loadingByPath[path] && !entriesByPath[path]) {
      childrenBox.appendChild(NS.dom.el('div', 'files-empty', 'Loading\\u2026'));
      return;
    }
    if (errorByPath[path]) {
      childrenBox.appendChild(NS.dom.el('div', 'files-empty', errorByPath[path]));
      return;
    }
    var children = entriesByPath[path] || [];
    if (children.length === 0) {
      childrenBox.appendChild(NS.dom.el('div', 'files-empty', 'Empty directory'));
      return;
    }
    for (var i = 0; i < children.length; i++) {
      renderNode(childrenBox, children[i], depth + 1);
    }
  }

  function render() {
    if (!listEl) { return; }
    NS.dom.clear(listEl);
    if (!currentRoot) {
      listEl.appendChild(NS.dom.el('div', 'files-empty', 'No directory selected'));
      return;
    }
    if (loadingByPath[currentRoot] && !entriesByPath[currentRoot]) {
      listEl.appendChild(NS.dom.el('div', 'files-empty', 'Loading\\u2026'));
      return;
    }
    if (errorByPath[currentRoot]) {
      listEl.appendChild(NS.dom.el('div', 'files-empty', errorByPath[currentRoot]));
      return;
    }
    var entries = entriesByPath[currentRoot];
    if (!entries) {
      listEl.appendChild(NS.dom.el('div', 'files-empty', 'Loading\\u2026'));
      return;
    }
    if (entries.length === 0) {
      listEl.appendChild(NS.dom.el('div', 'files-empty', 'Empty directory'));
      return;
    }
    for (var i = 0; i < entries.length; i++) {
      renderNode(listEl, entries[i], 0);
    }
  }

  function setFocus() {
    refresh(false);
  }

  function onPaneChanged(pane) {
    if (pane === 'files') { refresh(false); }
  }

  function init() {
    root = NS.dom.qs('filesPane');
    if (!root) { return; }
    listEl = root.querySelector('.files-pane-body');
    pathEl = root.querySelector('.files-pane-path');
    refreshBtn = NS.dom.qs('filesRefresh');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', function (event) {
        if (event && event.preventDefault) { event.preventDefault(); }
        if (event && event.stopPropagation) { event.stopPropagation(); }
        refresh(true);
      });
    }
    render();
  }

  NS.filesPane = {
    init: init,
    setFocus: setFocus,
    onPaneChanged: onPaneChanged,
    onListed: onListed,
    refresh: refresh
  };
})(window.__vac = window.__vac || {});
`;
