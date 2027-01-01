import type { AgentKind } from '../types';
import { IconClose, IconPlus } from './Icons';

export interface OpenTabItem {
  sessionId: string;
  title: string;
  cwd: string;
  agentKind: AgentKind;
  running: boolean;
  unread: boolean;
  hasPending: boolean;
}

interface TabStripProps {
  tabs: OpenTabItem[];
  activeSessionId: string | null;
  mode: 'full' | 'readonly';
  onSelect: (sessionId: string) => void;
  onCloseTab: (sessionId: string) => void;
  onNewSession: () => void;
  onTabContextMenu?: (e: React.MouseEvent, tab: OpenTabItem) => void;
}

export function TabStrip({
  tabs,
  activeSessionId,
  mode,
  onSelect,
  onCloseTab,
  onNewSession,
  onTabContextMenu,
}: TabStripProps) {
  return (
    <div className="tab-strip-scroll">
      {tabs.map(tab => {
        const active = tab.sessionId === activeSessionId;
        return (
          <div
            key={tab.sessionId}
            className={`tab-pill ${active ? 'active' : ''}`}
            title={tab.title}
            onClick={() => onSelect(tab.sessionId)}
            onContextMenu={e => onTabContextMenu?.(e, tab)}
            onAuxClick={e => {
              if (e.button === 1) {
                e.preventDefault();
                onCloseTab(tab.sessionId);
              }
            }}
          >
            <span className={`agent-dot ${tab.agentKind}`} />
            <span className="tab-pill-title">{tab.title}</span>
            {tab.hasPending && <span className="tab-dot warn" title="有待处理审批" />}
            {!tab.hasPending && tab.running && <span className="tab-dot run" title="运行中" />}
            {!tab.hasPending && !tab.running && tab.unread && !active && <span className="tab-dot unread" title="有新回复" />}
            <button
              type="button"
              className="tab-pill-close"
              aria-label={`关闭 ${tab.title}`}
              onClick={e => {
                e.stopPropagation();
                onCloseTab(tab.sessionId);
              }}
            >
              <IconClose size={12} />
            </button>
          </div>
        );
      })}
      {mode === 'full' && (
        <button type="button" className="tab-add-btn" title="新建对话" onClick={onNewSession}>
          <IconPlus size={14} />
        </button>
      )}
    </div>
  );
}
