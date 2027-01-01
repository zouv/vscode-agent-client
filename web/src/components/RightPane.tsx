import { useEffect, useMemo, useState } from 'react';
import type { DetailItem, TranscriptEntry, WebFileTreeEntry, WebSessionMeta } from '../types';
import { copyToClipboard } from '../utils/clipboard';
import { formatClock, shortDir } from '../utils/format';
import { renderSafeMarkdown } from '../utils/markdown';
import type { ContextMenuState } from './ContextMenu';
import {
  IconChevronDown,
  IconChevronRight,
  IconClose,
  IconCopy,
  IconFile,
  IconFolder,
  IconRefresh,
  IconStar,
} from './Icons';
import { ToolDetailContent } from './ToolDetailContent';

export type RightPaneMode = 'outline' | 'details' | 'files';

interface RightPaneProps {
  mode: RightPaneMode;
  onModeChange: (mode: RightPaneMode) => void;
  onClose: () => void;
  hideHeader?: boolean;
  session: WebSessionMeta | null;
  entries: TranscriptEntry[];
  activeDetail: DetailItem | null;
  pinnedDetails: DetailItem[];
  onTogglePinDetail: (item: DetailItem) => void;
  onClearActiveDetail: () => void;
  onJumpToEntry: (entryId: string) => void;
  filesByDir: Record<string, WebFileTreeEntry[]>;
  onRequestDir: (path: string) => void;
  onPreviewFile: (path: string) => void;
  onOpenContextMenu?: (menu: ContextMenuState) => void;
  onNotify?: (msg: string) => void;
}

function DetailCard({
  item,
  pinned,
  onTogglePin,
  onPreviewFile,
  onNotify,
}: {
  item: DetailItem;
  pinned: boolean;
  onTogglePin: () => void;
  onPreviewFile: (path: string) => void;
  onNotify?: (msg: string) => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const title = item.kind === 'tool' ? item.tool.title : item.title;
  const renderedHtml = useMemo(
    () => (item.kind === 'message' && item.role === 'assistant' ? renderSafeMarkdown(item.text) : ''),
    [item],
  );

  return (
    <div className="detail-card">
      <div className="detail-card-head">
        <button
          type="button"
          className="detail-card-title-btn"
          onClick={() => setCollapsed(v => !v)}
          title={title}
        >
          {item.kind === 'tool' ? (
            <span className={`tool-dot ${item.tool.status || 'pending'}`} />
          ) : (
            <span className={`tool-badge ${item.role === 'user' ? 'read' : item.role === 'thought' ? 'think' : 'mcp'}`}>
              {item.role === 'user' ? 'USER' : item.role === 'assistant' ? 'AI' : item.role === 'thought' ? 'THINK' : 'INFO'}
            </span>
          )}
          <span className="detail-card-title">{title}</span>
          <span className="compact-card-meta">
            {collapsed ? <IconChevronRight size={13} /> : <IconChevronDown size={13} />}
          </span>
        </button>
        {item.kind === 'message' && (
          <button
            type="button"
            className="icon-btn xs"
            title="复制正文"
            onClick={() => {
              void copyToClipboard(item.text).then(ok => {
                if (ok) { onNotify?.('已复制消息正文'); }
              });
            }}
          >
            <IconCopy size={13} />
          </button>
        )}
        <button
          type="button"
          className={`icon-btn xs ${pinned ? 'pinned-star' : ''}`}
          title={pinned ? '取消固定' : '固定到 Details'}
          onClick={onTogglePin}
        >
          <IconStar size={14} filled={pinned} />
        </button>
      </div>

      {!collapsed && (
        <div className="detail-card-body">
          {item.kind === 'tool' ? (
            <ToolDetailContent tool={item.tool} compact onPreviewFile={onPreviewFile} />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {item.at ? (
                <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>{formatClock(item.at)}</div>
              ) : null}
              {item.role === 'assistant' ? (
                <div className="md-body" style={{ fontSize: 13 }} dangerouslySetInnerHTML={{ __html: renderedHtml }} />
              ) : (
                <div style={{ fontSize: 13, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                  {item.text}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function FileTreeBranch({
  dirPath,
  depth,
  filesByDir,
  expanded,
  onToggleDir,
  onPreviewFile,
}: {
  dirPath: string;
  depth: number;
  filesByDir: Record<string, WebFileTreeEntry[]>;
  expanded: Set<string>;
  onToggleDir: (path: string) => void;
  onPreviewFile: (path: string) => void;
}) {
  const items = filesByDir[dirPath];
  if (!items) {
    return <div className="notice-line" style={{ paddingLeft: 12 + depth * 14 }}>加载中…</div>;
  }
  if (items.length === 0) {
    return <div className="notice-line" style={{ paddingLeft: 12 + depth * 14 }}>空目录</div>;
  }
  return (
    <>
      {items.map(item => {
        const isDir = item.kind === 'directory';
        const isOpen = isDir && expanded.has(item.path);
        return (
          <div key={item.path}>
            <button
              type="button"
              className="tree-row"
              style={{ paddingLeft: 10 + depth * 14 }}
              title={item.path}
              onClick={() => (isDir ? onToggleDir(item.path) : onPreviewFile(item.path))}
            >
              <span className="tree-icon">
                {isDir
                  ? (isOpen ? <IconChevronDown size={12} /> : <IconChevronRight size={12} />)
                  : <IconFile size={12} />}
              </span>
              {isDir && <IconFolder size={13} className="tree-folder-icon" />}
              <span className="tree-name">{item.name}</span>
            </button>
            {isOpen && (
              <FileTreeBranch
                dirPath={item.path}
                depth={depth + 1}
                filesByDir={filesByDir}
                expanded={expanded}
                onToggleDir={onToggleDir}
                onPreviewFile={onPreviewFile}
              />
            )}
          </div>
        );
      })}
    </>
  );
}

export function RightPane({
  mode,
  onModeChange,
  onClose,
  hideHeader,
  session,
  entries,
  activeDetail,
  pinnedDetails,
  onTogglePinDetail,
  onClearActiveDetail,
  onJumpToEntry,
  filesByDir,
  onRequestDir,
  onPreviewFile,
  onOpenContextMenu,
  onNotify,
}: RightPaneProps) {
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set());

  const rootCwd = session?.cwd ?? '';

  useEffect(() => {
    setExpandedDirs(new Set());
  }, [rootCwd]);

  useEffect(() => {
    if (mode === 'files' && rootCwd && !filesByDir[rootCwd]) {
      onRequestDir(rootCwd);
    }
  }, [mode, rootCwd, filesByDir, onRequestDir]);

  const outlineItems = useMemo(() => {
    const out: Array<{ id: string; kind: 'user' | 'assistant'; text: string; rawText: string; index: number }> = [];
    let turn = 0;
    for (const entry of entries) {
      if (entry.kind === 'user') {
        turn += 1;
        out.push({
          id: entry.id,
          kind: 'user',
          text: entry.text.replace(/\s+/g, ' ').trim() || '(图片消息)',
          rawText: entry.text,
          index: turn,
        });
      } else if (entry.kind === 'assistant' && entry.text.trim()) {
        out.push({
          id: entry.id,
          kind: 'assistant',
          text: entry.text.replace(/\s+/g, ' ').trim(),
          rawText: entry.text,
          index: turn,
        });
      }
    }
    return out;
  }, [entries]);

  const pinnedIds = useMemo(() => new Set(pinnedDetails.map(d => d.id)), [pinnedDetails]);
  const showActive = activeDetail && !pinnedIds.has(activeDetail.id);

  const toggleDir = (path: string) => {
    setExpandedDirs(prev => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
        if (!filesByDir[path]) { onRequestDir(path); }
      }
      return next;
    });
  };

  return (
    <aside className="right-pane">
      {!hideHeader && (
        <div className="right-pane-head">
          <div className="right-pane-tabs">
            <button
              type="button"
              className={`rp-tab ${mode === 'outline' ? 'active' : ''}`}
              onClick={() => onModeChange('outline')}
            >
              Outline
            </button>
            <button
              type="button"
              className={`rp-tab ${mode === 'details' ? 'active' : ''}`}
              onClick={() => onModeChange('details')}
            >
              Details{pinnedDetails.length > 0 ? ` (${pinnedDetails.length})` : ''}
            </button>
            <button
              type="button"
              className={`rp-tab ${mode === 'files' ? 'active' : ''}`}
              onClick={() => onModeChange('files')}
              title="Files (F7)"
            >
              Files
            </button>
          </div>
          <button type="button" className="icon-btn sm" title="收起右侧栏" onClick={onClose}>
            <IconClose size={15} />
          </button>
        </div>
      )}

      <div className="right-pane-body">
        {mode === 'outline' && (
          outlineItems.length === 0 ? (
            <div className="notice-line" style={{ padding: '24px 8px' }}>
              {session ? '当前会话暂无大纲条目' : '请先在左侧选择一个会话'}
            </div>
          ) : (
            <div className="outline-list">
              {outlineItems.map(item => (
                <button
                  key={item.id}
                  type="button"
                  className={`outline-row ${item.kind}`}
                  onClick={() => onJumpToEntry(item.id)}
                  onContextMenu={e => {
                    if (!onOpenContextMenu) { return; }
                    e.preventDefault();
                    onOpenContextMenu({
                      x: e.clientX,
                      y: e.clientY,
                      items: [
                        {
                          label: 'Copy message',
                          disabled: !item.rawText,
                          onSelect: () => {
                            void copyToClipboard(item.rawText).then(ok => {
                              if (ok) { onNotify?.('已复制消息正文'); }
                            });
                          },
                        },
                      ],
                    });
                  }}
                  title={item.text}
                >
                  <span className="outline-badge">{item.kind === 'user' ? `#${item.index}` : 'AI'}</span>
                  <span className="outline-text">{item.text}</span>
                </button>
              ))}
            </div>
          )
        )}

        {mode === 'details' && (
          <div className="details-list">
            {!showActive && pinnedDetails.length === 0 ? (
              <div className="notice-line" style={{ padding: '24px 8px' }}>
                点击工具卡片，或在任意消息上右键选择「Open in Details」，即可在此查看完整内容并点星标固定对比。
              </div>
            ) : (
              <>
                {showActive && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div className="details-sec-head">
                      <span>当前检视</span>
                      <button type="button" className="mini-link" onClick={onClearActiveDetail}>清空</button>
                    </div>
                    <DetailCard
                      item={activeDetail}
                      pinned={false}
                      onTogglePin={() => onTogglePinDetail(activeDetail)}
                      onPreviewFile={onPreviewFile}
                      onNotify={onNotify}
                    />
                  </div>
                )}

                {pinnedDetails.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div className="details-sec-head">
                      <span>已固定 ({pinnedDetails.length})</span>
                    </div>
                    {pinnedDetails.map(d => (
                      <DetailCard
                        key={d.id}
                        item={d}
                        pinned
                        onTogglePin={() => onTogglePinDetail(d)}
                        onPreviewFile={onPreviewFile}
                        onNotify={onNotify}
                      />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {mode === 'files' && (
          <div className="files-tree-wrap">
            {!rootCwd ? (
              <div className="notice-line" style={{ padding: '24px 8px' }}>
                请先打开一个会话以浏览其工作目录文件
              </div>
            ) : (
              <>
                <div className="files-root-head">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }} title={rootCwd}>
                    <IconFolder size={14} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {shortDir(rootCwd) || rootCwd}
                    </span>
                  </span>
                  <button type="button" className="icon-btn xs" title="刷新目录" onClick={() => onRequestDir(rootCwd)}>
                    <IconRefresh size={13} />
                  </button>
                </div>
                <div className="files-root-path" title={rootCwd}>{rootCwd}</div>
                <div className="tree-scroll">
                  <FileTreeBranch
                    dirPath={rootCwd}
                    depth={0}
                    filesByDir={filesByDir}
                    expanded={expandedDirs}
                    onToggleDir={toggleDir}
                    onPreviewFile={onPreviewFile}
                  />
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
