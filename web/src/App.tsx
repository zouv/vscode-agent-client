import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchAuthStatus, logout, VacWsClient, type WsStatus } from './api/client';
import { Composer } from './components/Composer';
import { LoginView } from './components/LoginView';
import { MessageList } from './components/MessageList';
import { NewSessionSheet } from './components/NewSessionSheet';
import { SessionDrawer } from './components/SessionDrawer';
import { SettingsSheet, type ThemeChoice } from './components/SettingsSheet';
import { ToolDetailSheet } from './components/ToolDetailSheet';
import type {
  TranscriptEntry,
  WebAgentChoice,
  WebDirectoryChoices,
  WebDraftOptions,
  WebFileTreeEntry,
  WebImageAttachment,
  WebServerMessage,
  WebSessionItem,
  WebSessionMeta,
  WebSettingsPayload,
  WebToolView,
} from './types';
import { formatTokens, shortDir } from './utils/format';

function resolveTheme(choice: ThemeChoice): 'dark' | 'light' {
  if (choice !== 'system') { return choice; }
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [mode, setMode] = useState<'full' | 'readonly'>('full');
  const [wsStatus, setWsStatus] = useState<WsStatus>('connecting');

  const [agents, setAgents] = useState<WebAgentChoice[]>([]);
  const [defaultAgent, setDefaultAgent] = useState<string | null>(null);
  const [sessions, setSessions] = useState<WebSessionItem[]>([]);
  const [hasNewSessions, setHasNewSessions] = useState(false);

  const [activeSession, setActiveSession] = useState<WebSessionMeta | null>(null);
  const [entries, setEntries] = useState<TranscriptEntry[]>([]);
  const [tools, setTools] = useState<Record<string, WebToolView>>({});
  const [loadingSession, setLoadingSession] = useState(false);
  const [connBanner, setConnBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [draftText, setDraftText] = useState('');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [newSheetOpen, setNewSheetOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);

  const [draftOptions, setDraftOptions] = useState<WebDraftOptions | null>(null);
  const [dirChoices, setDirChoices] = useState<WebDirectoryChoices | null>(null);
  const [browsePath, setBrowsePath] = useState('');
  const [browseEntries, setBrowseEntries] = useState<WebFileTreeEntry[]>([]);
  const [settings, setSettings] = useState<WebSettingsPayload | null>(null);
  const [inspectTool, setInspectTool] = useState<WebToolView | null>(null);
  const [filePreview, setFilePreview] = useState<{ path: string; content?: string; truncated?: boolean; error?: string; loading?: boolean } | null>(null);

  const [theme, setTheme] = useState<ThemeChoice>(() => {
    const saved = localStorage.getItem('vac-mobile-theme');
    return saved === 'dark' || saved === 'light' || saved === 'system' ? saved : 'system';
  });

  const wsRef = useRef<VacWsClient | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const knownSessionIdsRef = useRef<Set<string>>(new Set());
  const reqSeqRef = useRef(0);

  activeIdRef.current = activeSession?.sessionId ?? null;

  useEffect(() => {
    localStorage.setItem('vac-mobile-theme', theme);
    document.documentElement.dataset.theme = resolveTheme(theme);
  }, [theme]);

  useEffect(() => {
    void fetchAuthStatus()
      .then(status => {
        setAuthenticated(status.authenticated);
        setMode(status.mode);
      })
      .catch(() => setAuthenticated(false))
      .finally(() => setAuthChecked(true));
  }, []);

  const handleServerMessage = useCallback((msg: WebServerMessage) => {
    switch (msg.type) {
      case 'hello':
        setMode(msg.mode);
        setAgents(msg.agents);
        setDefaultAgent(msg.defaultAgent);
        setSessions(msg.sessions);
        knownSessionIdsRef.current = new Set(msg.sessions.map(s => s.sessionId));
        break;
      case 'sessions.updated': {
        const hadKnown = knownSessionIdsRef.current.size > 0;
        const foundNew = hadKnown && msg.sessions.some(s => !knownSessionIdsRef.current.has(s.sessionId));
        if (foundNew) { setHasNewSessions(true); }
        knownSessionIdsRef.current = new Set(msg.sessions.map(s => s.sessionId));
        setSessions(msg.sessions);
        setAgents(msg.agents);
        break;
      }
      case 'connection.state':
        if (msg.state === 'preparing' || msg.state === 'connecting') {
          setConnBanner(`${msg.agentName}: ${msg.message || (msg.state === 'preparing' ? '正在准备适配器…' : '正在连接 ACP…')}`);
        } else if (msg.state === 'connected') {
          setConnBanner(null);
        } else if (msg.state === 'failed') {
          setConnBanner(null);
          setErrorBanner(`${msg.agentName} 连接异常: ${msg.message || '未知错误'}`);
        }
        break;
      case 'session.loading':
        if (!activeIdRef.current || activeIdRef.current === msg.sessionId || msg.loading) {
          setLoadingSession(msg.loading);
        }
        break;
      case 'session.opened':
        setLoadingSession(false);
        setConnBanner(null);
        setErrorBanner(null);
        setActiveSession(msg.session);
        setEntries(msg.snapshot.entries);
        setTools(msg.snapshot.tools);
        break;
      case 'session.meta':
        if (activeIdRef.current === msg.sessionId) {
          setActiveSession(msg.meta);
        }
        break;
      case 'session.closed':
        if (activeIdRef.current === msg.sessionId) {
          setActiveSession(prev => (prev ? { ...prev, running: false, connected: false } : null));
        }
        break;
      case 'transcript.append':
        if (activeIdRef.current === msg.sessionId) {
          setEntries(prev => {
            const ids = new Set(prev.map(e => e.id));
            const next = [...prev];
            for (const item of msg.entries) {
              if (ids.has(item.id)) {
                const idx = next.findIndex(e => e.id === item.id);
                if (idx >= 0) { next[idx] = item; }
              } else {
                next.push(item);
              }
            }
            return next;
          });
          if (msg.tools) {
            setTools(prev => ({ ...prev, ...msg.tools }));
          }
        }
        break;
      case 'transcript.appendText':
        if (activeIdRef.current === msg.sessionId) {
          setEntries(prev => prev.map(entry => {
            if (entry.id !== msg.entryId) { return entry; }
            if (entry.kind === 'assistant' || entry.kind === 'thought') {
              const base = entry.text.length >= msg.offset ? entry.text.slice(0, msg.offset) : entry.text;
              return { ...entry, text: base + msg.text };
            }
            return entry;
          }));
        }
        break;
      case 'transcript.revise':
        if (activeIdRef.current === msg.sessionId) {
          setEntries(prev => prev.map(entry => (entry.id === msg.entryId ? ({ ...entry, ...msg.patch } as TranscriptEntry) : entry)));
        }
        break;
      case 'transcript.toolUpdate':
        if (activeIdRef.current === msg.sessionId) {
          setTools(prev => ({ ...prev, [msg.tool.toolCallId]: msg.tool }));
          setInspectTool(prev => (prev && prev.toolCallId === msg.tool.toolCallId ? msg.tool : prev));
        }
        break;
      case 'session.rewound':
        if (activeIdRef.current === msg.sessionId) {
          setEntries(msg.snapshot.entries);
          setTools(msg.snapshot.tools);
          setDraftText(msg.text);
        }
        break;
      case 'draft.options':
        setDraftOptions(msg.options);
        break;
      case 'dirs.choices':
        setDirChoices(msg.choices);
        break;
      case 'files.listed':
        setBrowsePath(msg.path);
        setBrowseEntries(msg.entries);
        break;
      case 'file.preview':
        setFilePreview({
          path: msg.path,
          content: msg.content,
          truncated: msg.truncated,
          error: msg.error,
          loading: false,
        });
        break;
      case 'settings.data':
        setSettings(msg.settings);
        break;
      case 'error':
        setLoadingSession(false);
        setErrorBanner(msg.message);
        break;
    }
  }, []);

  useEffect(() => {
    if (!authenticated) { return; }
    const client = new VacWsClient();
    wsRef.current = client;
    const unsubMsg = client.onMessage(handleServerMessage);
    const unsubStatus = client.onStatus(setWsStatus);
    client.connect();
    return () => {
      unsubMsg();
      unsubStatus();
      client.dispose();
      wsRef.current = null;
    };
  }, [authenticated, handleServerMessage]);

  const send = useCallback((payload: Record<string, unknown>) => {
    wsRef.current?.send(payload);
  }, []);

  const handleOpenSession = useCallback((item: WebSessionItem) => {
    setErrorBanner(null);
    setLoadingSession(true);
    setEntries([]);
    setTools({});
    setActiveSession({
      sessionId: item.sessionId,
      agentName: item.agentName,
      baseAgentName: item.baseAgentName,
      agentKind: item.agentKind,
      cwd: item.cwd,
      title: item.title,
      running: item.running,
      connected: false,
      providerId: item.providerId,
      providerName: item.providerName,
      configOptions: [],
      availableCommands: [],
      customModels: [],
      customModelsSupported: false,
      modelProviders: [],
      liveProviderSwitch: false,
      subagentModelsSupported: false,
      subagentModel: null,
      canRewind: false,
    });
    send({
      type: 'session.open',
      agentName: item.agentName,
      sessionId: item.sessionId,
      cwd: item.cwd,
      title: item.title,
    });
  }, [send]);

  const handleOpenNewSheet = useCallback(() => {
    setNewSheetOpen(true);
    send({ type: 'dirs.list' });
  }, [send]);

  const handleQueryDraft = useCallback((agentName: string, providerId?: string) => {
    send({ type: 'draft.options', agentName, providerId });
  }, [send]);

  const handleBrowseDir = useCallback((path: string) => {
    const requestId = `files-${++reqSeqRef.current}`;
    send({ type: 'files.list', requestId, path });
  }, [send]);

  const handlePreviewFile = useCallback((path: string) => {
    const requestId = `preview-${++reqSeqRef.current}`;
    setFilePreview({ path, loading: true });
    send({ type: 'file.preview', requestId, path });
  }, [send]);

  const handleLogout = async () => {
    await logout();
    setAuthenticated(false);
    setActiveSession(null);
    setEntries([]);
  };

  if (!authChecked) {
    return <div className="login-page"><div className="notice-line">加载中…</div></div>;
  }

  if (!authenticated) {
    return <LoginView onSuccess={() => setAuthenticated(true)} />;
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <button
          type="button"
          className="icon-btn"
          aria-label="打开会话列表"
          onClick={() => {
            setDrawerOpen(true);
            setHasNewSessions(false);
          }}
        >
          ☰
          {hasNewSessions && <span className="badge-dot" />}
        </button>

        <button
          type="button"
          className="topbar-title"
          onClick={() => activeSession && setInfoOpen(true)}
        >
          <div className="topbar-title-main">
            {activeSession ? activeSession.title : 'VAC Mobile'}
          </div>
          <div className="topbar-title-sub">
            {activeSession ? (
              <>
                <span className={`agent-dot ${activeSession.agentKind}`} />
                <span>{activeSession.baseAgentName}</span>
                <span>·</span>
                <span>{shortDir(activeSession.cwd)}</span>
                {activeSession.usage && activeSession.usage.size > 0 && (
                  <span>· {Math.round((activeSession.usage.used / activeSession.usage.size) * 100)}%</span>
                )}
              </>
            ) : (
              <span>{wsStatus === 'open' ? `${sessions.length} 个本地会话` : '正在连接服务…'}</span>
            )}
          </div>
        </button>

        {mode === 'full' && (
          <button type="button" className="icon-btn" aria-label="新建对话" onClick={handleOpenNewSheet}>
            ＋
          </button>
        )}

        <button
          type="button"
          className="icon-btn"
          aria-label="设置"
          onClick={() => {
            setSettingsOpen(true);
            send({ type: 'settings.get' });
          }}
        >
          ⚙
        </button>
      </header>

      {wsStatus === 'reconnecting' && (
        <div className="status-banner warn">
          <span>连接已断开，正在自动重连…</span>
        </div>
      )}

      {connBanner && (
        <div className="status-banner">
          <span>{connBanner}</span>
        </div>
      )}

      {activeSession?.readOnlyReason && (
        <div className="status-banner warn">
          <span style={{ flex: 1 }}>{activeSession.readOnlyReason}</span>
          <button
            type="button"
            className="btn sm"
            style={{ flexShrink: 0 }}
            onClick={() => {
              setErrorBanner(null);
              setLoadingSession(true);
              send({
                type: 'session.open',
                agentName: activeSession.agentName,
                sessionId: activeSession.sessionId,
                cwd: activeSession.cwd,
                title: activeSession.title,
              });
            }}
          >
            重试连接
          </button>
        </div>
      )}

      {errorBanner && (
        <div className="status-banner error">
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{errorBanner}</span>
          <button type="button" className="mini-link" onClick={() => setErrorBanner(null)}>关闭</button>
        </div>
      )}

      <MessageList
        session={activeSession}
        entries={entries}
        tools={tools}
        loading={loadingSession}
        recentSessions={sessions}
        mode={mode}
        onOpenSession={handleOpenSession}
        onNewSession={handleOpenNewSheet}
        onInspectTool={setInspectTool}
        onPreviewFile={handlePreviewFile}
        onAnswerPermission={(promptId, optionId) => {
          if (!activeSession) { return; }
          send({ type: 'permission.answer', sessionId: activeSession.sessionId, promptId, optionId });
        }}
        onSubmitElicitation={(promptId, action, content) => {
          if (!activeSession) { return; }
          send({ type: 'elicitation.submit', sessionId: activeSession.sessionId, requestId: promptId, action, content });
        }}
        onRewind={entryId => {
          if (!activeSession) { return; }
          send({ type: 'session.rewind', sessionId: activeSession.sessionId, entryId });
        }}
      />

      <Composer
        session={activeSession}
        mode={mode}
        draftText={draftText}
        onDraftTextChange={setDraftText}
        onSend={(text: string, images: WebImageAttachment[]) => {
          if (!activeSession) { return; }
          send({ type: 'prompt.send', sessionId: activeSession.sessionId, text, images });
        }}
        onCancel={() => {
          if (!activeSession) { return; }
          send({ type: 'prompt.cancel', sessionId: activeSession.sessionId });
        }}
        onSetConfig={(configId, value) => {
          if (!activeSession) { return; }
          send({ type: 'config.set', sessionId: activeSession.sessionId, configId, value });
        }}
        onSwitchProvider={(providerId, modelId) => {
          if (!activeSession) { return; }
          send({ type: 'provider.switch', sessionId: activeSession.sessionId, providerId, modelId });
        }}
        onSetSubagentModel={modelId => {
          if (!activeSession) { return; }
          send({ type: 'subagentModel.set', sessionId: activeSession.sessionId, modelId });
        }}
      />

      <SessionDrawer
        open={drawerOpen}
        sessions={sessions}
        activeSessionId={activeSession?.sessionId ?? null}
        mode={mode}
        onClose={() => setDrawerOpen(false)}
        onSelect={handleOpenSession}
        onRefresh={() => send({ type: 'sessions.list', refresh: true })}
        onNewSession={handleOpenNewSheet}
        onLogout={() => { void handleLogout(); }}
      />

      <NewSessionSheet
        open={newSheetOpen}
        agents={agents}
        defaultAgent={defaultAgent}
        draftOptions={draftOptions}
        dirChoices={dirChoices}
        browsePath={browsePath}
        browseEntries={browseEntries}
        onClose={() => setNewSheetOpen(false)}
        onQueryDraft={handleQueryDraft}
        onBrowseDir={handleBrowseDir}
        onToggleFavoriteDir={(path, favorite) => send({ type: 'dirs.favorite', path, favorite })}
        onCreate={params => {
          setErrorBanner(null);
          setLoadingSession(true);
          send({ type: 'session.create', ...params });
        }}
      />

      <ToolDetailSheet
        tool={inspectTool}
        filePreview={filePreview}
        onCloseTool={() => setInspectTool(null)}
        onCloseFile={() => setFilePreview(null)}
        onPreviewFile={handlePreviewFile}
      />

      <SettingsSheet
        open={settingsOpen}
        settings={settings}
        theme={theme}
        onThemeChange={setTheme}
        onClose={() => setSettingsOpen(false)}
        onSave={patch => send({ type: 'settings.save', patch })}
      />

      {infoOpen && activeSession && (
        <div className="sheet-backdrop" onClick={() => setInfoOpen(false)}>
          <div className="sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-head">
              <h3>会话详情</h3>
              <button type="button" className="btn sm" onClick={() => setInfoOpen(false)}>关闭</button>
            </div>
            <div className="sheet-body" style={{ fontSize: 13 }}>
              <div><strong>标题：</strong>{activeSession.title}</div>
              <div><strong>Agent：</strong>{activeSession.agentName}</div>
              <div><strong>目录：</strong>{activeSession.cwd}</div>
              <div><strong>Session ID：</strong><code>{activeSession.sessionId}</code></div>
              {activeSession.usage && activeSession.usage.size > 0 && (
                <div>
                  <strong>上下文用量：</strong>
                  {formatTokens(activeSession.usage.used)} / {formatTokens(activeSession.usage.size)}
                  {' '}({Math.round((activeSession.usage.used / activeSession.usage.size) * 100)}%)
                  {activeSession.usage.costAmount !== undefined && ` · $${activeSession.usage.costAmount.toFixed(4)}`}
                </div>
              )}
              <button
                type="button"
                className="btn sm"
                onClick={() => {
                  void navigator.clipboard?.writeText(activeSession.sessionId);
                  setInfoOpen(false);
                }}
              >
                复制 Session ID
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
