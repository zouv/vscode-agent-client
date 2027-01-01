import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type {
  DetailItem,
  ElicitationState,
  PermissionState,
  TranscriptEntry,
  WebSessionItem,
  WebSessionMeta,
  WebToolView,
} from '../types';
import { copyToClipboard } from '../utils/clipboard';
import { classifyToolBadge, formatClock, formatDuration, relativeTime, shortDir } from '../utils/format';
import { renderSafeMarkdown } from '../utils/markdown';
import type { ContextMenuEntry, ContextMenuState } from './ContextMenu';
import { IconArrowDown, IconArrowUp, IconChevronDown, IconChevronRight, IconCopy } from './Icons';

interface MessageListProps {
  session: WebSessionMeta | null;
  entries: TranscriptEntry[];
  tools: Record<string, WebToolView>;
  loading: boolean;
  recentSessions: WebSessionItem[];
  mode: 'full' | 'readonly';
  isDesktop: boolean;
  sidebarVisible: boolean;
  isSideView?: boolean;
  selectedToolId?: string | null;
  jumpTarget?: { entryId: string; seq: number } | null;
  findMatchIds?: Set<string>;
  findActiveEntryId?: string | null;
  onOpenSession: (item: WebSessionItem) => void;
  onNewSession: () => void;
  onInspectDetail: (item: DetailItem) => void;
  onPreviewFile: (path: string) => void;
  onPreviewImage: (src: string, name?: string) => void;
  onAnswerPermission: (promptId: string, optionId?: string) => void;
  onSubmitElicitation: (promptId: string, action: 'accept' | 'decline' | 'cancel', content?: Record<string, unknown>) => void;
  onRewind: (entryId: string) => void;
  onOpenSide?: (selectedText?: string) => void;
  onOpenContextMenu?: (menu: ContextMenuState) => void;
  onNotify?: (msg: string) => void;
}

const MarkdownBlock = memo(function MarkdownBlock({
  text,
  streaming,
  at,
  onNotify,
}: {
  text: string;
  streaming?: boolean;
  at: number;
  onNotify?: (msg: string) => void;
}) {
  const html = useMemo(() => renderSafeMarkdown(text), [text]);
  const [copied, setCopied] = useState(false);

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target || target.dataset.copyCode !== '1') { return; }
    const wrap = target.closest('.md-code-wrap');
    const code = wrap?.querySelector('pre code')?.textContent ?? '';
    void copyToClipboard(code).then(ok => {
      if (!ok) { return; }
      target.textContent = 'Copied';
      onNotify?.('已复制代码');
      window.setTimeout(() => { target.textContent = 'Copy'; }, 1200);
    });
  };

  const handleCopyAll = () => {
    void copyToClipboard(text).then(ok => {
      if (!ok) { return; }
      setCopied(true);
      onNotify?.('已复制 Markdown');
      window.setTimeout(() => setCopied(false), 1300);
    });
  };

  const clock = formatClock(at);

  return (
    <div className="assistant-wrap">
      <div
        className={`msg-assistant md-body ${streaming ? 'streaming' : ''}`}
        onClick={handleClick}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {!streaming && text.trim() && (
        <div className="msg-foot-actions">
          {clock && <span className="msg-time">{clock}</span>}
          <button type="button" className="mini-link" onClick={handleCopyAll}>
            <IconCopy size={11} style={{ marginRight: 4, verticalAlign: -1 }} />
            {copied ? '已复制' : '复制 Markdown'}
          </button>
        </div>
      )}
    </div>
  );
});

const ThoughtCard = memo(function ThoughtCard({
  text,
  streaming,
  elapsedMs,
  at,
  forceExpand,
}: {
  text: string;
  streaming: boolean;
  elapsedMs?: number;
  at: number;
  forceExpand?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (forceExpand) { setExpanded(true); }
  }, [forceExpand]);

  const clock = formatClock(at);
  return (
    <div className="compact-card thought-card">
      <button type="button" className="compact-card-head" onClick={() => setExpanded(v => !v)}>
        <span className={`tool-dot ${streaming ? 'in_progress' : 'completed'}`} />
        <span className="tool-badge think">THINK</span>
        <span className="compact-card-title">
          {streaming ? '正在思考…' : '思考过程'}
        </span>
        <span className="compact-card-meta">
          {elapsedMs ? formatDuration(elapsedMs) : ''}{clock ? ` · ${clock}` : ''}
          {expanded ? <IconChevronDown size={13} /> : <IconChevronRight size={13} />}
        </span>
      </button>
      {expanded && <div className="compact-card-body">{text}</div>}
    </div>
  );
});

const ToolRow = memo(function ToolRow({
  entryId,
  toolCallId,
  tool,
  at,
  selected,
  onInspect,
}: {
  entryId: string;
  toolCallId: string;
  tool: WebToolView | undefined;
  at: number;
  selected: boolean;
  onInspect: (tool: WebToolView) => void;
}) {
  const badge = classifyToolBadge(tool, toolCallId);
  const clock = formatClock(at);
  return (
    <div data-entry-id={entryId} className={`compact-card ${selected ? 'selected' : ''}`}>
      <button
        type="button"
        className="compact-card-head"
        onClick={() => tool && onInspect(tool)}
      >
        <span className={`tool-dot ${tool?.status || 'pending'}`} />
        <span className={`tool-badge ${badge.tone}`}>{badge.label}</span>
        <span className="compact-card-title">{badge.cleanTitle}</span>
        <span className="compact-card-meta">
          {tool?.elapsedMs !== undefined ? formatDuration(tool.elapsedMs) : (tool?.status || '')}
          {clock ? ` · ${clock}` : ''}
          <IconChevronRight size={13} />
        </span>
      </button>
    </div>
  );
});

const UserBubble = memo(function UserBubble({
  entry,
  canRewind,
  onPreviewFile,
  onPreviewImage,
  onRewind,
}: {
  entry: Extract<TranscriptEntry, { kind: 'user' }>;
  canRewind: boolean;
  onPreviewFile: (path: string) => void;
  onPreviewImage: (src: string, name?: string) => void;
  onRewind: (entryId: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [rewindAsk, setRewindAsk] = useState(false);
  const isLong = entry.text.length > 600 || entry.text.split('\n').length > 10;
  const clock = formatClock(entry.at);

  return (
    <div data-entry-id={entry.id} className="msg-user">
      {entry.attachments && entry.attachments.length > 0 && (
        <div className="msg-user-imgs">
          {entry.attachments.map((att, idx) =>
            att.type === 'image' && att.dataUri
              ? (
                <button
                  key={idx}
                  type="button"
                  className="img-zoom-btn"
                  title="点击放大查看"
                  onClick={() => onPreviewImage(att.dataUri!, att.name)}
                >
                  <img src={att.dataUri} alt={att.name || 'image'} />
                </button>
              )
              : att.path
                ? <button key={idx} type="button" className="mini-link" onClick={() => onPreviewFile(att.path!)}>{att.name || att.path}</button>
                : null,
          )}
        </div>
      )}
      <div className={`msg-user-text ${isLong && !expanded ? 'clamped' : ''}`}>
        {entry.text}
      </div>
      <div className="msg-user-foot">
        {clock && <span className="msg-time">{clock}</span>}
        {isLong && (
          <button type="button" className="mini-link" onClick={() => setExpanded(v => !v)}>
            {expanded ? '收起' : '展开全文'}
          </button>
        )}
        {canRewind && !rewindAsk && (
          <button type="button" className="mini-link" onClick={() => setRewindAsk(true)}>
            撤回到此处
          </button>
        )}
        {canRewind && rewindAsk && (
          <span className="inline-confirm">
            <button
              type="button"
              className="mini-link danger-link"
              onClick={() => {
                setRewindAsk(false);
                onRewind(entry.id);
              }}
            >
              确认撤回
            </button>
            <button type="button" className="mini-link" onClick={() => setRewindAsk(false)}>
              取消
            </button>
          </span>
        )}
      </div>
    </div>
  );
});

function PermissionCard({
  permission,
  readonly,
  onAnswer,
}: {
  permission: PermissionState;
  readonly: boolean;
  onAnswer: (promptId: string, optionId?: string) => void;
}) {
  const settled = permission.status !== 'pending';
  return (
    <div className={`perm-card ${settled ? 'settled' : ''}`}>
      <div style={{ fontWeight: 600, fontSize: 13.5 }}>
        {settled ? '权限已处理' : '需要权限批准'} · {permission.title}
      </div>
      {settled ? (
        <div style={{ fontSize: 12.5, color: 'var(--text-dim)' }}>
          状态：{permission.status === 'selected'
            ? (permission.options.find(o => o.optionId === permission.selectedOptionId)?.name || permission.selectedOptionId)
            : permission.status}
        </div>
      ) : (
        <div className="perm-actions">
          {permission.options.map(opt => (
            <button
              key={opt.optionId}
              type="button"
              disabled={readonly}
              className={`btn sm ${opt.kind.startsWith('allow') ? 'primary' : opt.kind.startsWith('reject') ? 'danger' : ''}`}
              onClick={() => onAnswer(permission.promptId, opt.optionId)}
            >
              {opt.name}
            </button>
          ))}
          <button
            type="button"
            disabled={readonly}
            className="btn sm"
            onClick={() => onAnswer(permission.promptId, undefined)}
          >
            取消
          </button>
        </div>
      )}
    </div>
  );
}

function ElicitationCard({
  elicitation,
  readonly,
  onSubmit,
}: {
  elicitation: ElicitationState;
  readonly: boolean;
  onSubmit: (promptId: string, action: 'accept' | 'decline' | 'cancel', content?: Record<string, unknown>) => void;
}) {
  const [values, setValues] = useState<Record<string, unknown>>({});
  const settled = elicitation.status !== 'pending';

  const handleAccept = () => {
    const normalized: Record<string, unknown> = {};
    for (const field of elicitation.fields) {
      const v = values[field.name];
      if (v === undefined || v === '') { continue; }
      if (field.kind === 'number') {
        const n = Number(v);
        if (Number.isFinite(n)) { normalized[field.name] = n; }
      } else {
        normalized[field.name] = v;
      }
    }
    onSubmit(elicitation.promptId, 'accept', normalized);
  };

  return (
    <div className={`perm-card ${settled ? 'settled' : ''}`}>
      <div style={{ fontWeight: 600, fontSize: 13.5 }}>
        {elicitation.message || 'Agent 请求补充信息'}
      </div>
      {settled ? (
        <div style={{ fontSize: 12.5, color: 'var(--text-dim)' }}>
          {elicitation.summary || `状态：${elicitation.status}`}
        </div>
      ) : (
        <>
          {elicitation.fields.map(field => (
            <div key={field.name} className="field">
              <label>{field.title || field.description || field.name}</label>
              {field.kind === 'select' && field.options ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {field.options.map(opt => (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={readonly}
                      className={`list-option ${values[field.name] === opt.value ? 'selected' : ''}`}
                      onClick={() => setValues(prev => ({ ...prev, [field.name]: opt.value }))}
                    >
                      <span>{opt.title}</span>
                      {opt.description && <span style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>{opt.description}</span>}
                    </button>
                  ))}
                </div>
              ) : field.kind === 'multi' && field.options ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {field.options.map(opt => {
                    const current = Array.isArray(values[field.name]) ? (values[field.name] as string[]) : [];
                    const picked = current.includes(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={readonly}
                        className={`list-option ${picked ? 'selected' : ''}`}
                        onClick={() => {
                          const next = picked ? current.filter(v => v !== opt.value) : [...current, opt.value];
                          setValues(prev => ({ ...prev, [field.name]: next }));
                        }}
                      >
                        <span>{opt.title}</span>
                        <span>{picked ? '✓' : ''}</span>
                      </button>
                    );
                  })}
                </div>
              ) : field.kind === 'boolean' ? (
                <button
                  type="button"
                  disabled={readonly}
                  className={`list-option ${values[field.name] === true ? 'selected' : ''}`}
                  onClick={() => setValues(prev => ({ ...prev, [field.name]: !prev[field.name] }))}
                >
                  <span>{values[field.name] ? '是 (True)' : '否 (False)'}</span>
                </button>
              ) : (
                <input
                  className="input"
                  disabled={readonly}
                  type={field.kind === 'number' ? 'number' : 'text'}
                  value={String(values[field.name] ?? '')}
                  onChange={e => setValues(prev => ({ ...prev, [field.name]: e.target.value }))}
                />
              )}
            </div>
          ))}
          <div className="perm-actions">
            <button type="button" disabled={readonly} className="btn sm primary" onClick={handleAccept}>
              提交
            </button>
            <button type="button" disabled={readonly} className="btn sm" onClick={() => onSubmit(elicitation.promptId, 'decline')}>
              跳过
            </button>
            <button type="button" disabled={readonly} className="btn sm danger" onClick={() => onSubmit(elicitation.promptId, 'cancel')}>
              取消
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function isProcessKind(kind: TranscriptEntry['kind']): boolean {
  return kind === 'thought' || kind === 'tool' || kind === 'plan';
}

function detailFromEntry(entry: TranscriptEntry, tools: Record<string, WebToolView>): DetailItem | null {
  if (entry.kind === 'tool') {
    const t = tools[entry.toolCallId];
    return t ? { id: `tool:${t.toolCallId}`, kind: 'tool', tool: t } : null;
  }
  if (entry.kind === 'user' || entry.kind === 'assistant' || entry.kind === 'thought' || entry.kind === 'notice') {
    const label = entry.kind === 'user' ? 'User message' : entry.kind === 'assistant' ? 'Assistant message' : entry.kind === 'thought' ? 'Thinking' : 'Notice';
    const preview = entry.text.replace(/\s+/g, ' ').trim().slice(0, 60);
    return {
      id: `msg:${entry.id}`,
      kind: 'message',
      role: entry.kind,
      title: preview ? `${label} · ${preview}` : label,
      text: entry.text,
      at: entry.at,
    };
  }
  return null;
}

function copyTextOfEntry(entry: TranscriptEntry, tools: Record<string, WebToolView>): string {
  if (entry.kind === 'user' || entry.kind === 'assistant' || entry.kind === 'thought' || entry.kind === 'notice') {
    return entry.text;
  }
  if (entry.kind === 'tool') {
    const t = tools[entry.toolCallId];
    if (!t) { return ''; }
    if (typeof t.rawOutput === 'string' && t.rawOutput) { return t.rawOutput; }
    return t.title;
  }
  if (entry.kind === 'plan') {
    return entry.entries.map(p => `- [${p.status}] ${p.content}`).join('\n');
  }
  return '';
}

export function MessageList({
  session,
  entries,
  tools,
  loading,
  recentSessions,
  mode,
  isDesktop,
  sidebarVisible,
  isSideView,
  selectedToolId,
  jumpTarget,
  findMatchIds,
  findActiveEntryId,
  onOpenSession,
  onNewSession,
  onInspectDetail,
  onPreviewFile,
  onPreviewImage,
  onAnswerPermission,
  onSubmitElicitation,
  onRewind,
  onOpenSide,
  onOpenContextMenu,
  onNotify,
}: MessageListProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const scrollCacheRef = useRef<Map<string, { top: number; pinned: boolean }>>(new Map());
  const [pinnedBottom, setPinnedBottom] = useState(true);
  const [stickyUser, setStickyUser] = useState<{ id: string; text: string } | null>(null);

  const sessionId = session?.sessionId ?? null;
  const effectiveReadOnly = mode === 'readonly' || Boolean(session?.readOnlyReason);
  const canOpenSide = Boolean(
    !isSideView
    && onOpenSide
    && session
    && !effectiveReadOnly
    && session.ephemeralFork,
  );

  useEffect(() => {
    const el = wrapRef.current;
    if (!sessionId || !el) { return; }
    const saved = scrollCacheRef.current.get(sessionId);
    if (saved) {
      setPinnedBottom(saved.pinned);
      window.requestAnimationFrame(() => {
        if (!wrapRef.current) { return; }
        wrapRef.current.scrollTop = saved.pinned ? wrapRef.current.scrollHeight : saved.top;
      });
    } else {
      setPinnedBottom(true);
      setStickyUser(null);
    }
  }, [sessionId]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !pinnedBottom) { return; }
    el.scrollTop = el.scrollHeight;
  }, [entries, loading, pinnedBottom]);

  useEffect(() => {
    if (!jumpTarget || !wrapRef.current) { return; }
    const node = wrapRef.current.querySelector(`[data-entry-id="${CSS.escape(jumpTarget.entryId)}"]`);
    if (node instanceof HTMLElement) {
      setPinnedBottom(false);
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
      node.classList.add('jump-flash');
      window.setTimeout(() => node.classList.remove('jump-flash'), 1200);
    }
  }, [jumpTarget]);

  const userEntryMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const e of entries) {
      if (e.kind === 'user') {
        m.set(e.id, e.text.replace(/\s+/g, ' ').trim());
      }
    }
    return m;
  }, [entries]);

  const handleScroll = () => {
    const el = wrapRef.current;
    if (!el) { return; }
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nextPinned = dist < 64;
    setPinnedBottom(nextPinned);
    if (sessionId) {
      scrollCacheRef.current.set(sessionId, { top: el.scrollTop, pinned: nextPinned });
    }

    // Sticky user prompt bar enabled on BOTH desktop and mobile
    if (userEntryMap.size > 0) {
      const containerTop = el.getBoundingClientRect().top;
      const userNodes = el.querySelectorAll<HTMLElement>('.msg-user[data-entry-id]');
      let candidate: { id: string; text: string } | null = null;
      for (const node of userNodes) {
        const rect = node.getBoundingClientRect();
        if (rect.bottom < containerTop + 8) {
          const id = node.dataset.entryId || '';
          const text = userEntryMap.get(id) || '';
          if (text) { candidate = { id, text }; }
        } else {
          break;
        }
      }
      setStickyUser(prev => (prev?.id === candidate?.id ? prev : candidate));
    } else if (stickyUser) {
      setStickyUser(null);
    }
  };

  const scrollToBottom = () => {
    const el = wrapRef.current;
    if (!el) { return; }
    el.scrollTop = el.scrollHeight;
    setPinnedBottom(true);
    if (sessionId) {
      scrollCacheRef.current.set(sessionId, { top: el.scrollHeight, pinned: true });
    }
  };

  const jumpToId = (entryId: string) => {
    const node = wrapRef.current?.querySelector(`[data-entry-id="${CSS.escape(entryId)}"]`);
    if (node instanceof HTMLElement) {
      setPinnedBottom(false);
      node.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Custom desktop right-click menu for messages, code blocks, links, tools, and Side Chat
  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDesktop || !onOpenContextMenu || !session) { return; }
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select')) { return; }

    e.preventDefault();

    const selected = window.getSelection?.()?.toString().trim() ?? '';
    const entryNode = target?.closest<HTMLElement>('[data-entry-id]');
    const entryId = entryNode?.dataset.entryId;
    const entry = entryId ? entries.find(item => item.id === entryId) : undefined;
    const codeWrap = target?.closest<HTMLElement>('.md-code-wrap');
    const codeText = codeWrap?.querySelector('pre code')?.textContent ?? '';
    const linkEl = target?.closest<HTMLAnchorElement>('a[href]');
    const linkHref = linkEl?.getAttribute('href') ?? '';

    const items: ContextMenuEntry[] = [
      {
        label: 'Copy selection',
        disabled: selected.length === 0,
        onSelect: () => {
          void copyToClipboard(selected).then(ok => {
            if (ok) { onNotify?.('已复制选区文本'); }
          });
        },
      },
    ];

    if (selected.length > 0 && canOpenSide) {
      items.push({
        label: 'Open Side Chat with selection',
        onSelect: () => onOpenSide?.(selected),
      });
    }

    if (codeText) {
      items.push({
        label: 'Copy code',
        onSelect: () => {
          void copyToClipboard(codeText).then(ok => {
            if (ok) { onNotify?.('已复制代码'); }
          });
        },
      });
    }

    if (linkHref) {
      items.push({
        label: 'Copy link address',
        onSelect: () => {
          void copyToClipboard(linkHref).then(ok => {
            if (ok) { onNotify?.('已复制链接'); }
          });
        },
      });
    }

    if (entry) {
      const msgText = copyTextOfEntry(entry, tools);
      const detail = detailFromEntry(entry, tools);
      items.push({ type: 'divider' });
      if (msgText) {
        items.push({
          label: 'Copy message',
          onSelect: () => {
            void copyToClipboard(msgText).then(ok => {
              if (ok) { onNotify?.('已复制消息正文'); }
            });
          },
        });
      }
      if (detail) {
        items.push({
          label: 'Open in Details',
          onSelect: () => onInspectDetail(detail),
        });
      }
      if (entry.kind === 'user' && !effectiveReadOnly && session.canRewind && !session.running) {
        items.push({
          label: 'Rewind conversation to here',
          danger: true,
          onSelect: () => {
            if (window.confirm('确认将对话撤回到此条消息之前？此操作不可撤销。')) {
              onRewind(entry.id);
            }
          },
        });
      }
    }

    if (canOpenSide) {
      items.push({ type: 'divider' });
      items.push({
        label: 'Open Side Chat',
        onSelect: () => onOpenSide?.(),
      });
    }

    onOpenContextMenu({ x: e.clientX, y: e.clientY, items });
  };

  if (!session && !loading) {
    const showQuickRecent = !(isDesktop && sidebarVisible) && recentSessions.length > 0;
    return (
      <div className="messages-wrap">
        <div className="empty-state">
          <img className="login-logo" src="/icon.svg" alt="VAC" />
          <h2>VAC Web</h2>
          <p>
            {isDesktop && sidebarVisible
              ? '从左侧会话列表选择任意本地或 PC 新建的会话，或点击下方新建对话。'
              : '支持 Claude Code 与 Codex。选择任意本地或 PC 新建的会话直接通过 ACP 回放并继续对话。'}
          </p>
          {mode === 'full' && (
            <button type="button" className="btn primary" onClick={onNewSession}>
              + 新建对话
            </button>
          )}
          {showQuickRecent && (
            <div className="quick-recent">
              <div style={{ fontSize: 12, color: 'var(--text-dim)', paddingLeft: 2 }}>最近会话</div>
              {recentSessions.slice(0, 6).map(item => (
                <button
                  key={item.sessionId}
                  type="button"
                  className="quick-recent-item"
                  onClick={() => onOpenSession(item)}
                >
                  <div className="sess-row-title">
                    <span className={`agent-dot ${item.agentKind}`} />
                    <span>{item.title}</span>
                  </div>
                  <div className="sess-row-meta">
                    <span>{item.baseAgentName} · {shortDir(item.cwd)}</span>
                    <span>{relativeTime(item.updatedAt)}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="messages-stage" onContextMenu={handleContextMenu}>
      {stickyUser && !loading && (
        <button
          type="button"
          className="sticky-user-bar"
          title="点击回到该条提问"
          onClick={() => jumpToId(stickyUser.id)}
        >
          <span className="sticky-user-tag">提问</span>
          <span className="sticky-user-text">{stickyUser.text}</span>
          <IconArrowUp size={13} className="sticky-user-jump" />
        </button>
      )}

      <div ref={wrapRef} className="messages-wrap" onScroll={handleScroll}>
        <div className="messages-inner">
          {loading && (
            <div className="notice-line" style={{ padding: '18px 0' }}>
              正在连接 ACP 并回放会话记录…
            </div>
          )}
          {!loading && entries.length === 0 && (
            <div className="notice-line" style={{ padding: '24px 0' }}>
              {isSideView
                ? '临时 Side 会话已从主会话上下文分叉就绪，关闭后自动销毁、不入历史。'
                : '会话已就绪，在下方输入消息开始对话。'}
            </div>
          )}
          {entries.map((entry, idx) => {
            const isMatch = findMatchIds?.has(entry.id) ?? false;
            const isActiveMatch = findActiveEntryId === entry.id;
            const matchClass = isActiveMatch ? 'find-hit-active' : isMatch ? 'find-hit' : '';
            const inTimeline = isProcessKind(entry.kind);
            const prevProcess = idx > 0 && isProcessKind(entries[idx - 1].kind);
            const nextProcess = idx + 1 < entries.length && isProcessKind(entries[idx + 1].kind);
            const hasTrack = inTimeline && (prevProcess || nextProcess);
            const timelineClass = hasTrack
              ? `timeline-step ${prevProcess ? 'has-prev' : ''} ${nextProcess ? 'has-next' : ''}`
              : '';

            const wrapIfMatch = (node: React.ReactNode) => (
              <div key={entry.id} className={`${timelineClass} ${matchClass}`.trim() || undefined}>
                {node}
              </div>
            );

            switch (entry.kind) {
              case 'user':
                return wrapIfMatch(
                  <UserBubble
                    entry={entry}
                    canRewind={!effectiveReadOnly && Boolean(session?.canRewind) && !session?.running}
                    onPreviewFile={onPreviewFile}
                    onPreviewImage={onPreviewImage}
                    onRewind={onRewind}
                  />,
                );
              case 'assistant':
                return wrapIfMatch(
                  <div data-entry-id={entry.id}>
                    <MarkdownBlock text={entry.text} streaming={entry.streaming} at={entry.at} onNotify={onNotify} />
                  </div>,
                );
              case 'thought':
                return wrapIfMatch(
                  <div data-entry-id={entry.id}>
                    <ThoughtCard
                      text={entry.text}
                      streaming={entry.streaming}
                      elapsedMs={entry.elapsedMs}
                      at={entry.at}
                      forceExpand={isActiveMatch}
                    />
                  </div>,
                );
              case 'tool':
                return wrapIfMatch(
                  <ToolRow
                    entryId={entry.id}
                    toolCallId={entry.toolCallId}
                    tool={tools[entry.toolCallId]}
                    at={entry.at}
                    selected={Boolean(selectedToolId) && selectedToolId === `tool:${entry.toolCallId}`}
                    onInspect={t => onInspectDetail({ id: `tool:${t.toolCallId}`, kind: 'tool', tool: t })}
                  />,
                );
              case 'plan':
                return wrapIfMatch(
                  <div data-entry-id={entry.id} className="compact-card" style={{ padding: '10px 12px' }}>
                    <div style={{ fontSize: 12, color: 'var(--text-dim)', marginBottom: 6 }}>计划</div>
                    {entry.entries.map((p, i) => (
                      <div key={i} style={{ fontSize: 13, display: 'flex', gap: 6, padding: '2px 0' }}>
                        <span>{p.status === 'completed' ? '✓' : p.status === 'in_progress' ? '●' : '○'}</span>
                        <span>{p.content}</span>
                      </div>
                    ))}
                  </div>,
                );
              case 'content':
                return wrapIfMatch(
                  <div data-entry-id={entry.id} className="compact-card" style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {entry.blocks.map((b, i) =>
                      b.type === 'image' && b.dataUri
                        ? (
                          <button
                            key={i}
                            type="button"
                            className="img-zoom-btn"
                            onClick={() => onPreviewImage(b.dataUri!, b.name)}
                          >
                            <img src={b.dataUri} alt={b.name || 'image'} style={{ maxWidth: '100%', borderRadius: 8 }} />
                          </button>
                        )
                        : b.path
                          ? <button key={i} type="button" className="list-option" onClick={() => onPreviewFile(b.path!)}>{b.name || b.path}</button>
                          : <div key={i} style={{ fontSize: 13 }}>{b.text || b.title || b.uri || b.type}</div>,
                    )}
                  </div>,
                );
              case 'notice':
                return wrapIfMatch(
                  <div data-entry-id={entry.id} className={`notice-line ${entry.level === 'error' ? 'error' : ''}`}>
                    {entry.text}
                  </div>,
                );
              case 'permission':
                return wrapIfMatch(
                  <div data-entry-id={entry.id}>
                    <PermissionCard
                      permission={entry.permission}
                      readonly={effectiveReadOnly}
                      onAnswer={onAnswerPermission}
                    />
                  </div>,
                );
              case 'elicitation':
                return wrapIfMatch(
                  <div data-entry-id={entry.id}>
                    <ElicitationCard
                      elicitation={entry.elicitation}
                      readonly={effectiveReadOnly}
                      onSubmit={onSubmitElicitation}
                    />
                  </div>,
                );
              case 'compact':
                return wrapIfMatch(
                  <div data-entry-id={entry.id} className="notice-line">
                    上下文已压缩{entry.trigger ? ` (${entry.trigger})` : ''}
                  </div>,
                );
              default:
                return null;
            }
          })}
        </div>
      </div>

      {!pinnedBottom && (
        <button type="button" className="scroll-fab" aria-label="回到底部" title="回到底部" onClick={scrollToBottom}>
          <IconArrowDown size={16} />
        </button>
      )}
    </div>
  );
}
