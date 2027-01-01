import { useEffect, useMemo, useRef, useState } from 'react';
import type { AgentKind, WebSessionItem } from '../types';
import { relativeTime, shortDir } from '../utils/format';
import {
  IconChevronDown,
  IconClose,
  IconFolder,
  IconLogout,
  IconPlus,
  IconRefresh,
} from './Icons';

export interface SessionListProps {
  sessions: WebSessionItem[];
  activeSessionId: string | null;
  mode: 'full' | 'readonly';
  variant: 'drawer' | 'sidebar';
  onClose?: () => void;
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

export function SessionListPanel({
  sessions,
  activeSessionId,
  mode,
  variant,
  onClose,
  onSelect,
  onRefresh,
  onNewSession,
  onLogout,
}: SessionListProps) {
  const [filter, setFilter] = useState<'all' | AgentKind>('all');
  const [selectedDir, setSelectedDir] = useState<string>('');
  const [dirMenuOpen, setDirMenuOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [logoutConfirm, setLogoutConfirm] = useState(false);
  const dirDropRef = useRef<HTMLDivElement | null>(null);

  // Close dir dropdown on Esc or outside click
  useEffect(() => {
    if (!dirMenuOpen) { return; }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setDirMenuOpen(false);
      }
    };
    const onClickOutside = (e: MouseEvent) => {
      if (dirDropRef.current && !dirDropRef.current.contains(e.target as Node)) {
        setDirMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onClickOutside);
    };
  }, [dirMenuOpen]);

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
    return Array.from(map.values()).sort((a, b) => {
      const byName = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      return byName !== 0 ? byName : a.path.localeCompare(b.path);
    });
  }, [sessions, filter]);

  // Clear stale selectedDir if switching agent filter leaves it absent
  useEffect(() => {
    if (selectedDir && !dirOptions.some(d => d.key === selectedDir)) {
      setSelectedDir('');
    }
  }, [selectedDir, dirOptions]);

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

  return (
    <aside className={variant === 'sidebar' ? 'desktop-sidebar' : 'drawer'} onClick={e => e.stopPropagation()}>
      <div className="drawer-head">
        <div className="drawer-top-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <img src="/icon.svg" alt="VAC" style={{ width: 19, height: 19, borderRadius: 5 }} />
            <strong>会话 ({filtered.length})</strong>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            {variant === 'sidebar' && mode === 'full' && (
              <button
                type="button"
                className="icon-btn sm"
                title="新建对话"
                onClick={onNewSession}
              >
                <IconPlus size={15} />
              </button>
            )}
            <button type="button" className="icon-btn sm" title="刷新会话列表" onClick={onRefresh}>
              <IconRefresh size={14} />
            </button>
            {onClose && (
              <button type="button" className="icon-btn sm" title="关闭" onClick={onClose}>
                <IconClose size={15} />
              </button>
            )}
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

        <div className="dir-dropdown" ref={dirDropRef}>
          <button
            type="button"
            className={`dir-trigger ${activeDirOption ? 'active' : ''}`}
            onClick={() => setDirMenuOpen(v => !v)}
          >
            <IconFolder size={14} style={{ flexShrink: 0, color: 'var(--text-dim)' }} />
            <div className="dir-trigger-text">
              <span className="dir-trigger-name">
                {activeDirOption ? activeDirOption.name : `全部目录 (${agentFilteredTotal})`}
              </span>
              {activeDirOption && (
                <span className="dir-trigger-path">{activeDirOption.path}</span>
              )}
            </div>
            <IconChevronDown
              size={14}
              style={{
                flexShrink: 0,
                color: 'var(--text-dim)',
                transform: dirMenuOpen ? 'rotate(180deg)' : undefined,
                transition: 'transform 0.15s',
              }}
            />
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

        <div className="input-with-action">
          <input
            className="input"
            style={{ padding: '7px 28px 7px 10px', fontSize: 13 }}
            placeholder="搜索标题或目录…"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="input-action-btn"
              aria-label="清空搜索"
              onClick={() => setQuery('')}
            >
              <IconClose size={13} />
            </button>
          )}
        </div>
      </div>

      <div className="drawer-list">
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
                if (variant === 'drawer') { onClose?.(); }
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
        {logoutConfirm ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: 6, fontSize: 12.5 }}>
            <span>确认退出登录？</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="btn sm danger" onClick={onLogout}>退出</button>
              <button type="button" className="btn sm" onClick={() => setLogoutConfirm(false)}>取消</button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="logout-ghost-btn"
            onClick={() => setLogoutConfirm(true)}
          >
            <IconLogout size={14} />
            <span>退出登录</span>
          </button>
        )}
      </div>
    </aside>
  );
}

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

export function SessionDrawer(props: SessionDrawerProps) {
  if (!props.open) { return null; }
  return (
    <div className="backdrop" onClick={props.onClose}>
      <SessionListPanel {...props} variant="drawer" />
    </div>
  );
}
