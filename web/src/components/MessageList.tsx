import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  ElicitationState,
  PermissionState,
  TranscriptEntry,
  WebSessionItem,
  WebSessionMeta,
  WebToolView,
} from '../types';
import { formatDuration, relativeTime, shortDir } from '../utils/format';
import { renderSafeMarkdown } from '../utils/markdown';

interface MessageListProps {
  session: WebSessionMeta | null;
  entries: TranscriptEntry[];
  tools: Record<string, WebToolView>;
  loading: boolean;
  recentSessions: WebSessionItem[];
  mode: 'full' | 'readonly';
  onOpenSession: (item: WebSessionItem) => void;
  onNewSession: () => void;
  onInspectTool: (tool: WebToolView) => void;
  onPreviewFile: (path: string) => void;
  onAnswerPermission: (promptId: string, optionId?: string) => void;
  onSubmitElicitation: (promptId: string, action: 'accept' | 'decline' | 'cancel', content?: Record<string, unknown>) => void;
  onRewind: (entryId: string) => void;
}

function MarkdownBlock({ text, streaming }: { text: string; streaming?: boolean }) {
  const html = useMemo(() => renderSafeMarkdown(text), [text]);
  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target || target.dataset.copyCode !== '1') { return; }
    const wrap = target.closest('.md-code-wrap');
    const code = wrap?.querySelector('pre code')?.textContent ?? '';
    void navigator.clipboard?.writeText(code).then(() => {
      target.textContent = 'Copied';
      window.setTimeout(() => { target.textContent = 'Copy'; }, 1200);
    });
  };
  return (
    <div
      className={`msg-assistant md-body ${streaming ? 'streaming' : ''}`}
      onClick={handleClick}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function ThoughtCard({ text, streaming, elapsedMs }: { text: string; streaming: boolean; elapsedMs?: number }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="compact-card">
      <button type="button" className="compact-card-head" onClick={() => setExpanded(v => !v)}>
        <span className={`tool-dot ${streaming ? 'in_progress' : 'completed'}`} />
        <span className="compact-card-title">
          {streaming ? '正在思考…' : '思考过程'}
        </span>
        <span className="compact-card-meta">
          {elapsedMs ? formatDuration(elapsedMs) : ''} {expanded ? '▾' : '▸'}
        </span>
      </button>
      {expanded && <div className="compact-card-body">{text}</div>}
    </div>
  );
}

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
                  onChange={e => setValues(prev => ({
                    ...prev,
                    [field.name]: field.kind === 'number' ? Number(e.target.value) : e.target.value,
                  }))}
                />
              )}
            </div>
          ))}
          <div className="perm-actions">
            <button
              type="button"
              disabled={readonly}
              className="btn sm primary"
              onClick={() => onSubmit(elicitation.promptId, 'accept', values)}
            >
              提交
            </button>
            <button
              type="button"
              disabled={readonly}
              className="btn sm"
              onClick={() => onSubmit(elicitation.promptId, 'decline')}
            >
              跳过
            </button>
            <button
              type="button"
              disabled={readonly}
              className="btn sm danger"
              onClick={() => onSubmit(elicitation.promptId, 'cancel')}
            >
              取消
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export function MessageList({
  session,
  entries,
  tools,
  loading,
  recentSessions,
  mode,
  onOpenSession,
  onNewSession,
  onInspectTool,
  onPreviewFile,
  onAnswerPermission,
  onSubmitElicitation,
  onRewind,
}: MessageListProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [pinnedBottom, setPinnedBottom] = useState(true);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !pinnedBottom) { return; }
    el.scrollTop = el.scrollHeight;
  }, [entries, loading, pinnedBottom]);

  const handleScroll = () => {
    const el = wrapRef.current;
    if (!el) { return; }
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    setPinnedBottom(dist < 64);
  };

  const scrollToBottom = () => {
    const el = wrapRef.current;
    if (!el) { return; }
    el.scrollTop = el.scrollHeight;
    setPinnedBottom(true);
  };

  if (!session && !loading) {
    return (
      <div className="messages-wrap">
        <div className="empty-state">
          <img className="login-logo" src="/icon.svg" alt="VAC" />
          <h2>VAC Mobile</h2>
          <p>支持 Claude Code 与 Codex。选择任意本地或 PC 新建的会话直接通过 ACP 回放并继续对话。</p>
          {mode === 'full' && (
            <button type="button" className="btn primary" onClick={onNewSession}>
              + 新建对话
            </button>
          )}
          {recentSessions.length > 0 && (
            <div className="quick-recent">
              <div style={{ fontSize: 12, color: 'var(--text-dim)', paddingLeft: 2 }}>最近会话</div>
              {recentSessions.slice(0, 5).map(item => (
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
    <>
      <div ref={wrapRef} className="messages-wrap" onScroll={handleScroll}>
        {loading && (
          <div className="notice-line" style={{ padding: '18px 0' }}>
            正在连接 ACP 并回放会话记录…
          </div>
        )}
        {!loading && entries.length === 0 && (
          <div className="notice-line" style={{ padding: '24px 0' }}>
            会话已就绪，在下方输入消息开始对话。
          </div>
        )}
        {entries.map(entry => {
          switch (entry.kind) {
            case 'user':
              return (
                <div key={entry.id} className="msg-user">
                  {entry.attachments && entry.attachments.length > 0 && (
                    <div className="msg-user-imgs">
                      {entry.attachments.map((att, idx) =>
                        att.type === 'image' && att.dataUri
                          ? <img key={idx} src={att.dataUri} alt={att.name || 'image'} />
                          : att.path
                            ? <button key={idx} type="button" className="mini-link" onClick={() => onPreviewFile(att.path!)}>{att.name || att.path}</button>
                            : null,
                      )}
                    </div>
                  )}
                  <div>{entry.text}</div>
                  {mode === 'full' && session?.canRewind && !session.running && (
                    <div className="msg-user-foot">
                      <button type="button" className="mini-link" onClick={() => onRewind(entry.id)}>
                        撤回到此处
                      </button>
                    </div>
                  )}
                </div>
              );
            case 'assistant':
              return <MarkdownBlock key={entry.id} text={entry.text} streaming={entry.streaming} />;
            case 'thought':
              return <ThoughtCard key={entry.id} text={entry.text} streaming={entry.streaming} elapsedMs={entry.elapsedMs} />;
            case 'tool': {
              const tool = tools[entry.toolCallId];
              return (
                <div key={entry.id} className="compact-card">
                  <button
                    type="button"
                    className="compact-card-head"
                    onClick={() => tool && onInspectTool(tool)}
                  >
                    <span className={`tool-dot ${tool?.status || 'pending'}`} />
                    <span className="compact-card-title">
                      {tool?.title || entry.toolCallId}
                    </span>
                    <span className="compact-card-meta">
                      {tool?.elapsedMs ? formatDuration(tool.elapsedMs) : (tool?.status || '')} ▸
                    </span>
                  </button>
                </div>
              );
            }
            case 'plan':
              return (
                <div key={entry.id} className="compact-card" style={{ padding: '10px 12px' }}>
                  <div style={{ fontSize: 12, color: 'var(--text-dim)', marginBottom: 6 }}>计划</div>
                  {entry.entries.map((p, idx) => (
                    <div key={idx} style={{ fontSize: 13, display: 'flex', gap: 6, padding: '2px 0' }}>
                      <span>{p.status === 'completed' ? '✓' : p.status === 'in_progress' ? '●' : '○'}</span>
                      <span>{p.content}</span>
                    </div>
                  ))}
                </div>
              );
            case 'content':
              return (
                <div key={entry.id} className="compact-card" style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {entry.blocks.map((b, idx) =>
                    b.type === 'image' && b.dataUri
                      ? <img key={idx} src={b.dataUri} alt={b.name || 'image'} style={{ maxWidth: '100%', borderRadius: 8 }} />
                      : b.path
                        ? <button key={idx} type="button" className="list-option" onClick={() => onPreviewFile(b.path!)}>{b.name || b.path}</button>
                        : <div key={idx} style={{ fontSize: 13 }}>{b.text || b.title || b.uri || b.type}</div>,
                  )}
                </div>
              );
            case 'notice':
              return (
                <div key={entry.id} className={`notice-line ${entry.level === 'error' ? 'error' : ''}`}>
                  {entry.text}
                </div>
              );
            case 'permission':
              return (
                <PermissionCard
                  key={entry.id}
                  permission={entry.permission}
                  readonly={mode === 'readonly'}
                  onAnswer={onAnswerPermission}
                />
              );
            case 'elicitation':
              return (
                <ElicitationCard
                  key={entry.id}
                  elicitation={entry.elicitation}
                  readonly={mode === 'readonly'}
                  onSubmit={onSubmitElicitation}
                />
              );
            case 'compact':
              return (
                <div key={entry.id} className="notice-line">
                  上下文已压缩{entry.trigger ? ` (${entry.trigger})` : ''}
                </div>
              );
            default:
              return null;
          }
        })}
      </div>

      {!pinnedBottom && (
        <button type="button" className="scroll-fab" aria-label="回到底部" onClick={scrollToBottom}>
          ↓
        </button>
      )}
    </>
  );
}
