import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchAuthStatus, logout, VacWsClient, type WsStatus } from './api/client';
import { Composer } from './components/Composer';
import { ContextMenu, type ContextMenuState } from './components/ContextMenu';
import { FindBar } from './components/FindBar';
import {
  IconClose,
  IconCopy,
  IconMenu,
  IconMore,
  IconPlus,
  IconRightPane,
  IconSearch,
  IconSettings,
  IconSidebar,
  IconSplit,
} from './components/Icons';
import { LoginView } from './components/LoginView';
import { MessageList } from './components/MessageList';
import { NewSessionSheet } from './components/NewSessionSheet';
import { PendingApprovalBar, type PendingApprovalItem } from './components/PendingApprovalBar';
import { RightPane, type RightPaneMode } from './components/RightPane';
import { SessionDrawer, SessionListPanel } from './components/SessionDrawer';
import { SettingsSheet, type ThemeChoice } from './components/SettingsSheet';
import { SidePane, type SideTabSummary } from './components/SidePane';
import { TabStrip, type OpenTabItem } from './components/TabStrip';
import { ToolDetailSheet } from './components/ToolDetailSheet';
import type {
  DetailItem,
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
import { copyToClipboard } from './utils/clipboard';
import { formatTokens, shortDir } from './utils/format';

interface SessionCacheRecord {
  meta: WebSessionMeta;
  entries: TranscriptEntry[];
  tools: Record<string, WebToolView>;
  unread: boolean;
}

function resolveTheme(choice: ThemeChoice): 'dark' | 'light' {
  if (choice !== 'system') { return choice; }
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) { return; }
    const mq = window.matchMedia(query);
    const onChange = (ev: MediaQueryListEvent) => setMatches(ev.matches);
    setMatches(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

function clampWidth(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function readStoredWidth(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = Number(localStorage.getItem(key));
    return Number.isFinite(raw) && raw > 0 ? clampWidth(raw, min, max) : fallback;
  } catch {
    return fallback;
  }
}

const MIN_MAIN_WIDTH = 360;

type MobileSheetTab = 'info' | 'outline' | 'files';
const MOBILE_SHEET_TAB_KEY = 'vac-web-mobile-sheet-tab';

function readStoredMobileSheetTab(): MobileSheetTab {
  try {
    const saved = localStorage.getItem(MOBILE_SHEET_TAB_KEY);
    if (saved === 'info' || saved === 'outline' || saved === 'files') { return saved; }
  } catch { /* ignore */ }
  return 'info';
}

export function App() {
  const isDesktop = useMediaQuery('(min-width: 960px)');
  const isWideDesktop = useMediaQuery('(min-width: 1280px)');

  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [mode, setMode] = useState<'full' | 'readonly'>('full');
  const [wsStatus, setWsStatus] = useState<WsStatus>('connecting');

  const [agents, setAgents] = useState<WebAgentChoice[]>([]);
  const [defaultAgent, setDefaultAgent] = useState<string | null>(null);
  const [sessions, setSessions] = useState<WebSessionItem[]>([]);
  const [hasNewSessions, setHasNewSessions] = useState(false);

  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [sessionCache, setSessionCache] = useState<Record<string, SessionCacheRecord>>({});

  // Ephemeral Side Chat state
  const [sideIds, setSideIds] = useState<string[]>([]);
  const [activeSideId, setActiveSideId] = useState<string | null>(null);
  const [sideMobileOpen, setSideMobileOpen] = useState(false);
  const [sideQuotes, setSideQuotes] = useState<Record<string, string | null>>({});
  const [sideWidth, setSideWidth] = useState(() => readStoredWidth('vac-web-side-w', 420, 320, 680));

  const [draftTextBySession, setDraftTextBySession] = useState<Record<string, string>>({});
  const [draftImagesBySession, setDraftImagesBySession] = useState<Record<string, WebImageAttachment[]>>({});
  const [activeDetailBySession, setActiveDetailBySession] = useState<Record<string, DetailItem | null>>({});
  const [pinnedDetailsBySession, setPinnedDetailsBySession] = useState<Record<string, DetailItem[]>>({});

  const [loadingSession, setLoadingSession] = useState(false);
  const [connBanner, setConnBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  // Navigation & panels
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(() => readStoredWidth('vac-web-left-w', 284, 220, 420));
  const [rightPaneOpen, setRightPaneOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(min-width: 1280px)').matches : false,
  );
  const [rightPaneMode, setRightPaneMode] = useState<RightPaneMode>('outline');
  const [rightPaneWidth, setRightPaneWidth] = useState(() => readStoredWidth('vac-web-right-w', 344, 260, 560));

  // Modals / Sheets
  const [newSheetOpen, setNewSheetOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mobileSheetTab, setMobileSheetTabState] = useState<MobileSheetTab | null>(null);
  const setMobileSheetTab = useCallback((tab: MobileSheetTab | null) => {
    setMobileSheetTabState(tab);
    if (tab) {
      try { localStorage.setItem(MOBILE_SHEET_TAB_KEY, tab); } catch { /* ignore */ }
    }
  }, []);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; name?: string } | null>(null);

  // In-page find (Ctrl/Cmd+F)
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findIndex, setFindIndex] = useState(0);

  // Auxiliary data
  const [draftOptions, setDraftOptions] = useState<WebDraftOptions | null>(null);
  const [dirChoices, setDirChoices] = useState<WebDirectoryChoices | null>(null);
  const [pickedDir, setPickedDir] = useState<{ path: string | null; error?: string; seq: number } | null>(null);
  const [pickingDir, setPickingDir] = useState(false);
  const [browsePath, setBrowsePath] = useState('');
  const [browseEntries, setBrowseEntries] = useState<WebFileTreeEntry[]>([]);
  const [filesByDir, setFilesByDir] = useState<Record<string, WebFileTreeEntry[]>>({});
  const [filePreview, setFilePreview] = useState<{ path: string; content?: string; truncated?: boolean; error?: string; loading?: boolean } | null>(null);
  const [settings, setSettings] = useState<WebSettingsPayload | null>(null);
  const [jumpTarget, setJumpTarget] = useState<{ entryId: string; seq: number } | null>(null);

  const [theme, setTheme] = useState<ThemeChoice>(() => {
    const saved = localStorage.getItem('vac-mobile-theme');
    return saved === 'dark' || saved === 'light' || saved === 'system' ? saved : 'system';
  });

  const wsRef = useRef<VacWsClient | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const activeSideIdRef = useRef<string | null>(null);
  const isDesktopRef = useRef(isDesktop);
  const sidebarWidthRef = useRef(sidebarWidth);
  const sidebarVisibleRef = useRef(sidebarVisible);
  const sideWidthRef = useRef(sideWidth);
  const rightPaneWidthRef = useRef(rightPaneWidth);
  const knownSessionIdsRef = useRef<Set<string>>(new Set());
  const reqSeqRef = useRef(0);
  const jumpSeqRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const userToggledRightRef = useRef(false);
  const browseReqIdRef = useRef<string | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  activeIdRef.current = activeSessionId;
  activeSideIdRef.current = activeSideId;
  isDesktopRef.current = isDesktop;
  sidebarWidthRef.current = sidebarWidth;
  sidebarVisibleRef.current = sidebarVisible;
  sideWidthRef.current = sideWidth;
  rightPaneWidthRef.current = rightPaneWidth;

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) { window.clearTimeout(toastTimerRef.current); }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 1800);
  }, []);

  const activeRecord = activeSessionId ? sessionCache[activeSessionId] ?? null : null;
  const activeSession = activeRecord?.meta ?? null;
  const entries = activeRecord?.entries ?? [];
  const tools = activeRecord?.tools ?? {};
  const activeDetail = activeSessionId ? (activeDetailBySession[activeSessionId] ?? null) : null;
  const pinnedDetails = activeSessionId ? (pinnedDetailsBySession[activeSessionId] ?? []) : [];

  const activeSideRecord = activeSideId ? sessionCache[activeSideId] ?? null : null;
  const activeSideSession = activeSideRecord?.meta ?? null;
  const sideEntries = activeSideRecord?.entries ?? [];
  const sideTools = activeSideRecord?.tools ?? {};
  const canOpenSideForActive = Boolean(mode === 'full' && activeSession);

  // Sync theme + <meta name="theme-color">
  useEffect(() => {
    localStorage.setItem('vac-mobile-theme', theme);
    const resolved = resolveTheme(theme);
    document.documentElement.dataset.theme = resolved;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', resolved === 'light' ? '#f6f7fa' : '#101217');
    }
  }, [theme]);

  useEffect(() => {
    if (!userToggledRightRef.current) {
      setRightPaneOpen(isWideDesktop && sideIds.length === 0);
    }
  }, [isWideDesktop, sideIds.length]);

  useEffect(() => {
    if (isDesktop) {
      setDrawerOpen(false);
      setMobileMoreOpen(false);
      setMobileSheetTabState(prev => (prev === 'outline' || prev === 'files' ? null : prev));
    }
  }, [isDesktop]);

  useEffect(() => {
    if (!mobileMoreOpen) { return; }
    const onDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMobileMoreOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [mobileMoreOpen]);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) { return; }
    const sync = () => {
      document.documentElement.style.setProperty('--app-height', `${Math.round(vv.height)}px`);
    };
    sync();
    vv.addEventListener('resize', sync);
    vv.addEventListener('scroll', sync);
    return () => {
      vv.removeEventListener('resize', sync);
      vv.removeEventListener('scroll', sync);
      document.documentElement.style.removeProperty('--app-height');
    };
  }, []);

  useEffect(() => {
    void fetchAuthStatus()
      .then(status => {
        setAuthenticated(status.authenticated);
        setMode(status.mode);
      })
      .catch(() => setAuthenticated(false))
      .finally(() => setAuthChecked(true));
  }, []);

  // In-page search matches
  const findMatches = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!findOpen || !q) { return [] as string[]; }
    const matched: string[] = [];
    for (const entry of entries) {
      let haystack = '';
      if (entry.kind === 'user' || entry.kind === 'assistant' || entry.kind === 'thought' || entry.kind === 'notice') {
        haystack = entry.text;
      } else if (entry.kind === 'plan') {
        haystack = entry.entries.map(p => p.content).join(' ');
      } else if (entry.kind === 'tool') {
        const t = tools[entry.toolCallId];
        const outStr = typeof t?.rawOutput === 'string' ? t.rawOutput.slice(0, 4000) : '';
        haystack = `${t?.title || ''} ${t?.description || ''} ${outStr}`;
      }
      if (haystack.toLowerCase().includes(q)) {
        matched.push(entry.id);
      }
    }
    return matched;
  }, [findOpen, findQuery, entries, tools]);

  const findMatchSet = useMemo(() => new Set(findMatches), [findMatches]);
  const safeFindIdx = findMatches.length > 0 ? Math.min(findIndex, findMatches.length - 1) : 0;
  const findActiveEntryId = findMatches.length > 0 ? findMatches[safeFindIdx] : null;

  useEffect(() => {
    if (findActiveEntryId) {
      setJumpTarget({ entryId: findActiveEntryId, seq: ++jumpSeqRef.current });
    }
  }, [findActiveEntryId]);

  // Global keyboard shortcuts & layered Escape handling
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && activeIdRef.current) {
        e.preventDefault();
        setFindOpen(true);
        return;
      }
      if (e.key === 'Escape') {
        if (contextMenu) { setContextMenu(null); return; }
        if (lightboxImage) { setLightboxImage(null); return; }
        if (filePreview) { setFilePreview(null); return; }
        if (mobileMoreOpen) { setMobileMoreOpen(false); return; }
        if (findOpen) { setFindOpen(false); setFindQuery(''); return; }
        if (!isDesktop && activeDetail) {
          if (activeIdRef.current) {
            setActiveDetailBySession(prev => ({ ...prev, [activeIdRef.current!]: null }));
          }
          return;
        }
        if (settingsOpen) { setSettingsOpen(false); return; }
        if (newSheetOpen) { setNewSheetOpen(false); return; }
        if (mobileSheetTab) { setMobileSheetTab(null); return; }
        if (!isDesktop && sideMobileOpen) { setSideMobileOpen(false); return; }
        if (drawerOpen) { setDrawerOpen(false); return; }
      }
      if (e.key === 'F7' && isDesktop) {
        e.preventDefault();
        userToggledRightRef.current = true;
        setRightPaneOpen(open => {
          if (open && rightPaneMode === 'files') { return false; }
          setRightPaneMode('files');
          return true;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isDesktop,
    contextMenu,
    lightboxImage,
    filePreview,
    mobileMoreOpen,
    findOpen,
    activeDetail,
    settingsOpen,
    newSheetOpen,
    mobileSheetTab,
    sideMobileOpen,
    drawerOpen,
    rightPaneMode,
    setMobileSheetTab,
  ]);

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
      case 'session.opened': {
        const sid = msg.session.sessionId;
        setLoadingSession(false);
        setConnBanner(null);
        setErrorBanner(null);
        setActiveSessionId(sid);
        setOpenTabIds(prev => (prev.includes(sid) ? prev : [...prev, sid]));
        setSessionCache(prev => ({
          ...prev,
          [sid]: {
            meta: msg.session,
            entries: msg.snapshot.entries,
            tools: msg.snapshot.tools,
            unread: false,
          },
        }));
        break;
      }
      case 'side.opened': {
        const sid = msg.session.sessionId;
        setErrorBanner(null);
        setSideIds(prev => (prev.includes(sid) ? prev : [...prev, sid]));
        setActiveSideId(sid);
        setSideMobileOpen(true);
        if (msg.quote) {
          setSideQuotes(prev => ({ ...prev, [sid]: msg.quote ?? null }));
        }
        setSessionCache(prev => ({
          ...prev,
          [sid]: {
            meta: msg.session,
            entries: msg.snapshot.entries,
            tools: msg.snapshot.tools,
            unread: false,
          },
        }));
        // On narrower desktops where Main + Side + Right wouldn't leave 360px for Main, collapse RightPane automatically
        if (isDesktopRef.current) {
          const leftW = sidebarVisibleRef.current ? sidebarWidthRef.current : 0;
          if (window.innerWidth - leftW - sideWidthRef.current - rightPaneWidthRef.current < MIN_MAIN_WIDTH) {
            setRightPaneOpen(false);
          }
        }
        break;
      }
      case 'side.closed': {
        const sid = msg.sessionId;
        setSideIds(prev => {
          const idx = prev.indexOf(sid);
          const next = prev.filter(id => id !== sid);
          if (activeSideIdRef.current === sid) {
            const successor = next[idx] ?? next[idx - 1] ?? null;
            setActiveSideId(successor);
          }
          if (next.length === 0) {
            setSideMobileOpen(false);
          }
          return next;
        });
        setSideQuotes(prev => {
          if (!(sid in prev)) { return prev; }
          const next = { ...prev };
          delete next[sid];
          return next;
        });
        setSessionCache(prev => {
          if (!(sid in prev)) { return prev; }
          const next = { ...prev };
          delete next[sid];
          return next;
        });
        break;
      }
      case 'session.meta':
        setSessionCache(prev => {
          const rec = prev[msg.sessionId];
          if (!rec) { return prev; }
          return { ...prev, [msg.sessionId]: { ...rec, meta: msg.meta } };
        });
        break;
      case 'session.closed':
        setSessionCache(prev => {
          const rec = prev[msg.sessionId];
          if (!rec) { return prev; }
          return {
            ...prev,
            [msg.sessionId]: { ...rec, meta: { ...rec.meta, running: false, connected: false } },
          };
        });
        break;
      case 'transcript.append':
        setSessionCache(prev => {
          const rec = prev[msg.sessionId];
          if (!rec) { return prev; }
          const ids = new Set(rec.entries.map(e => e.id));
          const nextEntries = [...rec.entries];
          for (const item of msg.entries) {
            if (ids.has(item.id)) {
              const idx = nextEntries.findIndex(e => e.id === item.id);
              if (idx >= 0) { nextEntries[idx] = item; }
            } else {
              nextEntries.push(item);
            }
          }
          const nextTools = msg.tools ? { ...rec.tools, ...msg.tools } : rec.tools;
          const isVisible = activeIdRef.current === msg.sessionId || activeSideIdRef.current === msg.sessionId;
          const unread = rec.unread || !isVisible;
          return {
            ...prev,
            [msg.sessionId]: { ...rec, entries: nextEntries, tools: nextTools, unread },
          };
        });
        break;
      case 'transcript.appendText':
        setSessionCache(prev => {
          const rec = prev[msg.sessionId];
          if (!rec) { return prev; }
          const nextEntries = rec.entries.map(entry => {
            if (entry.id !== msg.entryId) { return entry; }
            if (entry.kind === 'assistant' || entry.kind === 'thought') {
              const base = entry.text.length >= msg.offset ? entry.text.slice(0, msg.offset) : entry.text;
              return { ...entry, text: base + msg.text };
            }
            return entry;
          });
          return { ...prev, [msg.sessionId]: { ...rec, entries: nextEntries } };
        });
        break;
      case 'transcript.revise':
        setSessionCache(prev => {
          const rec = prev[msg.sessionId];
          if (!rec) { return prev; }
          const nextEntries = rec.entries.map(entry =>
            entry.id === msg.entryId ? ({ ...entry, ...msg.patch } as TranscriptEntry) : entry,
          );
          return { ...prev, [msg.sessionId]: { ...rec, entries: nextEntries } };
        });
        break;
      case 'transcript.toolUpdate':
        setSessionCache(prev => {
          const rec = prev[msg.sessionId];
          if (!rec) { return prev; }
          return {
            ...prev,
            [msg.sessionId]: { ...rec, tools: { ...rec.tools, [msg.tool.toolCallId]: msg.tool } },
          };
        });
        setActiveDetailBySession(prev => {
          const cur = prev[msg.sessionId];
          if (!cur || cur.kind !== 'tool' || cur.tool.toolCallId !== msg.tool.toolCallId) { return prev; }
          return { ...prev, [msg.sessionId]: { id: cur.id, kind: 'tool', tool: msg.tool } };
        });
        setPinnedDetailsBySession(prev => {
          const list = prev[msg.sessionId];
          if (!list || !list.some(d => d.kind === 'tool' && d.tool.toolCallId === msg.tool.toolCallId)) { return prev; }
          return {
            ...prev,
            [msg.sessionId]: list.map(d =>
              d.kind === 'tool' && d.tool.toolCallId === msg.tool.toolCallId
                ? { id: d.id, kind: 'tool', tool: msg.tool }
                : d,
            ),
          };
        });
        break;
      case 'session.rewound':
        setSessionCache(prev => {
          const rec = prev[msg.sessionId];
          if (!rec) { return prev; }
          return {
            ...prev,
            [msg.sessionId]: { ...rec, entries: msg.snapshot.entries, tools: msg.snapshot.tools },
          };
        });
        setDraftTextBySession(prev => ({ ...prev, [msg.sessionId]: msg.text }));
        break;
      case 'draft.options':
        setDraftOptions(msg.options);
        break;
      case 'dirs.choices':
        setDirChoices(msg.choices);
        break;
      case 'dirs.picked':
        setPickingDir(false);
        setPickedDir({ path: msg.path, error: msg.error, seq: ++reqSeqRef.current });
        if (msg.error) {
          notify('系统目录选择器不可用，已切换为内置浏览');
        }
        break;
      case 'files.listed':
        if (browseReqIdRef.current === msg.requestId) {
          setBrowsePath(msg.path);
          setBrowseEntries(msg.entries);
        }
        setFilesByDir(prev => ({ ...prev, [msg.path]: msg.entries }));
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
  }, [notify]);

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

  const handleSelectCachedTab = useCallback((sessionId: string) => {
    setActiveSessionId(sessionId);
    setOpenTabIds(prev => (prev.includes(sessionId) ? prev : [...prev, sessionId]));
    setFindOpen(false);
    setFindQuery('');
    setSessionCache(prev => {
      const rec = prev[sessionId];
      if (!rec || !rec.unread) { return prev; }
      return { ...prev, [sessionId]: { ...rec, unread: false } };
    });
  }, []);

  const handleOpenSession = useCallback((item: WebSessionItem) => {
    setErrorBanner(null);
    setFindOpen(false);
    setFindQuery('');
    const existing = sessionCache[item.sessionId];
    if (existing && !existing.meta.readOnlyReason) {
      setActiveSessionId(item.sessionId);
      setOpenTabIds(prev => (prev.includes(item.sessionId) ? prev : [...prev, item.sessionId]));
      setSessionCache(prev => ({ ...prev, [item.sessionId]: { ...existing, unread: false } }));
      return;
    }

    setLoadingSession(true);
    setActiveSessionId(item.sessionId);
    setOpenTabIds(prev => (prev.includes(item.sessionId) ? prev : [...prev, item.sessionId]));
    setSessionCache(prev => ({
      ...prev,
      [item.sessionId]: {
        meta: {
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
        },
        entries: [],
        tools: {},
        unread: false,
      },
    }));
    send({
      type: 'session.open',
      agentName: item.agentName,
      sessionId: item.sessionId,
      cwd: item.cwd,
      title: item.title,
    });
  }, [send, sessionCache]);

  const handleCloseTab = useCallback((sessionId: string) => {
    setOpenTabIds(prev => {
      const idx = prev.indexOf(sessionId);
      const next = prev.filter(id => id !== sessionId);
      if (activeIdRef.current === sessionId) {
        const successor = next[idx] ?? next[idx - 1] ?? null;
        setActiveSessionId(successor);
      }
      return next;
    });
  }, []);

  const handleOpenSide = useCallback((sourceSessionId?: string, selectedText?: string) => {
    const targetId = sourceSessionId ?? activeIdRef.current;
    if (!targetId) { return; }
    const rec = sessionCache[targetId];
    if (!rec || rec.meta.readOnlyReason) {
      notify('只读会话无法启动 Side 临时对话');
      return;
    }
    const requestId = `side-${++reqSeqRef.current}`;
    send({ type: 'side.open', requestId, sourceSessionId: targetId, selectedText });
  }, [send, sessionCache, notify]);

  const handleCloseSide = useCallback((sideSessionId: string) => {
    send({ type: 'side.close', sessionId: sideSessionId });
  }, [send]);

  const handleOpenNewSheet = useCallback(() => {
    setNewSheetOpen(true);
    send({ type: 'dirs.list' });
  }, [send]);

  const handleOpenSettings = useCallback(() => {
    setSettingsOpen(true);
    send({ type: 'settings.get' });
  }, [send]);

  const handleQueryDraft = useCallback((agentName: string, providerId?: string) => {
    send({ type: 'draft.options', agentName, providerId });
  }, [send]);

  const handleRequestTreeDir = useCallback((path: string) => {
    const requestId = `tree-${++reqSeqRef.current}`;
    send({ type: 'files.list', requestId, path });
  }, [send]);

  const handleBrowseNewSessionDir = useCallback((path: string) => {
    const requestId = `browse-${++reqSeqRef.current}`;
    browseReqIdRef.current = requestId;
    send({ type: 'files.list', requestId, path });
  }, [send]);

  const handlePickNativeDir = useCallback((initialDir?: string) => {
    const requestId = `pick-${++reqSeqRef.current}`;
    setPickingDir(true);
    send({ type: 'dirs.pick', requestId, initialDir });
  }, [send]);

  const handlePreviewFile = useCallback((path: string) => {
    const requestId = `preview-${++reqSeqRef.current}`;
    setFilePreview({ path, loading: true });
    send({ type: 'file.preview', requestId, path });
  }, [send]);

  const handleInspectDetail = useCallback((item: DetailItem) => {
    const sid = activeIdRef.current;
    if (!sid) { return; }
    setActiveDetailBySession(prev => ({ ...prev, [sid]: item }));
    if (isDesktop) {
      userToggledRightRef.current = true;
      setRightPaneMode('details');
      setRightPaneOpen(true);
    }
  }, [isDesktop]);

  const handleTogglePinDetail = useCallback((item: DetailItem) => {
    const sid = activeIdRef.current;
    if (!sid) { return; }
    setPinnedDetailsBySession(prev => {
      const list = prev[sid] ?? [];
      const exists = list.some(d => d.id === item.id);
      return { ...prev, [sid]: exists ? list.filter(d => d.id !== item.id) : [item, ...list] };
    });
  }, []);

  const openTitleSheet = () => {
    if (!activeSession) { return; }
    const tab = readStoredMobileSheetTab();
    setMobileSheetTab(tab);
    if (tab === 'files' && activeSession.cwd && !filesByDir[activeSession.cwd]) {
      handleRequestTreeDir(activeSession.cwd);
    }
  };

  // Drag-resize left / side / right panes while preserving >= 360px for main column
  const startResize = (target: 'left' | 'side' | 'right', e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = target === 'left' ? sidebarWidth : target === 'side' ? sideWidth : rightPaneWidth;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      const winW = window.innerWidth;
      const leftW = sidebarVisible ? sidebarWidth : 0;
      const sideW = sideIds.length > 0 ? sideWidth : 0;
      const rightW = rightPaneOpen ? rightPaneWidth : 0;
      if (target === 'left') {
        const maxLeft = Math.min(420, Math.max(220, winW - sideW - rightW - MIN_MAIN_WIDTH));
        const next = clampWidth(startW + dx, 220, maxLeft);
        setSidebarWidth(next);
        localStorage.setItem('vac-web-left-w', String(next));
      } else if (target === 'side') {
        const maxSide = Math.min(680, Math.max(320, winW - leftW - rightW - MIN_MAIN_WIDTH));
        const next = clampWidth(startW - dx, 320, maxSide);
        setSideWidth(next);
        localStorage.setItem('vac-web-side-w', String(next));
      } else {
        const maxRight = Math.min(560, Math.max(260, winW - leftW - sideW - MIN_MAIN_WIDTH));
        const next = clampWidth(startW - dx, 260, maxRight);
        setRightPaneWidth(next);
        localStorage.setItem('vac-web-right-w', String(next));
      }
    };
    const onUp = () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const pendingApprovals = useMemo<PendingApprovalItem[]>(() => {
    const list: PendingApprovalItem[] = [];
    for (const [sid, rec] of Object.entries(sessionCache)) {
      if (rec.meta.readOnlyReason) { continue; }
      for (const entry of rec.entries) {
        if (entry.kind === 'permission' && entry.permission.status === 'pending') {
          list.push({
            kind: 'permission',
            sessionId: sid,
            sessionTitle: rec.meta.ephemeral ? `Side · ${rec.meta.sideOf?.parentTitle || rec.meta.title}` : rec.meta.title,
            entryId: entry.id,
            permission: entry.permission,
          });
        } else if (entry.kind === 'elicitation' && entry.elicitation.status === 'pending') {
          list.push({
            kind: 'elicitation',
            sessionId: sid,
            sessionTitle: rec.meta.ephemeral ? `Side · ${rec.meta.sideOf?.parentTitle || rec.meta.title}` : rec.meta.title,
            entryId: entry.id,
            elicitation: entry.elicitation,
          });
        }
      }
    }
    return list;
  }, [sessionCache]);

  const pendingSessionIds = useMemo(() => new Set(pendingApprovals.map(p => p.sessionId)), [pendingApprovals]);

  const openTabs = useMemo<OpenTabItem[]>(() => {
    return openTabIds
      .map(id => sessionCache[id])
      .filter((rec): rec is SessionCacheRecord => Boolean(rec))
      .map(rec => ({
        sessionId: rec.meta.sessionId,
        title: rec.meta.title,
        cwd: rec.meta.cwd,
        agentKind: rec.meta.agentKind,
        running: rec.meta.running,
        unread: rec.unread,
        hasPending: pendingSessionIds.has(rec.meta.sessionId),
      }));
  }, [openTabIds, sessionCache, pendingSessionIds]);

  const sideTabs = useMemo<SideTabSummary[]>(() => {
    return sideIds
      .map(id => sessionCache[id])
      .filter((rec): rec is SessionCacheRecord => Boolean(rec))
      .map(rec => ({
        sessionId: rec.meta.sessionId,
        title: rec.meta.title,
        agentKind: rec.meta.agentKind,
        running: rec.meta.running,
        hasPending: pendingSessionIds.has(rec.meta.sessionId),
        parentTitle: rec.meta.sideOf?.parentTitle || rec.meta.title,
      }));
  }, [sideIds, sessionCache, pendingSessionIds]);

  const anySideRunning = sideTabs.some(t => t.running);
  const anySidePending = sideTabs.some(t => t.hasPending);

  const handleTabContextMenu = (e: React.MouseEvent, tab: OpenTabItem) => {
    if (!isDesktop) { return; }
    e.preventDefault();
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          label: 'Copy working directory',
          disabled: !tab.cwd,
          onSelect: () => {
            void copyToClipboard(tab.cwd).then(ok => {
              if (ok) { notify('已复制工作目录'); }
            });
          },
        },
        {
          label: 'Copy session ID',
          onSelect: () => {
            void copyToClipboard(tab.sessionId).then(ok => {
              if (ok) { notify('已复制 Session ID'); }
            });
          },
        },
        { type: 'divider' },
        {
          label: 'Close tab',
          onSelect: () => handleCloseTab(tab.sessionId),
        },
      ],
    });
  };

  const handleLogout = async () => {
    await logout();
    setAuthenticated(false);
    setActiveSessionId(null);
    setOpenTabIds([]);
    setSideIds([]);
    setActiveSideId(null);
    setSideMobileOpen(false);
    setSessionCache({});
  };

  if (!authChecked) {
    return <div className="login-page"><div className="notice-line">加载中…</div></div>;
  }

  if (!authenticated) {
    return <LoginView onSuccess={() => setAuthenticated(true)} />;
  }

  const sideParentId = activeSideSession?.sideOf?.parentSessionId ?? activeSessionId ?? undefined;

  return (
    <div className="app-shell">
      {isDesktop && sidebarVisible && (
        <>
          <div style={{ width: sidebarWidth, flexShrink: 0, height: '100%' }}>
            <SessionListPanel
              variant="sidebar"
              sessions={sessions}
              activeSessionId={activeSessionId}
              mode={mode}
              onSelect={handleOpenSession}
              onRefresh={() => send({ type: 'sessions.list', refresh: true })}
              onNewSession={handleOpenNewSheet}
              onLogout={() => { void handleLogout(); }}
            />
          </div>
          <div className="resize-handle" onMouseDown={e => startResize('left', e)} />
        </>
      )}

      <div className="main-column">
        {isDesktop ? (
          <>
            <header className="desktop-header">
              <button
                type="button"
                className={`icon-btn sm ${sidebarVisible ? 'active-toggle' : ''}`}
                aria-label="切换左侧会话栏"
                title="切换左侧会话栏"
                onClick={() => setSidebarVisible(v => !v)}
              >
                <IconSidebar size={16} />
              </button>

              <div className="desktop-tabs-host">
                {openTabs.length > 0 ? (
                  <TabStrip
                    tabs={openTabs}
                    activeSessionId={activeSessionId}
                    mode={mode}
                    onSelect={handleSelectCachedTab}
                    onCloseTab={handleCloseTab}
                    onNewSession={handleOpenNewSheet}
                    onTabContextMenu={handleTabContextMenu}
                  />
                ) : (
                  <div className="desktop-header-empty">
                    <span>VAC Web</span>
                    <span className="desktop-header-count">
                      {wsStatus === 'open' ? `${sessions.length} 个本地会话` : '正在连接服务…'}
                    </span>
                  </div>
                )}
              </div>

              <div className="desktop-header-actions">
                {activeSession && (
                  <button
                    type="button"
                    className={`icon-btn sm ${findOpen ? 'active-toggle' : ''}`}
                    aria-label="搜索对话"
                    title="搜索对话 (Ctrl/Cmd+F)"
                    onClick={() => setFindOpen(v => !v)}
                  >
                    <IconSearch size={15} />
                  </button>
                )}

                <button
                  type="button"
                  className={`icon-btn sm ${rightPaneOpen ? 'active-toggle' : ''}`}
                  aria-label="切换右侧栏 (Outline / Details / Files)"
                  title="切换右侧栏（F7 切 Files）"
                  onClick={() => {
                    userToggledRightRef.current = true;
                    setRightPaneOpen(v => !v);
                  }}
                >
                  <IconRightPane size={16} />
                  {pinnedDetails.length > 0 && !rightPaneOpen && <span className="badge-dot" />}
                </button>

                <button
                  type="button"
                  className="icon-btn sm"
                  aria-label="设置"
                  title="设置"
                  onClick={handleOpenSettings}
                >
                  <IconSettings size={15} />
                </button>
              </div>
            </header>

            {activeSession && (
              <div className="context-strip">
                <button
                  type="button"
                  className="context-strip-main"
                  title="点击查看会话详情"
                  onClick={openTitleSheet}
                >
                  <span className={`agent-dot ${activeSession.agentKind}`} />
                  <span className="context-strip-agent">{activeSession.baseAgentName}</span>
                  {activeSession.providerName && (
                    <span className="tag">{activeSession.providerName}</span>
                  )}
                  <span className="context-strip-sep">·</span>
                  <span className="context-strip-cwd" title={activeSession.cwd}>{activeSession.cwd}</span>
                </button>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  {activeSession.running && <span className="tag running">运行中</span>}
                  {canOpenSideForActive && (
                    <button
                      type="button"
                      className="context-side-btn"
                      title="开启临时 Side 分叉对话（不入历史，或输入 /side）"
                      onClick={() => handleOpenSide(activeSession.sessionId)}
                    >
                      <IconSplit size={12} />
                      <span>Side</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </>
        ) : (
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
              <IconMenu size={18} />
              {hasNewSessions && <span className="badge-dot" />}
            </button>

            <button
              type="button"
              className="topbar-title"
              onClick={openTitleSheet}
            >
              <div className="topbar-title-main">
                {activeSession ? activeSession.title : 'VAC Web'}
              </div>
              <div className="topbar-title-sub">
                {activeSession ? (
                  <>
                    <span className={`agent-dot ${activeSession.agentKind}`} />
                    <span>{activeSession.baseAgentName}</span>
                    <span>·</span>
                    <span>{shortDir(activeSession.cwd)}</span>
                  </>
                ) : (
                  <span>{wsStatus === 'open' ? `${sessions.length} 个本地会话` : '正在连接服务…'}</span>
                )}
              </div>
            </button>

            {mode === 'full' && (
              <button type="button" className="icon-btn" aria-label="新建对话" onClick={handleOpenNewSheet}>
                <IconPlus size={18} />
              </button>
            )}

            <div className="more-menu-wrap" ref={moreMenuRef}>
              <button
                type="button"
                className={`icon-btn ${mobileMoreOpen ? 'active-toggle' : ''}`}
                aria-label="更多操作"
                onClick={() => setMobileMoreOpen(v => !v)}
              >
                <IconMore size={18} />
              </button>
              {mobileMoreOpen && (
                <div className="more-menu">
                  {activeSession && (
                    <>
                      {canOpenSideForActive && (
                        <button
                          type="button"
                          className="more-menu-item"
                          onClick={() => {
                            setMobileMoreOpen(false);
                            handleOpenSide(activeSession.sessionId);
                          }}
                        >
                          <IconSplit size={14} />
                          <span>打开 Side 临时对话</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="more-menu-item"
                        onClick={() => {
                          setMobileMoreOpen(false);
                          setFindOpen(v => !v);
                        }}
                      >
                        <IconSearch size={14} />
                        <span>搜索当前对话</span>
                      </button>
                      <button
                        type="button"
                        className="more-menu-item"
                        onClick={() => {
                          setMobileMoreOpen(false);
                          setMobileSheetTab('outline');
                        }}
                      >
                        <IconRightPane size={14} />
                        <span>大纲 Outline</span>
                      </button>
                      <button
                        type="button"
                        className="more-menu-item"
                        onClick={() => {
                          setMobileMoreOpen(false);
                          setMobileSheetTab('files');
                          if (activeSession.cwd && !filesByDir[activeSession.cwd]) {
                            handleRequestTreeDir(activeSession.cwd);
                          }
                        }}
                      >
                        <IconSidebar size={14} />
                        <span>文件树 Files</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="more-menu-item"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      handleOpenSettings();
                    }}
                  >
                    <IconSettings size={14} />
                    <span>设置</span>
                  </button>
                </div>
              )}
            </div>
          </header>
        )}

        <FindBar
          open={findOpen}
          query={findQuery}
          matchCount={findMatches.length}
          activeIndex={safeFindIdx}
          onQueryChange={q => { setFindQuery(q); setFindIndex(0); }}
          onStep={delta => {
            if (findMatches.length === 0) { return; }
            setFindIndex(i => (i + delta + findMatches.length) % findMatches.length);
          }}
          onClose={() => { setFindOpen(false); setFindQuery(''); }}
        />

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
          isDesktop={isDesktop}
          sidebarVisible={sidebarVisible}
          selectedToolId={isDesktop ? activeDetail?.id ?? null : null}
          jumpTarget={jumpTarget}
          findMatchIds={findMatchSet}
          findActiveEntryId={findActiveEntryId}
          onOpenSession={handleOpenSession}
          onNewSession={handleOpenNewSheet}
          onInspectDetail={handleInspectDetail}
          onPreviewFile={handlePreviewFile}
          onPreviewImage={(src, name) => setLightboxImage({ src, name })}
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
          onOpenSide={selectedText => handleOpenSide(activeSession?.sessionId, selectedText)}
          onOpenContextMenu={setContextMenu}
          onNotify={notify}
        />

        <PendingApprovalBar
          items={pendingApprovals}
          activeSessionId={activeSessionId}
          readonly={mode === 'readonly' || Boolean(activeSession?.readOnlyReason)}
          onJumpToEntry={entryId => setJumpTarget({ entryId, seq: ++jumpSeqRef.current })}
          onSwitchSession={sid => {
            if (sideIds.includes(sid)) {
              setActiveSideId(sid);
              setSideMobileOpen(true);
            } else {
              handleSelectCachedTab(sid);
            }
          }}
          onAnswerPermission={(sid, promptId, optionId) => {
            send({ type: 'permission.answer', sessionId: sid, promptId, optionId });
          }}
        />

        <Composer
          session={activeSession}
          mode={mode}
          isDesktop={isDesktop}
          draftText={activeSessionId ? (draftTextBySession[activeSessionId] ?? '') : ''}
          draftImages={activeSessionId ? (draftImagesBySession[activeSessionId] ?? []) : []}
          onDraftTextChange={text => {
            if (!activeSessionId) { return; }
            setDraftTextBySession(prev => ({ ...prev, [activeSessionId]: text }));
          }}
          onDraftImagesUpdate={updater => {
            if (!activeSessionId) { return; }
            setDraftImagesBySession(prev => ({
              ...prev,
              [activeSessionId]: updater(prev[activeSessionId] ?? []),
            }));
          }}
          onSend={(text, images) => {
            if (!activeSession) { return; }
            // Exact `/side` command opens an ephemeral Side Chat instead of sending as a prompt (mirrors VAC extension v1.26.0)
            if (text.trim() === '/side' && images.length === 0) {
              handleOpenSide(activeSession.sessionId);
              return;
            }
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
          onOpenUsageInfo={() => setMobileSheetTab('info')}
          onOpenSide={activeSession ? () => handleOpenSide(activeSession.sessionId) : undefined}
        />

        {/* Mobile minimized Side floating pill */}
        {!isDesktop && sideTabs.length > 0 && !sideMobileOpen && (
          <button
            type="button"
            className="side-floating-pill"
            onClick={() => setSideMobileOpen(true)}
          >
            <IconSplit size={14} />
            <span>Side ({sideTabs.length})</span>
            {anySidePending && <span className="tab-dot warn" />}
            {!anySidePending && anySideRunning && <span className="tab-dot run" />}
          </button>
        )}
      </div>

      {/* Desktop Split Side Chat Pane */}
      {isDesktop && sideTabs.length > 0 && activeSideSession && (
        <>
          <div className="resize-handle" onMouseDown={e => startResize('side', e)} />
          <div style={{ width: sideWidth, flexShrink: 0, height: '100%' }}>
            <SidePane
              variant="split"
              tabs={sideTabs}
              activeSideId={activeSideId}
              session={activeSideSession}
              entries={sideEntries}
              tools={sideTools}
              quote={activeSideId ? (sideQuotes[activeSideId] ?? null) : null}
              draftText={activeSideId ? (draftTextBySession[activeSideId] ?? '') : ''}
              draftImages={activeSideId ? (draftImagesBySession[activeSideId] ?? []) : []}
              mode={mode}
              isDesktop={isDesktop}
              canCreateAnother={canOpenSideForActive}
              selectedDetailId={activeDetail?.id ?? null}
              onSelectSide={setActiveSideId}
              onCreateAnother={() => handleOpenSide(sideParentId)}
              onCloseSide={handleCloseSide}
              onMinimizeMobile={() => setSideMobileOpen(false)}
              onClearQuote={() => activeSideId && setSideQuotes(prev => ({ ...prev, [activeSideId]: null }))}
              onDraftTextChange={text => activeSideId && setDraftTextBySession(prev => ({ ...prev, [activeSideId]: text }))}
              onDraftImagesUpdate={updater => activeSideId && setDraftImagesBySession(prev => ({ ...prev, [activeSideId]: updater(prev[activeSideId] ?? []) }))}
              onSend={(text, images) => activeSideId && send({ type: 'prompt.send', sessionId: activeSideId, text, images })}
              onCancel={() => activeSideId && send({ type: 'prompt.cancel', sessionId: activeSideId })}
              onSetConfig={(configId, value) => activeSideId && send({ type: 'config.set', sessionId: activeSideId, configId, value })}
              onSetSubagentModel={modelId => activeSideId && send({ type: 'subagentModel.set', sessionId: activeSideId, modelId })}
              onInspectDetail={handleInspectDetail}
              onPreviewFile={handlePreviewFile}
              onPreviewImage={(src, name) => setLightboxImage({ src, name })}
              onAnswerPermission={(promptId, optionId) => activeSideId && send({ type: 'permission.answer', sessionId: activeSideId, promptId, optionId })}
              onSubmitElicitation={(promptId, action, content) => activeSideId && send({ type: 'elicitation.submit', sessionId: activeSideId, requestId: promptId, action, content })}
              onRewind={entryId => activeSideId && send({ type: 'session.rewind', sessionId: activeSideId, entryId })}
              onOpenContextMenu={setContextMenu}
              onNotify={notify}
            />
          </div>
        </>
      )}

      {isDesktop && rightPaneOpen && (
        <>
          <div className="resize-handle" onMouseDown={e => startResize('right', e)} />
          <div style={{ width: rightPaneWidth, flexShrink: 0, height: '100%' }}>
            <RightPane
              mode={rightPaneMode}
              onModeChange={setRightPaneMode}
              onClose={() => {
                userToggledRightRef.current = true;
                setRightPaneOpen(false);
              }}
              session={activeSession}
              entries={entries}
              activeDetail={activeDetail}
              pinnedDetails={pinnedDetails}
              onTogglePinDetail={handleTogglePinDetail}
              onClearActiveDetail={() => {
                if (activeSessionId) {
                  setActiveDetailBySession(prev => ({ ...prev, [activeSessionId]: null }));
                }
              }}
              onJumpToEntry={entryId => setJumpTarget({ entryId, seq: ++jumpSeqRef.current })}
              filesByDir={filesByDir}
              onRequestDir={handleRequestTreeDir}
              onPreviewFile={handlePreviewFile}
              onOpenContextMenu={setContextMenu}
              onNotify={notify}
            />
          </div>
        </>
      )}

      {/* Mobile Full-height Side Chat Overlay */}
      {!isDesktop && sideMobileOpen && sideTabs.length > 0 && activeSideSession && (
        <SidePane
          variant="sheet"
          tabs={sideTabs}
          activeSideId={activeSideId}
          session={activeSideSession}
          entries={sideEntries}
          tools={sideTools}
          quote={activeSideId ? (sideQuotes[activeSideId] ?? null) : null}
          draftText={activeSideId ? (draftTextBySession[activeSideId] ?? '') : ''}
          draftImages={activeSideId ? (draftImagesBySession[activeSideId] ?? []) : []}
          mode={mode}
          isDesktop={isDesktop}
          canCreateAnother={canOpenSideForActive}
          onSelectSide={setActiveSideId}
          onCreateAnother={() => handleOpenSide(sideParentId)}
          onCloseSide={handleCloseSide}
          onMinimizeMobile={() => setSideMobileOpen(false)}
          onClearQuote={() => activeSideId && setSideQuotes(prev => ({ ...prev, [activeSideId]: null }))}
          onDraftTextChange={text => activeSideId && setDraftTextBySession(prev => ({ ...prev, [activeSideId]: text }))}
          onDraftImagesUpdate={updater => activeSideId && setDraftImagesBySession(prev => ({ ...prev, [activeSideId]: updater(prev[activeSideId] ?? []) }))}
          onSend={(text, images) => activeSideId && send({ type: 'prompt.send', sessionId: activeSideId, text, images })}
          onCancel={() => activeSideId && send({ type: 'prompt.cancel', sessionId: activeSideId })}
          onSetConfig={(configId, value) => activeSideId && send({ type: 'config.set', sessionId: activeSideId, configId, value })}
          onSetSubagentModel={modelId => activeSideId && send({ type: 'subagentModel.set', sessionId: activeSideId, modelId })}
          onInspectDetail={handleInspectDetail}
          onPreviewFile={handlePreviewFile}
          onPreviewImage={(src, name) => setLightboxImage({ src, name })}
          onAnswerPermission={(promptId, optionId) => activeSideId && send({ type: 'permission.answer', sessionId: activeSideId, promptId, optionId })}
          onSubmitElicitation={(promptId, action, content) => activeSideId && send({ type: 'elicitation.submit', sessionId: activeSideId, requestId: promptId, action, content })}
          onRewind={entryId => activeSideId && send({ type: 'session.rewind', sessionId: activeSideId, entryId })}
          onNotify={notify}
        />
      )}

      {!isDesktop && (
        <SessionDrawer
          open={drawerOpen}
          sessions={sessions}
          activeSessionId={activeSessionId}
          mode={mode}
          onClose={() => setDrawerOpen(false)}
          onSelect={handleOpenSession}
          onRefresh={() => send({ type: 'sessions.list', refresh: true })}
          onNewSession={handleOpenNewSheet}
          onLogout={() => { void handleLogout(); }}
        />
      )}

      <NewSessionSheet
        open={newSheetOpen}
        isDesktop={isDesktop}
        agents={agents}
        defaultAgent={defaultAgent}
        draftOptions={draftOptions}
        dirChoices={dirChoices}
        pickedDir={pickedDir}
        pickingDir={pickingDir}
        browsePath={browsePath}
        browseEntries={browseEntries}
        onClose={() => setNewSheetOpen(false)}
        onQueryDraft={handleQueryDraft}
        onPickNativeDir={handlePickNativeDir}
        onBrowseDir={handleBrowseNewSessionDir}
        onToggleFavoriteDir={(path, favorite) => send({ type: 'dirs.favorite', path, favorite })}
        onCreate={params => {
          setErrorBanner(null);
          setLoadingSession(true);
          send({ type: 'session.create', ...params });
        }}
      />

      <SettingsSheet
        open={settingsOpen}
        settings={settings}
        theme={theme}
        onThemeChange={setTheme}
        onClose={() => setSettingsOpen(false)}
        onSave={patch => send({ type: 'settings.save', patch })}
      />

      {mobileSheetTab && activeSession && (
        <div className="sheet-backdrop" onClick={() => setMobileSheetTab(null)}>
          <div className="sheet full" onClick={e => e.stopPropagation()}>
            <div className="sheet-head">
              <div className="right-pane-tabs">
                <button
                  type="button"
                  className={`rp-tab ${mobileSheetTab === 'info' ? 'active' : ''}`}
                  onClick={() => setMobileSheetTab('info')}
                >
                  会话详情
                </button>
                {!isDesktop && (
                  <>
                    <button
                      type="button"
                      className={`rp-tab ${mobileSheetTab === 'outline' ? 'active' : ''}`}
                      onClick={() => setMobileSheetTab('outline')}
                    >
                      Outline
                    </button>
                    <button
                      type="button"
                      className={`rp-tab ${mobileSheetTab === 'files' ? 'active' : ''}`}
                      onClick={() => {
                        setMobileSheetTab('files');
                        if (activeSession.cwd && !filesByDir[activeSession.cwd]) {
                          handleRequestTreeDir(activeSession.cwd);
                        }
                      }}
                    >
                      Files
                    </button>
                  </>
                )}
              </div>
              <button type="button" className="icon-btn sm" title="关闭 (Esc)" onClick={() => setMobileSheetTab(null)}>
                <IconClose size={16} />
              </button>
            </div>

            {mobileSheetTab === 'info' && (
              <div className="sheet-body" style={{ fontSize: 13 }}>
                {!isDesktop && (
                  <div className="sheet-tabs-section">
                    <div className="sheet-section-title">已打开的会话 ({openTabs.length})</div>
                    <div className="sheet-tab-list">
                      {openTabs.map(tab => {
                        const isActive = tab.sessionId === activeSession.sessionId;
                        return (
                          <div key={tab.sessionId} className={`sheet-tab-row ${isActive ? 'active' : ''}`}>
                            <button
                              type="button"
                              className="sheet-tab-row-main"
                              title={tab.title}
                              onClick={() => {
                                handleSelectCachedTab(tab.sessionId);
                                setMobileSheetTab(null);
                              }}
                            >
                              <span className={`agent-dot ${tab.agentKind}`} />
                              <span className="sheet-tab-row-title">{tab.title}</span>
                              {tab.hasPending && <span className="tag pc">待审批</span>}
                              {!tab.hasPending && tab.running && <span className="tag running">运行中</span>}
                              {!tab.hasPending && !tab.running && tab.unread && !isActive && <span className="tag">未读</span>}
                              {isActive && <span className="tag">当前</span>}
                            </button>
                            <button
                              type="button"
                              className="icon-btn xs"
                              title="移除页签"
                              aria-label={`移除页签 ${tab.title}`}
                              onClick={() => {
                                handleCloseTab(tab.sessionId);
                                if (isActive) { setMobileSheetTab(null); }
                              }}
                            >
                              <IconClose size={13} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div style={{ wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                  <strong>标题：</strong>{activeSession.title}
                </div>
                <div style={{ wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                  <strong>Agent：</strong>{activeSession.agentName}
                </div>
                <div style={{ wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                  <strong>目录：</strong>{activeSession.cwd}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span><strong>Session ID：</strong><code>{activeSession.sessionId}</code></span>
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => {
                      void copyToClipboard(activeSession.sessionId).then(ok => {
                        notify(ok ? '已复制 Session ID' : '复制失败，请手动选择');
                      });
                    }}
                  >
                    <IconCopy size={12} style={{ marginRight: 4, verticalAlign: -1 }} />
                    复制
                  </button>
                </div>
                {activeSession.usage && activeSession.usage.size > 0 && (
                  <div>
                    <strong>上下文用量：</strong>
                    {formatTokens(activeSession.usage.used)} / {formatTokens(activeSession.usage.size)}
                    {' '}({Math.round((activeSession.usage.used / activeSession.usage.size) * 100)}%)
                    {activeSession.usage.costAmount !== undefined && ` · $${activeSession.usage.costAmount.toFixed(4)}`}
                  </div>
                )}
              </div>
            )}

            {!isDesktop && (mobileSheetTab === 'outline' || mobileSheetTab === 'files') && (
              <div className="sheet-body" style={{ padding: 0 }}>
                <RightPane
                  hideHeader
                  mode={mobileSheetTab}
                  onModeChange={m => setMobileSheetTab(m === 'files' ? 'files' : 'outline')}
                  onClose={() => setMobileSheetTab(null)}
                  session={activeSession}
                  entries={entries}
                  activeDetail={activeDetail}
                  pinnedDetails={pinnedDetails}
                  onTogglePinDetail={handleTogglePinDetail}
                  onClearActiveDetail={() => undefined}
                  onJumpToEntry={entryId => {
                    setMobileSheetTab(null);
                    setJumpTarget({ entryId, seq: ++jumpSeqRef.current });
                  }}
                  filesByDir={filesByDir}
                  onRequestDir={handleRequestTreeDir}
                  onPreviewFile={handlePreviewFile}
                  onNotify={notify}
                />
              </div>
            )}
          </div>
        </div>
      )}

      <ToolDetailSheet
        detail={isDesktop ? null : activeDetail}
        filePreview={filePreview}
        onCloseDetail={() => {
          if (activeSessionId) {
            setActiveDetailBySession(prev => ({ ...prev, [activeSessionId]: null }));
          }
        }}
        onCloseFile={() => setFilePreview(null)}
        onPreviewFile={handlePreviewFile}
        onNotify={notify}
      />

      {lightboxImage && (
        <div className="lightbox-backdrop" onClick={() => setLightboxImage(null)}>
          <div className="lightbox-inner" onClick={e => e.stopPropagation()}>
            <div className="lightbox-bar">
              <span>{lightboxImage.name || '图片预览'}</span>
              <button type="button" className="icon-btn sm" onClick={() => setLightboxImage(null)}>
                <IconClose size={16} />
              </button>
            </div>
            <img src={lightboxImage.src} alt={lightboxImage.name || 'preview'} />
          </div>
        </div>
      )}

      <ContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} />

      {toast && <div className="toast-pill">{toast}</div>}
    </div>
  );
}
