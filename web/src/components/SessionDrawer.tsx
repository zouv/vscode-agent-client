import { useMemo, useState } from 'react';
import type { AgentKind, WebSessionItem } from '../types';
import { relativeTime, shortDir } from '../utils/format';

interface SessionDrawerProps {
  open: boolean;
  sessions: WebSessionItem[];
  activeSessionId: string | null;
  mode: 'full' | 'readonly';
  onClose: () => void;
  onSelect: (item: WebSessionItem) => void;
  onRefresh: () => void;
  onNewSession: () => void;
  onLogout: () => void;
}

function dirKey(cwd: string): string {
  const trimmed = cwd.trim().replace(/[\\/]+$/, '').replace(/\\/g, '/');
  return /^[a-zA-Z]:/.test(trimmed) ? trimmed.toLowerCase() : trimmed;
}

interface DirOption {
  key: string;
  name: string;
  path: string;
  count: number;
  latestAt: string;
}

export function SessionDrawer({
  open,
  sessions,
  activeSessionId,
  mode,
  onClose,
  onSelect,
  onRefresh,
  onNewSession,
  onLogout,
}: SessionDrawerProps) {
  const [filter, setFilter] = useState<'all' | AgentKind>('all');
  const [selectedDir, setSelectedDir] = useState<string>('');
  const [dirMenuOpen, setDirMenuOpen] = useState(false);
  const [query, setQuery] = useState('');

  const dirOptions = useMemo<DirOption[]>(() => {
    const map = new Map<string, DirOption>();
    for (const item of sessions) {
      if (filter !== 'all' && item.agentKind !== filter) { continue; }
      if (!item.cwd) { continue; }
      const key = dirKey(item.cwd);
      const prev = map.get(key);
      if (prev) {
        prev.count += 1;
        if (item.updatedAt > prev.latestAt) {
          prev.latestAt = item.updatedAt;
          prev.path = item.cwd;
        }
      } else {
        map.set(key, {
          key,
          name: shortDir(item.cwd) || item.cwd,
          path: item.cwd,
          count: 1,
          latestAt: item.updatedAt,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.latestAt.localeCompare(a.latestAt));
  }, [sessions, filter]);

  const activeDirOption = useMemo(
    () => (selectedDir ? dirOptions.find(d => d.key === selectedDir) ?? null : null),
    [dirOptions, selectedDir],
  );

  const agentFilteredTotal = useMemo(
    () => sessions.filter(item => filter === 'all' || item.agentKind === filter).length,
    [sessions, filter],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sessions.filter(item => {
      if (filter !== 'all' && item.agentKind !== filter) { return false; }
      if (activeDirOption && dirKey(item.cwd) !== activeDirOption.key) { return false; }
      if (!q) { return true; }
      return (
        item.title.toLowerCase().includes(q)
        || item.cwd.toLowerCase().includes(q)
        || item.agentName.toLowerCase().includes(q)
      );
    });
  }, [sessions, filter, activeDirOption, query]);

  if (!open) { return null; }

  return (
    <div className="backdrop" onClick={() => { setDirMenuOpen(false); onClose(); }}>
      <aside className="drawer" onClick={e => e.stopPropagation()}>
        <div className="drawer-head">
          <div className="drawer-top-row">
            <strong>会话列表 ({filtered.length})</strong>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="btn sm" onClick={onRefresh}>刷新</button>
              <button type="button" className="btn sm" onClick={onClose}>✕</button>
            </div>
          </div>

          <div className="seg-row">
            <button type="button" className={`seg-btn ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>
              全部
            </button>
            <button type="button" className={`seg-btn ${filter === 'claude' ? 'active' : ''}`} onClick={() => setFilter('claude')}>
              Claude
            </button>
            <button type="button" className={`seg-btn ${filter === 'codex' ? 'active' : ''}`} onClick={() => setFilter('codex')}>
              Codex
            </button>
          </div>

          <div className="dir-dropdown">
            <button
              type="button"
              className={`dir-trigger ${activeDirOption ? 'active' : ''}`}
              onClick={() => setDirMenuOpen(v => !v)}
            >
              <div className="dir-trigger-text">
                <span className="dir-trigger-name">
                  {activeDirOption ? `📁 ${activeDirOption.name}` : `📁 全部目录 (${agentFilteredTotal})`}
                </span>
                {activeDirOption && (
                  <span className="dir-trigger-path">{activeDirOption.path}</span>
                )}
              </div>
              <span style={{ fontSize: 12, color: 'var(--text-dim)', flexShrink: 0 }}>
                {dirMenuOpen ? '▴' : '▾'}
              </span>
            </button>

            {dirMenuOpen && (
              <div className="dir-menu">
                <button
                  type="button"
                  className={`dir-option ${!activeDirOption ? 'selected' : ''}`}
                  onClick={() => {
                    setSelectedDir('');
                    setDirMenuOpen(false);
                  }}
                >
                  <div className="dir-option-top">
                    <span className="dir-option-name">全部目录</span>
                    <span className="dir-option-count">{agentFilteredTotal}</span>
                  </div>
                  <div className="dir-option-path">显示所有工作目录的会话</div>
                </button>

                {dirOptions.map(dir => (
                  <button
                    key={dir.key}
                    type="button"
                    className={`dir-option ${activeDirOption?.key === dir.key ? 'selected' : ''}`}
                    onClick={() => {
                      setSelectedDir(dir.key);
                      setDirMenuOpen(false);
                    }}
                  >
                    <div className="dir-option-top">
                      <span className="dir-option-name">{dir.name}</span>
                      <span className="dir-option-count">{dir.count}</span>
                    </div>
                    <div className="dir-option-path">{dir.path}</div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <input
            className="input"
            style={{ padding: '7px 10px', fontSize: 13 }}
            placeholder="搜索标题或目录…"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
        </div>

        <div className="drawer-list" onClick={() => dirMenuOpen && setDirMenuOpen(false)}>
          {filtered.length === 0 ? (
            <div className="notice-line" style={{ padding: '24px 12px' }}>
              暂无匹配的会话
            </div>
          ) : (
            filtered.map(item => (
              <button
                key={item.sessionId}
                type="button"
                className={`sess-row ${item.sessionId === activeSessionId ? 'active' : ''}`}
                onClick={() => {
                  setDirMenuOpen(false);
                  onSelect(item);
                  onClose();
                }}
              >
                <div className="sess-row-title">
                  <span className={`agent-dot ${item.agentKind}`} />
                  <span>{item.title}</span>
                </div>
                <div className="sess-row-meta">
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {shortDir(item.cwd) || item.cwd}
                    {item.providerName ? ` · ${item.providerName}` : ''}
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                    {item.running && <span className="tag running">运行中</span>}
                    {!item.running && item.pcActive && <span className="tag pc">PC 活跃</span>}
                    <span>{relativeTime(item.updatedAt)}</span>
                  </span>
                </div>
              </button>
            ))
          )}
        </div>

        <div className="drawer-foot">
          {mode === 'full' && (
            <button
              type="button"
              className="btn primary"
              style={{ flex: 1 }}
              onClick={() => {
                setDirMenuOpen(false);
                onClose();
                onNewSession();
              }}
            >
              + 新建对话
            </button>
          )}
          <button type="button" className="btn" onClick={onLogout}>退出</button>
        </div>
      </aside>
    </div>
  );
}
