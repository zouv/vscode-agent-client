import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import type {
  ContentBlock,
  SessionConfigOption,
  SessionNotification,
  ToolCall,
  ToolCallUpdate,
} from '@agentclientprotocol/sdk/unstable';

import { profileFor, type AgentKind } from '../agents/AgentProfile';
import { providerApplies, providerSessionEnv } from '../agents/ProviderRouting';
import {
  normalizeAgentConfigs,
  resolveAgentConfig,
  resolveAgentCustomModels,
  resolveAgentForProvider,
  resolveAgentKind,
  resolveAgentNames,
  resolveBaseAgentName,
  resolvePrimaryAgentName,
  resolveProviderOfAgent,
  resolveProvidersForAgent,
} from '../config/AgentConfigCore';
import { resolveApiKey } from '../config/ModelProviders';
import { AgentConnector, SESSION_CLOSE_TIMEOUT_MS, SESSION_LOAD_TIMEOUT_MS } from '../core/AgentConnector';
import { AgentManager } from '../core/AgentManager';
import { ConnectionCore, type ConnectionInfo } from '../core/ConnectionCore';
import { SessionStore } from '../core/SessionStore';
import type { SessionInfo } from '../core/types';
import {
  ElicitationBridge,
  type ElicitationContent,
  type ElicitationState,
} from '../handlers/ElicitationBridge';
import { PermissionBridge, type PermissionState } from '../handlers/PermissionBridge';
import { SessionUpdateHandler } from '../handlers/SessionUpdateHandler';
import { toContentView, type ContentBlockView } from '../ui/chat/content/contentBlocks';
import type { ModelProviderChoice } from '../ui/chat/protocol';
import { isCompactSummaryText } from '../ui/chat/transcript/compaction';
import { SessionCursorStore, type CursorUpdateWire } from '../ui/chat/transcript/SessionCursors';
import { ToolInvocationStore } from '../ui/chat/transcript/ToolInvocationStore';
import { TranscriptStore } from '../ui/chat/transcript/TranscriptStore';
import type { ToolInvocation } from '../ui/chat/transcript/types';
import { ContextStats } from '../ui/chat/usage/ContextStats';
import { log, logError } from '../utils/LogCore';
import type { WebConfigStore, WebVacSettings } from './configStore';
import {
  NodeElicitationHandler,
  NodeFileSystemHandler,
  NodePermissionHandler,
  NodeTerminalHandler,
} from './nodeHandlers';
import type {
  WebAgentChoice,
  WebDirectoryChoices,
  WebDraftOptions,
  WebFileTreeEntry,
  WebImageAttachment,
  WebServerMessage,
  WebSessionItem,
  WebSessionMeta,
  WebToolView,
  WebTranscriptSnapshot,
} from './protocol';
import { DiskSessionWatcher, readDiskTranscript } from './sessionWatcher';

const MAX_PREVIEW_BYTES = 256 * 1024;

export function isSessionInUseError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /in use by another/i.test(msg);
}

function toToolView(inv: ToolInvocation): WebToolView {
  const elapsedMs = inv.endedAt !== undefined ? Math.max(0, inv.endedAt - inv.startedAt) : undefined;
  return {
    toolCallId: inv.toolCallId,
    title: inv.title,
    kind: inv.kind,
    status: inv.status,
    description: inv.description,
    elapsedMs,
    locations: inv.locations,
    content: inv.content,
    rawInput: inv.rawInput,
    rawOutput: inv.rawOutput,
  };
}

function parseDataUrl(dataUrl: string): { mimeType: string; data: string } | null {
  const match = /^data:([^;]+);base64,(.+)$/s.exec(dataUrl);
  if (!match) { return null; }
  return { mimeType: match[1], data: match[2] };
}

function isHostInjectedUserText(text: string): boolean {
  const t = text.trim();
  return t.startsWith('<task-notification>') || t.startsWith('<system-reminder>');
}

export interface WebRuntimeOptions {
  claudeProjectsDir?: string;
  codexSessionsDir?: string;
  pollIntervalMs?: number;
}

/**
 * Pure-Node session orchestrator for the standalone mobile Web server.
 * Reuses VAC's core ACP connection/agent/profile/transcript/bridge modules with zero `vscode` imports.
 */
export class WebSessionRuntime extends EventEmitter {
  readonly agentManager: AgentManager;
  readonly sessionUpdates = new SessionUpdateHandler();
  readonly permissionBridge = new PermissionBridge();
  readonly elicitationBridge = new ElicitationBridge();
  readonly connections: ConnectionCore<NodeTerminalHandler>;
  readonly connector: AgentConnector<NodeTerminalHandler>;
  readonly store = new SessionStore();
  readonly transcripts: TranscriptStore;
  readonly tools = new ToolInvocationStore();
  readonly cursors = new SessionCursorStore();
  readonly contextStats = new ContextStats();
  readonly watcher: DiskSessionWatcher;

  private readonly loadingSessions = new Set<string>();
  private readonly inFlightTurns = new Set<string>();
  private readonly openings = new Map<string, Promise<{ session: WebSessionMeta; snapshot: WebTranscriptSnapshot }>>();
  private readonly readOnlySessions = new Map<string, { agentName: string; cwd: string; title?: string; filePath: string; mtimeMs: number; readOnlyReason: string }>();
  private readonly subagentModels = new Map<string, string>();
  private readonly sessionUpdatedAt = new Map<string, string>();
  private readonly permissionEntries = new Map<string, { sessionId: string; entryId: string }>();
  private readonly elicitationEntries = new Map<string, { sessionId: string; entryId: string }>();
  private readonly toolEntries = new Map<string, Map<string, string>>();
  private readonly agentListedSessions = new Map<string, WebSessionItem[]>();
  private disposed = false;

  constructor(
    readonly configStore: WebConfigStore,
    options: WebRuntimeOptions = {},
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {
    super();

    this.agentManager = new AgentManager(configStore.homeDir);
    this.transcripts = new TranscriptStore((sessionId, removed) => {
      for (const entry of removed) {
        if (entry.kind === 'tool') {
          this.tools.remove(sessionId, entry.toolCallId);
        }
      }
    });

    this.connections = new ConnectionCore<NodeTerminalHandler>(this.sessionUpdates, {
      clientName: 'vac-web',
      getInitializeTimeoutMs: () => 60_000,
      createHandlers: () => {
        const terminals = new NodeTerminalHandler();
        return {
          terminals,
          handlers: {
            fs: new NodeFileSystemHandler(),
            terminal: terminals,
            permission: new NodePermissionHandler(
              this.permissionBridge,
              () => this.configStore.readSettings().autoApprovePermissions,
            ),
            sessionUpdate: this.sessionUpdates,
            elicitation: new NodeElicitationHandler(this.elicitationBridge),
          },
        };
      },
    });

    this.connector = new AgentConnector(this.agentManager, this.connections, {
      resolveCwd: () => this.defaultCwd(),
      resolveConfig: name => resolveAgentConfig(name, this.configStore.agentSnapshot(), this.env),
      onConnected: agentName => {
        this.broadcast({ type: 'connection.state', agentName, state: 'connected' });
        this.broadcastSessions();
      },
    });

    this.watcher = new DiskSessionWatcher({
      claudeProjectsDir: options.claudeProjectsDir,
      codexSessionsDir: options.codexSessionsDir,
      pollIntervalMs: options.pollIntervalMs,
    }, this.env);

    this.wireBridges();
    this.wireEvents();
  }

  async start(): Promise<void> {
    await this.watcher.start();
    this.watcher.onChange(() => {
      this.broadcastSessions();
      void this.refreshReadOnlySessions();
    });
  }

  private async refreshReadOnlySessions(): Promise<void> {
    for (const [sessionId, ro] of Array.from(this.readOnlySessions.entries())) {
      if (this.store.has(sessionId)) {
        this.readOnlySessions.delete(sessionId);
        continue;
      }
      const disk = this.watcher.findSession(sessionId);
      if (!disk || disk.mtimeMs === ro.mtimeMs) { continue; }
      ro.mtimeMs = disk.mtimeMs;
      ro.filePath = disk.filePath;
      try {
        const snapshot = await readDiskTranscript(disk.filePath, sessionId, disk.agentKind);
        const meta = this.readOnlyMetaOf(sessionId, ro.agentName, disk.cwd || ro.cwd, disk.title || ro.title, ro.readOnlyReason);
        this.broadcast({ type: 'session.opened', session: meta, snapshot });
      } catch (err) {
        logError(`WebSessionRuntime: refresh read-only replay failed for ${sessionId}`, err);
      }
    }
  }

  onMessage(listener: (msg: WebServerMessage) => void): () => void {
    this.on('message', listener);
    return () => this.off('message', listener);
  }

  private broadcast(msg: WebServerMessage): void {
    if (this.disposed) { return; }
    this.emit('message', msg);
  }

  private broadcastSessions(): void {
    this.broadcast({
      type: 'sessions.updated',
      sessions: this.getSessionList(),
      agents: this.getAgentChoices(),
    });
  }

  private wireBridges(): void {
    this.permissionBridge.setPresenter({
      canPresent: sessionId => this.store.has(sessionId),
      show: (state: PermissionState) => {
        const entry = this.transcripts.appendPermission(state.sessionId, state);
        if (!entry) { return; }
        this.permissionEntries.set(state.promptId, { sessionId: state.sessionId, entryId: entry.id });
        if (!this.loadingSessions.has(state.sessionId)) {
          this.broadcast({ type: 'transcript.append', sessionId: state.sessionId, entries: [entry] });
        }
      },
      update: (state: PermissionState) => {
        const ref = this.permissionEntries.get(state.promptId);
        if (!ref) { return; }
        this.transcripts.patch(ref.sessionId, ref.entryId, { permission: state });
        if (!this.loadingSessions.has(ref.sessionId)) {
          this.broadcast({
            type: 'transcript.revise',
            sessionId: ref.sessionId,
            entryId: ref.entryId,
            patch: { permission: state },
          });
        }
        if (state.status === 'selected' || state.status === 'cancelled') {
          this.permissionEntries.delete(state.promptId);
        }
      },
    });

    this.elicitationBridge.setPresenter({
      canPresent: sessionId => this.store.has(sessionId),
      show: (state: ElicitationState) => {
        const entry = this.transcripts.appendElicitation(state.sessionId, state);
        if (!entry) { return; }
        this.elicitationEntries.set(state.promptId, { sessionId: state.sessionId, entryId: entry.id });
        if (!this.loadingSessions.has(state.sessionId)) {
          this.broadcast({ type: 'transcript.append', sessionId: state.sessionId, entries: [entry] });
        }
      },
      update: (state: ElicitationState) => {
        const ref = this.elicitationEntries.get(state.promptId);
        if (!ref) { return; }
        this.transcripts.appendElicitation(ref.sessionId, state);
        if (!this.loadingSessions.has(ref.sessionId)) {
          this.broadcast({
            type: 'transcript.revise',
            sessionId: ref.sessionId,
            entryId: ref.entryId,
            patch: { elicitation: state },
          });
        }
        if (state.status !== 'pending' && state.status !== 'deferred') {
          this.elicitationEntries.delete(state.promptId);
        }
      },
    });
  }

  private wireEvents(): void {
    this.sessionUpdates.addListener(notification => this.handleSessionUpdate(notification));

    this.agentManager.on('agent-runtime-progress', (evt: { agentName: string; message: string; phase: 'preparing' | 'starting' }) => {
      this.broadcast({
        type: 'connection.state',
        agentName: evt.agentName,
        state: evt.phase === 'starting' ? 'connecting' : 'preparing',
        message: evt.message,
      });
    });

    this.agentManager.on('agent-closed', (evt: { agentId: string; code: number | null; signal: string | null }) => {
      this.handleAgentGone(evt.agentId, `Agent exited (code=${evt.code ?? 'null'}, signal=${evt.signal ?? 'null'})`);
    });

    this.connections.onConnectionLost(agentId => {
      this.handleAgentGone(agentId, 'ACP connection closed');
    });
  }

  private handleAgentGone(agentId: string, reason: string): void {
    const agentName = this.connector.nameOf(agentId);
    if (!agentName) { return; }
    this.connector.detach(agentName);
    this.connections.removeConnection(agentId);
    const closedSessions: SessionInfo[] = [];
    for (const session of this.store.all()) {
      if (session.agentId === agentId) {
        closedSessions.push(session);
      }
    }
    for (const session of closedSessions) {
      const sid = session.sessionId;
      this.permissionBridge.cancelSession(sid);
      this.elicitationBridge.cancelSession(sid);
      this.inFlightTurns.delete(sid);
      this.store.remove(sid);
      if (session.sideChat || session.ephemeral) {
        this.transcripts.drop(sid);
        this.tools.drop(sid);
        this.toolEntries.delete(sid);
        this.cursors.clear(sid);
        this.broadcast({ type: 'side.closed', sessionId: sid, reason });
      } else {
        this.broadcast({ type: 'session.closed', sessionId: sid, reason });
      }
    }
    this.transcripts.setLiveSessionIds(this.store.all().map(s => s.sessionId));
    this.broadcast({ type: 'connection.state', agentName, state: 'failed', message: reason });
    this.broadcastSessions();
  }

  defaultCwd(): string {
    const configured = this.configStore.readSettings().defaultWorkingDirectory;
    if (configured && existsSync(configured)) { return configured; }
    const recent = this.configStore.getRecentDirs().find(d => existsSync(d));
    if (recent) { return recent; }
    return homedir();
  }

  getAgentChoices(): WebAgentChoice[] {
    const snap = this.configStore.agentSnapshot();
    const configs = normalizeAgentConfigs(snap.agents);
    return resolveAgentNames(snap).map(name => {
      const kind = resolveAgentKind(name, snap);
      const profile = profileFor(kind);
      return {
        name,
        label: configs[name]?.displayName || name,
        kind,
        connected: this.connector.isConnected(name),
        liveProviderSwitch: profile.liveProviderSwitch,
        customModelsSupported: profile.customModels,
        subagentModelsSupported: profile.subagentModel,
        messageFork: profile.messageFork,
      };
    });
  }

  getDefaultAgent(): string | null {
    return resolvePrimaryAgentName(this.configStore.agentSnapshot()) ?? null;
  }

  private defaultAgentNameForKind(kind: AgentKind): string {
    const snap = this.configStore.agentSnapshot();
    const names = resolveAgentNames(snap);
    const matched = names.find(name => resolveAgentKind(name, snap) === kind);
    return matched ?? (kind === 'codex' ? 'Codex CLI' : 'Claude Code');
  }

  getSessionList(): WebSessionItem[] {
    const snap = this.configStore.agentSnapshot();
    const merged = new Map<string, WebSessionItem>();

    for (const row of this.watcher.getSnapshot()) {
      const remembered = this.configStore.getSessionAgent(row.sessionId);
      const defaultName = this.defaultAgentNameForKind(row.agentKind);
      const agentName = remembered && resolveAgentConfig(remembered, snap, this.env) ? remembered : defaultName;
      const base = resolveBaseAgentName(agentName, snap);
      const provider = resolveProviderOfAgent(agentName, snap, this.env);
      merged.set(row.sessionId, {
        sessionId: row.sessionId,
        agentName,
        baseAgentName: base,
        agentKind: row.agentKind,
        cwd: row.cwd,
        title: row.title,
        updatedAt: row.updatedAt,
        source: 'disk',
        running: false,
        pcActive: row.pcActive,
        providerId: provider?.id,
        providerName: provider?.name,
      });
    }

    for (const items of this.agentListedSessions.values()) {
      for (const item of items) {
        const prev = merged.get(item.sessionId);
        if (!prev || item.updatedAt > prev.updatedAt) {
          merged.set(item.sessionId, {
            ...item,
            pcActive: prev?.pcActive,
          });
        }
      }
    }

    for (const s of this.store.all()) {
      if (s.ephemeral || s.sideChat) { continue; }
      const prev = merged.get(s.sessionId);
      const base = resolveBaseAgentName(s.agentName, snap);
      const kind = resolveAgentKind(s.agentName, snap);
      const provider = resolveProviderOfAgent(s.agentName, snap, this.env);
      const updatedAt = this.sessionUpdatedAt.get(s.sessionId) || prev?.updatedAt || s.createdAt;
      merged.set(s.sessionId, {
        sessionId: s.sessionId,
        agentName: s.agentName,
        baseAgentName: base,
        agentKind: kind,
        cwd: s.cwd,
        title: s.title || prev?.title || 'Untitled session',
        updatedAt,
        source: 'live',
        running: this.inFlightTurns.has(s.sessionId),
        pcActive: false,
        providerId: provider?.id,
        providerName: provider?.name,
      });
    }

    return Array.from(merged.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async refreshSessions(): Promise<WebSessionItem[]> {
    await this.watcher.scan(false);
    for (const name of this.connector.connectedNames()) {
      const caps = this.connector.capabilities(name);
      const agentId = this.connector.agentIdOf(name);
      if (!caps?.list || !agentId) { continue; }
      const conn = this.connections.getConnection(agentId);
      if (!conn) { continue; }
      try {
        const res = await this.connector.enqueue(
          agentId,
          () => conn.connection.listSessions({}),
          { label: 'session/list' },
        );
        const snap = this.configStore.agentSnapshot();
        const base = resolveBaseAgentName(name, snap);
        const kind = resolveAgentKind(name, snap);
        const provider = resolveProviderOfAgent(name, snap, this.env);
        const list: WebSessionItem[] = (res.sessions ?? []).map(s => ({
          sessionId: s.sessionId,
          agentName: name,
          baseAgentName: base,
          agentKind: kind,
          cwd: s.cwd || this.defaultCwd(),
          title: s.title || 'Untitled session',
          updatedAt: s.updatedAt || new Date().toISOString(),
          source: 'agent',
          running: this.inFlightTurns.has(s.sessionId),
          providerId: provider?.id,
          providerName: provider?.name,
        }));
        this.agentListedSessions.set(name, list);
      } catch (err) {
        logError(`WebSessionRuntime: session/list failed for ${name}`, err);
      }
    }
    const result = this.getSessionList();
    this.broadcastSessions();
    return result;
  }

  async ensureConnected(agentName: string, preferredCwd?: string): Promise<ConnectionInfo<NodeTerminalHandler>> {
    if (this.connector.isConnected(agentName) && this.connector.isStale(agentName)) {
      const oldId = this.connector.detach(agentName);
      if (oldId) {
        this.connections.removeConnection(oldId);
        this.agentManager.killAgent(oldId);
      }
    }
    if (!this.connector.isConnected(agentName)) {
      this.broadcast({ type: 'connection.state', agentName, state: 'connecting' });
    }
    try {
      return await this.connector.ensure(agentName, preferredCwd);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.broadcast({ type: 'connection.state', agentName, state: 'failed', message: msg });
      throw err;
    }
  }

  private buildSessionMeta(agentName: string, sessionId?: string): Record<string, unknown> | undefined {
    const snap = this.configStore.agentSnapshot();
    const settings = this.configStore.readSettings();
    const kind = resolveAgentKind(agentName, snap);
    const profile = profileFor(kind);
    const customModelIds = resolveAgentCustomModels(agentName, snap, this.env).map(m => m.modelId);
    const provider = resolveProviderOfAgent(agentName, snap, this.env);
    const routingEnv = provider
      ? providerSessionEnv(kind, provider, resolveApiKey(provider, this.env))
      : undefined;
    const subagentModel = sessionId ? this.subagentModels.get(sessionId) : undefined;
    return profile.sessionMeta({
      customModelIds,
      routingEnv,
      subagentModel,
      sessionTitleModel: settings.sessionTitleModel,
      sessionTitleSourceMaxChars: settings.sessionTitleSourceMaxChars,
    });
  }

  async openSession(params: {
    agentName: string;
    sessionId: string;
    cwd?: string;
    title?: string;
  }): Promise<{ session: WebSessionMeta; snapshot: WebTranscriptSnapshot }> {
    const { sessionId } = params;
    const existing = this.store.get(sessionId);
    if (existing) {
      return {
        session: this.metaOf(existing),
        snapshot: this.snapshotOf(sessionId),
      };
    }

    const inFlight = this.openings.get(sessionId);
    if (inFlight) {
      return inFlight;
    }

    const snap = this.configStore.agentSnapshot();
    const remembered = this.configStore.getSessionAgent(sessionId);
    const targetAgent = remembered && resolveAgentConfig(remembered, snap, this.env)
      ? remembered
      : params.agentName;
    const cwd = params.cwd && existsSync(params.cwd) ? params.cwd : this.defaultCwd();

    const task = this.openSessionOnce(targetAgent, sessionId, cwd, params.title);
    this.openings.set(sessionId, task);
    try {
      return await task;
    } finally {
      if (this.openings.get(sessionId) === task) {
        this.openings.delete(sessionId);
      }
    }
  }

  private readOnlyMetaOf(
    sessionId: string,
    agentName: string,
    cwd: string,
    title: string | undefined,
    readOnlyReason: string,
  ): WebSessionMeta {
    const snap = this.configStore.agentSnapshot();
    const base = resolveBaseAgentName(agentName, snap);
    const kind = resolveAgentKind(agentName, snap);
    const profile = profileFor(kind);
    const provider = resolveProviderOfAgent(agentName, snap, this.env);
    const providers: ModelProviderChoice[] = resolveProvidersForAgent(base, snap).map(p => ({
      id: p.id,
      name: p.name,
      apiType: p.apiType,
      models: p.models,
      compatible: providerApplies(p, kind),
    }));
    return {
      sessionId,
      agentName,
      baseAgentName: base,
      agentKind: kind,
      cwd,
      title: title || 'Untitled session',
      running: false,
      connected: false,
      providerId: provider?.id,
      providerName: provider?.name,
      configOptions: [],
      availableCommands: [],
      customModels: resolveAgentCustomModels(agentName, snap, this.env),
      customModelsSupported: profile.customModels,
      modelProviders: providers,
      liveProviderSwitch: false,
      subagentModelsSupported: false,
      subagentModel: null,
      canRewind: false,
      readOnlyReason,
    };
  }

  private async openSessionOnce(
    agentName: string,
    sessionId: string,
    cwd: string,
    title?: string,
  ): Promise<{ session: WebSessionMeta; snapshot: WebTranscriptSnapshot }> {
    this.loadingSessions.add(sessionId);
    this.broadcast({ type: 'session.loading', sessionId, agentName, loading: true });
    this.transcripts.drop(sessionId);
    this.tools.drop(sessionId);
    this.toolEntries.delete(sessionId);
    this.cursors.clear(sessionId);
    this.transcripts.beginReplay(sessionId, agentName);

    try {
      const conn = await this.ensureConnected(agentName, cwd);
      const caps = this.connector.capabilities(agentName);
      this.sessionUpdates.claim(sessionId, conn.agentId);

      const meta = this.buildSessionMeta(agentName, sessionId);
      const useLoad = caps?.load !== false;

      let configOptions: SessionConfigOption[] | null = null;
      let modes: SessionInfo['modes'] = null;

      try {
        if (useLoad) {
          const res = await this.connector.enqueue(
            conn.agentId,
            () => conn.connection.loadSession({
              sessionId,
              cwd,
              mcpServers: [],
              ...(meta ? { _meta: meta } : {}),
            }),
            { timeoutMs: SESSION_LOAD_TIMEOUT_MS, label: 'session/load' },
          );
          configOptions = res?.configOptions ?? null;
          modes = res?.modes ?? null;
        } else if (caps?.resume) {
          const res = await this.connector.enqueue(
            conn.agentId,
            () => conn.connection.resumeSession({
              sessionId,
              cwd,
              mcpServers: [],
              ...(meta ? { _meta: meta } : {}),
            }),
            { timeoutMs: SESSION_LOAD_TIMEOUT_MS, label: 'session/resume' },
          );
          configOptions = res?.configOptions ?? null;
          modes = res?.modes ?? null;
        } else {
          throw new Error(`Agent "${agentName}" does not support loading or resuming sessions.`);
        }
      } catch (err) {
        if (isSessionInUseError(err)) {
          const snap = this.configStore.agentSnapshot();
          const kind = resolveAgentKind(agentName, snap);
          let disk = this.watcher.findSession(sessionId, kind) ?? this.watcher.findSession(sessionId);
          if (!disk) {
            await this.watcher.scan(false);
            disk = this.watcher.findSession(sessionId, kind) ?? this.watcher.findSession(sessionId);
          }
          if (disk) {
            const readOnlyReason = '该会话正被 PC 端其他客户端占用（Codex 仅允许单客户端打开同一会话），当前以本地只读模式展示。在 PC 端关闭该会话后点击“重试连接”即可继续对话。';
            const snapshot = await readDiskTranscript(disk.filePath, sessionId, disk.agentKind);
            this.readOnlySessions.set(sessionId, {
              agentName,
              cwd: disk.cwd || cwd,
              title: disk.title || title,
              filePath: disk.filePath,
              mtimeMs: disk.mtimeMs,
              readOnlyReason,
            });
            log(`WebSessionRuntime: session ${sessionId} locked by another client; serving read-only disk replay.`);
            return {
              session: this.readOnlyMetaOf(sessionId, agentName, disk.cwd || cwd, disk.title || title, readOnlyReason),
              snapshot,
            };
          }
        }
        throw err;
      }

      this.readOnlySessions.delete(sessionId);
      const nowIso = new Date().toISOString();
      const info: SessionInfo = {
        sessionId,
        agentId: conn.agentId,
        agentName,
        agentDisplayName: conn.initResponse.agentInfo?.name || agentName,
        cwd,
        createdAt: nowIso,
        initResponse: conn.initResponse,
        modes,
        models: null,
        configOptions,
        availableCommands: [],
        title,
      };
      this.store.add(info);
      this.sessionUpdatedAt.set(sessionId, nowIso);
      this.transcripts.setLiveSessionIds(this.store.all().map(s => s.sessionId));
      this.transcripts.finalizeStreaming(sessionId);
      this.configStore.recordRecentDir(cwd);
      this.configStore.setSessionAgent(sessionId, agentName);
      this.rememberDraftSnapshot(agentName, info);

      await this.restoreStoredConfigValues(info);
      this.broadcastSessions();
      return {
        session: this.metaOf(info),
        snapshot: this.snapshotOf(sessionId),
      };
    } finally {
      this.transcripts.endReplay(sessionId);
      this.loadingSessions.delete(sessionId);
      this.broadcast({ type: 'session.loading', sessionId, agentName, loading: false });
    }
  }

  async createSession(params: {
    agentName: string;
    providerId?: string;
    cwd: string;
    text?: string;
    images?: WebImageAttachment[];
    configValues?: Record<string, string | boolean>;
    subagentModel?: string | null;
  }): Promise<{ session: WebSessionMeta; snapshot: WebTranscriptSnapshot }> {
    const snap = this.configStore.agentSnapshot();
    const targetAgent = params.providerId
      ? resolveAgentForProvider(params.agentName, params.providerId, snap)
      : params.agentName;
    const cwd = params.cwd && existsSync(params.cwd) ? params.cwd : this.defaultCwd();
    const conn = await this.ensureConnected(targetAgent, cwd);

    const tempSubagent = params.subagentModel?.trim() || undefined;
    const settings = this.configStore.readSettings();
    const kind = resolveAgentKind(targetAgent, snap);
    const profile = profileFor(kind);
    const customModelIds = resolveAgentCustomModels(targetAgent, snap, this.env).map(m => m.modelId);
    const provider = resolveProviderOfAgent(targetAgent, snap, this.env);
    const routingEnv = provider ? providerSessionEnv(kind, provider, resolveApiKey(provider, this.env)) : undefined;
    const meta = profile.sessionMeta({
      customModelIds,
      routingEnv,
      subagentModel: tempSubagent,
      sessionTitleModel: settings.sessionTitleModel,
      sessionTitleSourceMaxChars: settings.sessionTitleSourceMaxChars,
    });

    const res = await this.connector.enqueue(
      conn.agentId,
      () => conn.connection.newSession({
        cwd,
        mcpServers: [],
        ...(meta ? { _meta: meta } : {}),
      }),
      { label: 'session/new' },
    );

    const sessionId = res.sessionId;
    this.sessionUpdates.claim(sessionId, conn.agentId);
    if (tempSubagent) { this.subagentModels.set(sessionId, tempSubagent); }

    const nowIso = new Date().toISOString();
    const info: SessionInfo = {
      sessionId,
      agentId: conn.agentId,
      agentName: targetAgent,
      agentDisplayName: conn.initResponse.agentInfo?.name || targetAgent,
      cwd,
      createdAt: nowIso,
      initResponse: conn.initResponse,
      modes: res.modes ?? null,
      models: null,
      configOptions: res.configOptions ?? null,
      availableCommands: [],
      title: params.text ? params.text.replace(/\s+/g, ' ').trim().slice(0, 80) : 'New session',
    };
    this.store.add(info);
    this.sessionUpdatedAt.set(sessionId, nowIso);
    this.transcripts.ensureSession(sessionId, targetAgent);
    this.transcripts.setLiveSessionIds(this.store.all().map(s => s.sessionId));
    this.configStore.recordRecentDir(cwd);
    this.configStore.setSessionAgent(sessionId, targetAgent);
    this.rememberDraftSnapshot(targetAgent, info);

    if (params.configValues) {
      for (const [configId, value] of Object.entries(params.configValues)) {
        try {
          await this.setConfigOption(sessionId, configId, value);
        } catch (err) {
          logError(`WebSessionRuntime: initial config ${configId} failed`, err);
        }
      }
    }

    this.broadcastSessions();
    const opened = { session: this.metaOf(info), snapshot: this.snapshotOf(sessionId) };

    if ((params.text && params.text.trim()) || (params.images && params.images.length > 0)) {
      void this.sendPrompt(sessionId, params.text ?? '', params.images).catch(err => {
        const message = err instanceof Error ? err.message : String(err);
        this.broadcast({ type: 'error', sessionId, message });
      });
    }

    return opened;
  }

  async sendPrompt(sessionId: string, text: string, images?: WebImageAttachment[]): Promise<void> {
    const session = this.store.get(sessionId);
    if (!session) { throw new Error('Session is not open.'); }
    if (this.inFlightTurns.has(sessionId)) { throw new Error('A turn is already in progress.'); }

    const conn = this.connections.getConnection(session.agentId);
    if (!conn) { throw new Error('Agent connection is no longer active.'); }

    const blocks: ContentBlock[] = [];
    const attachments: ContentBlockView[] = [];

    for (const img of images ?? []) {
      const parsed = parseDataUrl(img.dataUrl);
      if (!parsed) { continue; }
      blocks.push({ type: 'image', mimeType: parsed.mimeType, data: parsed.data });
      attachments.push({ type: 'image', mimeType: parsed.mimeType, dataUri: img.dataUrl, name: img.name || 'image' });
    }
    if (text.trim()) {
      blocks.push({ type: 'text', text });
    }
    if (blocks.length === 0) { return; }

    this.transcripts.ensureSession(sessionId, session.agentName);
    const userEntry = this.transcripts.appendUser(
      sessionId,
      text,
      attachments.length > 0 ? attachments : undefined,
    );
    if (userEntry) {
      this.broadcast({ type: 'transcript.append', sessionId, entries: [userEntry] });
    }
    if (!session.title || session.title === 'New session') {
      session.title = text.replace(/\s+/g, ' ').trim().slice(0, 80) || 'Image prompt';
    }
    this.sessionUpdatedAt.set(sessionId, new Date().toISOString());

    this.inFlightTurns.add(sessionId);
    this.broadcast({ type: 'session.meta', sessionId, meta: this.metaOf(session) });
    this.broadcastSessions();

    try {
      const res = await conn.connection.prompt({ sessionId, prompt: blocks });
      this.transcripts.finalizeStreaming(sessionId);
      if (res?.usage) {
        this.contextStats.noteTurn(sessionId, res.usage);
      }
      this.sessionUpdatedAt.set(sessionId, new Date().toISOString());
    } catch (err) {
      this.transcripts.finalizeStreaming(sessionId);
      const message = err instanceof Error ? err.message : String(err);
      const notice = this.transcripts.appendNotice(sessionId, 'error', message);
      if (notice) {
        this.broadcast({ type: 'transcript.append', sessionId, entries: [notice] });
      }
      throw err;
    } finally {
      this.inFlightTurns.delete(sessionId);
      this.broadcast({ type: 'session.meta', sessionId, meta: this.metaOf(session) });
      this.broadcastSessions();
    }
  }

  async cancelTurn(sessionId: string): Promise<void> {
    const session = this.store.get(sessionId);
    if (!session) { return; }
    this.permissionBridge.cancelSession(sessionId);
    this.elicitationBridge.cancelSession(sessionId);
    const conn = this.connections.getConnection(session.agentId);
    if (!conn) { return; }
    try {
      await conn.connection.cancel({ sessionId });
    } catch (err) {
      logError(`WebSessionRuntime: cancel failed for ${sessionId}`, err);
    }
  }

  answerPermission(sessionId: string, promptId: string, optionId?: string): boolean {
    return this.permissionBridge.answer(promptId, optionId, sessionId);
  }

  submitElicitation(
    sessionId: string,
    promptId: string,
    action: 'accept' | 'decline' | 'cancel',
    content?: Record<string, unknown>,
  ): boolean {
    return this.elicitationBridge.submit(promptId, action, content as ElicitationContent | undefined, sessionId);
  }

  async setConfigOption(sessionId: string, configId: string, value: string | boolean): Promise<void> {
    const session = this.store.get(sessionId);
    if (!session) { throw new Error('Session not found.'); }
    const conn = this.connections.getConnection(session.agentId);
    if (!conn) { throw new Error('Agent not connected.'); }

    const res = await this.connector.enqueue(
      conn.agentId,
      () => conn.connection.setSessionConfigOption(
        typeof value === 'boolean'
          ? { sessionId, configId, type: 'boolean', value }
          : { sessionId, configId, value },
      ),
      { label: `set_config_option(${configId})` },
    );
    if (res?.configOptions) {
      session.configOptions = res.configOptions;
    }
    if (!session.ephemeral && !session.sideChat) {
      this.configStore.setSessionConfigValue(sessionId, configId, value);
      this.rememberDraftSnapshot(session.agentName, session);
    }
    this.broadcast({ type: 'session.meta', sessionId, meta: this.metaOf(session) });
  }

  async setSubagentModel(sessionId: string, modelId: string | null): Promise<void> {
    const session = this.store.get(sessionId);
    if (!session) { throw new Error('Session not found.'); }
    if (modelId && modelId.trim()) {
      this.subagentModels.set(sessionId, modelId.trim());
    } else {
      this.subagentModels.delete(sessionId);
    }
    const conn = this.connections.getConnection(session.agentId);
    const caps = this.connector.capabilities(session.agentName);
    if (conn && caps?.resume && !this.inFlightTurns.has(sessionId)) {
      const meta = this.buildSessionMeta(session.agentName, sessionId);
      const res = await this.connector.enqueue(
        conn.agentId,
        () => conn.connection.resumeSession({
          sessionId,
          cwd: session.cwd,
          mcpServers: [],
          ...(meta ? { _meta: meta } : {}),
        }),
        { timeoutMs: SESSION_LOAD_TIMEOUT_MS, label: 'session/resume(subagentModel)' },
      );
      if (res?.configOptions) { session.configOptions = res.configOptions; }
      await this.restoreStoredConfigValues(session);
    }
    this.broadcast({ type: 'session.meta', sessionId, meta: this.metaOf(session) });
  }

  async switchProvider(sessionId: string, providerId?: string, modelId?: string): Promise<void> {
    const session = this.store.get(sessionId);
    if (!session) { throw new Error('Session not found.'); }
    const snap = this.configStore.agentSnapshot();
    const base = resolveBaseAgentName(session.agentName, snap);
    const kind = resolveAgentKind(base, snap);
    const profile = profileFor(kind);
    if (!profile.liveProviderSwitch) {
      throw new Error('This agent does not support live provider switching. Create a new session with the target provider instead.');
    }
    const targetAgent = providerId ? resolveAgentForProvider(base, providerId, snap) : base;
    if (!resolveAgentConfig(targetAgent, snap, this.env)) {
      throw new Error(`Provider "${providerId}" is not configured or incompatible with ${base}.`);
    }
    const oldAgentId = session.agentId;
    const conn = await this.ensureConnected(targetAgent, session.cwd);
    const meta = this.buildSessionMeta(targetAgent, sessionId);
    this.sessionUpdates.transfer(sessionId, oldAgentId, conn.agentId);
    try {
      const res = await this.connector.enqueue(
        conn.agentId,
        () => conn.connection.resumeSession({
          sessionId,
          cwd: session.cwd,
          mcpServers: [],
          ...(meta ? { _meta: meta } : {}),
        }),
        { timeoutMs: SESSION_LOAD_TIMEOUT_MS, label: 'session/resume(switchProvider)' },
      );
      session.agentId = conn.agentId;
      session.agentName = targetAgent;
      this.transcripts.setAgentName(sessionId, targetAgent);
      if (res?.configOptions) { session.configOptions = res.configOptions; }
      this.configStore.setSessionAgent(sessionId, targetAgent);
      await this.restoreStoredConfigValues(session);
      if (modelId) {
        const modelOpt = session.configOptions?.find(o => o.category === 'model' || o.id === 'model');
        if (modelOpt) {
          await this.setConfigOption(sessionId, modelOpt.id, modelId);
        }
      }
      this.broadcast({ type: 'session.meta', sessionId, meta: this.metaOf(session) });
      this.broadcastSessions();
    } catch (err) {
      this.sessionUpdates.transfer(sessionId, conn.agentId, oldAgentId);
      throw err;
    }
  }

  async rewindSession(sessionId: string, entryId: string): Promise<{ text: string; snapshot: WebTranscriptSnapshot }> {
    const session = this.store.get(sessionId);
    if (!session) { throw new Error('Session not found.'); }
    if (this.inFlightTurns.has(sessionId)) {
      await this.cancelTurn(sessionId);
    }
    const entry = this.transcripts.getEntry(sessionId, entryId);
    if (!entry || entry.kind !== 'user') {
      throw new Error('Can only rewind to a user message.');
    }
    const snap = this.transcripts.snapshot(sessionId);
    const entries = snap?.entries ?? [];
    const cursorId = this.cursors.findRewindCursorForUser(sessionId, entries, entryId);
    if (!cursorId) {
      throw new Error('No rewind cursor available for this message.');
    }
    const conn = this.connections.getConnection(session.agentId);
    if (!conn) { throw new Error('Agent not connected.'); }
    await this.connector.enqueue(
      conn.agentId,
      () => conn.connection.rewindSession({ sessionId, cursorId }),
      { label: 'session/rewind' },
    );
    this.transcripts.truncateFrom(sessionId, entryId);
    const nextSnapshot = this.snapshotOf(sessionId);
    this.cursors.applyRewound(sessionId, cursorId, nextSnapshot.entries);
    this.broadcast({ type: 'session.rewound', sessionId, text: entry.text, snapshot: nextSnapshot });
    return { text: entry.text, snapshot: nextSnapshot };
  }

  async closeSession(sessionId: string): Promise<void> {
    const session = this.store.get(sessionId);
    if (!session) { return; }
    // Cascade-close any ephemeral Side sessions forked from this main session.
    if (!session.sideChat) {
      const children = this.store.all().filter(s => s.sideChat?.parentSessionId === sessionId);
      for (const child of children) {
        await this.closeSideSession(child.sessionId, 'parent-closed');
      }
    }
    await this.cancelTurn(sessionId);
    const conn = this.connections.getConnection(session.agentId);
    const caps = this.connector.capabilities(session.agentName);
    if (conn && caps?.close) {
      await this.connector.enqueue(
        conn.agentId,
        () => conn.connection.closeSession({ sessionId }),
        { timeoutMs: SESSION_CLOSE_TIMEOUT_MS, label: 'session/close' },
      ).catch(() => undefined);
    }
    this.store.remove(sessionId);
    this.transcripts.setLiveSessionIds(this.store.all().map(s => s.sessionId));
    this.broadcast({ type: 'session.closed', sessionId, reason: 'user' });
    this.broadcastSessions();
  }

  /**
   * Fork an ephemeral Side Chat from a live main session (`_meta: { ephemeral: true }`).
   * Never persisted to disk or web-state; closed only via `session/close`.
   */
  async openSideSession(params: {
    sourceSessionId: string;
    selectedText?: string;
  }): Promise<{ session: WebSessionMeta; snapshot: WebTranscriptSnapshot; quote?: string }> {
    const source = this.store.get(params.sourceSessionId);
    if (!source || source.sideChat || source.ephemeral) {
      throw new Error('请先打开一个在线的主会话再启动 Side 临时对话。');
    }
    const conn = await this.ensureConnected(source.agentName, source.cwd);
    const caps = this.connector.capabilities(source.agentName);
    if (!caps?.fork || !caps?.ephemeralFork) {
      throw new Error(`当前 Agent "${source.agentName}" 不支持临时 Side 分叉（需要适配器支持 fork._meta.ephemeral）。`);
    }

    const res = await this.connector.enqueue(
      conn.agentId,
      () => conn.connection.unstable_forkSession({
        sessionId: source.sessionId,
        cwd: source.cwd,
        ...(source.additionalDirectories?.length ? { additionalDirectories: source.additionalDirectories } : {}),
        _meta: { ephemeral: true },
      }),
      { label: 'ACP session/fork (ephemeral side)' },
    );

    const sideId = res.sessionId;
    this.sessionUpdates.claim(sideId, conn.agentId);

    const nowIso = new Date().toISOString();
    const sideInfo: SessionInfo = {
      sessionId: sideId,
      agentId: conn.agentId,
      agentName: source.agentName,
      agentDisplayName: source.agentDisplayName,
      cwd: source.cwd,
      additionalDirectories: source.additionalDirectories,
      createdAt: nowIso,
      initResponse: conn.initResponse,
      modes: res.modes ?? (source.modes ? { ...source.modes, availableModes: source.modes.availableModes.map(m => ({ ...m })) } : null),
      models: source.models ? { ...source.models, availableModels: source.models.availableModels.map(m => ({ ...m })) } : null,
      configOptions: res.configOptions ?? (source.configOptions ? source.configOptions.map(o => ({ ...o })) : null),
      availableCommands: source.availableCommands.map(c => ({ ...c })),
      title: source.title || 'Side Chat',
      ephemeral: true,
      sideChat: {
        parentSessionId: source.sessionId,
        forkedAt: nowIso,
      },
    };
    this.store.add(sideInfo);
    this.transcripts.ensureSession(sideId, source.agentName);
    this.transcripts.setLiveSessionIds(this.store.all().map(s => s.sessionId));
    log(`WebSessionRuntime: ephemeral side forked ${source.sessionId} -> ${sideId}`);

    const quote = params.selectedText?.trim() || undefined;
    return {
      session: this.metaOf(sideInfo),
      snapshot: this.snapshotOf(sideId),
      quote,
    };
  }

  async closeSideSession(sessionId: string, reason = 'user'): Promise<void> {
    const session = this.store.get(sessionId);
    if (!session || (!session.sideChat && !session.ephemeral)) { return; }
    await this.cancelTurn(sessionId);
    const conn = this.connections.getConnection(session.agentId);
    const caps = this.connector.capabilities(session.agentName);
    if (conn && caps?.close) {
      await this.connector.enqueue(
        conn.agentId,
        () => conn.connection.closeSession({ sessionId }),
        { timeoutMs: SESSION_CLOSE_TIMEOUT_MS, label: 'session/close (side)' },
      ).catch(() => undefined);
    }
    this.store.remove(sessionId);
    this.transcripts.drop(sessionId);
    this.tools.drop(sessionId);
    this.toolEntries.delete(sessionId);
    this.cursors.clear(sessionId);
    this.contextStats.clear(sessionId);
    this.transcripts.setLiveSessionIds(this.store.all().map(s => s.sessionId));
    this.broadcast({ type: 'side.closed', sessionId, reason });
  }

  getDraftOptions(agentName?: string, providerId?: string): WebDraftOptions {
    const snap = this.configStore.agentSnapshot();
    const chosenBase = agentName && resolveAgentConfig(agentName, snap, this.env)
      ? resolveBaseAgentName(agentName, snap)
      : (resolvePrimaryAgentName(snap) ?? resolveAgentNames(snap)[0] ?? 'Claude Code');
    const targetName = providerId ? resolveAgentForProvider(chosenBase, providerId, snap) : chosenBase;
    const kind = resolveAgentKind(chosenBase, snap);
    const profile = profileFor(kind);
    const configs = normalizeAgentConfigs(snap.agents);
    const cached = this.configStore.getDraftSnapshot(targetName) ?? this.configStore.getDraftSnapshot(chosenBase);

    const providers = resolveProvidersForAgent(chosenBase, snap).map(p => ({
      id: p.id,
      name: p.name,
      apiType: p.apiType,
      models: p.models,
      compatible: providerApplies(p, kind),
    } satisfies ModelProviderChoice));

    return {
      agentName: chosenBase,
      agentKind: kind,
      agentLabel: configs[chosenBase]?.displayName || chosenBase,
      agentConnected: this.connector.isConnected(targetName),
      configOptions: cached?.configOptions ?? [],
      availableCommands: cached?.availableCommands ?? [],
      customModels: resolveAgentCustomModels(targetName, snap, this.env),
      customModelsSupported: profile.customModels,
      modelProviders: providers,
      subagentModelsSupported: profile.subagentModel,
    };
  }

  getDirectoryChoices(): WebDirectoryChoices {
    const fromDisk = this.watcher.getSnapshot().map(s => s.cwd);
    const recent = Array.from(new Set([...this.configStore.getRecentDirs(), ...fromDisk]))
      .filter(d => d && existsSync(d))
      .slice(0, 20);
    return {
      favorites: this.configStore.getFavoriteDirs(),
      recent,
      defaultCwd: this.defaultCwd(),
    };
  }

  /** Open the host OS native folder picker (Explorer / Finder / Zenity) and return the chosen path. */
  pickNativeDirectory(initialDir?: string): Promise<string | null> {
    const startDir = initialDir && existsSync(initialDir) ? initialDir : this.defaultCwd();
    return new Promise((resolvePick, rejectPick) => {
      if (process.platform === 'win32') {
        // Modern Windows Explorer folder picker (PowerShell 5.1 compatible, AutoUpgradeEnabled = true)
        const psScript = [
          '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
          'Add-Type -AssemblyName System.Windows.Forms',
          '$owner = New-Object System.Windows.Forms.Form',
          '$owner.TopMost = $true',
          '$owner.StartPosition = "Manual"',
          '$owner.Location = New-Object System.Drawing.Point(-32000, -32000)',
          '$owner.ShowInTaskbar = $false',
          '$dlg = New-Object System.Windows.Forms.OpenFileDialog',
          '$dlg.Title = "选择工作目录"',
          '$dlg.ValidateNames = $false',
          '$dlg.CheckFileExists = $false',
          '$dlg.CheckPathExists = $true',
          '$dlg.FileName = "选择此文件夹"',
          'if ($env:VAC_PICK_DIR -and (Test-Path -LiteralPath $env:VAC_PICK_DIR -PathType Container)) { $dlg.InitialDirectory = $env:VAC_PICK_DIR }',
          '$res = $dlg.ShowDialog($owner)',
          '$owner.Dispose()',
          'if ($res -eq [System.Windows.Forms.DialogResult]::OK) {',
          '  if (Test-Path -LiteralPath $dlg.FileName -PathType Container) { Write-Output $dlg.FileName }',
          '  else { Write-Output ([System.IO.Path]::GetDirectoryName($dlg.FileName)) }',
          '}',
        ].join('; ');
        const child = spawn('powershell.exe', ['-NoProfile', '-STA', '-WindowStyle', 'Hidden', '-Command', psScript], {
          env: { ...process.env, VAC_PICK_DIR: startDir },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let out = '';
        let err = '';
        child.stdout?.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
        child.stderr?.on('data', (chunk: Buffer) => { err += chunk.toString('utf8'); });
        child.on('error', rejectPick);
        child.on('close', code => {
          const picked = out.trim();
          if (picked) {
            this.configStore.recordRecentDir(picked);
            resolvePick(picked);
          } else if (code && code !== 0 && err.trim()) {
            rejectPick(new Error(err.trim()));
          } else {
            resolvePick(null);
          }
        });
        return;
      }

      if (process.platform === 'darwin') {
        const script = 'POSIX path of (choose folder with prompt "Select working directory")';
        const child = spawn('osascript', ['-e', script], { stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        child.stdout?.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
        child.on('error', rejectPick);
        child.on('close', () => {
          const picked = out.trim().replace(/\/+$/, '');
          if (picked) { this.configStore.recordRecentDir(picked); }
          resolvePick(picked || null);
        });
        return;
      }

      const child = spawn('zenity', ['--file-selection', '--directory', `--filename=${startDir}/`], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let out = '';
      child.stdout?.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
      child.on('error', err => rejectPick(err));
      child.on('close', () => {
        const picked = out.trim();
        if (picked) { this.configStore.recordRecentDir(picked); }
        resolvePick(picked || null);
      });
    });
  }

  async listFiles(dirPath: string): Promise<WebFileTreeEntry[]> {
    const target = dirPath.trim() ? resolve(dirPath.trim()) : this.defaultCwd();
    const entries = await readdir(target, { withFileTypes: true });
    return entries
      .filter(e => e.name !== '.git' && e.name !== 'node_modules')
      .map(e => ({
        name: e.name,
        path: join(target, e.name),
        kind: (e.isDirectory() ? 'directory' : 'file') as 'file' | 'directory',
      }))
      .sort((a, b) => {
        if (a.kind !== b.kind) { return a.kind === 'directory' ? -1 : 1; }
        return a.name.localeCompare(b.name);
      });
  }

  async readFilePreview(filePath: string, maxBytes = MAX_PREVIEW_BYTES): Promise<{ content: string; truncated: boolean }> {
    if (!filePath || !isAbsolute(filePath)) {
      throw new Error('File path must be absolute.');
    }
    const st = await stat(filePath);
    if (!st.isFile()) { throw new Error('Not a regular file.'); }
    const cap = Math.max(1024, Math.min(MAX_PREVIEW_BYTES, maxBytes));
    const buf = await readFile(filePath);
    const truncated = buf.length > cap;
    const slice = truncated ? buf.subarray(0, cap) : buf;
    return { content: slice.toString('utf8'), truncated };
  }

  getSettings(mode: 'full' | 'readonly'): WebVacSettings & { mode: 'full' | 'readonly'; configPath: string } {
    return {
      ...this.configStore.readSettings(),
      mode,
      configPath: this.configStore.configPath,
    };
  }

  updateSettings(patch: Partial<WebVacSettings>, mode: 'full' | 'readonly'): WebVacSettings & { mode: 'full' | 'readonly'; configPath: string } {
    const next = this.configStore.updateSettings(patch);
    this.broadcastSessions();
    return {
      ...next,
      mode,
      configPath: this.configStore.configPath,
    };
  }

  private async restoreStoredConfigValues(session: SessionInfo): Promise<void> {
    const stored = this.configStore.getSessionConfigValues(session.sessionId);
    if (!stored || !session.configOptions) { return; }
    for (const [configId, value] of Object.entries(stored)) {
      const opt = session.configOptions.find(o => o.id === configId);
      if (!opt) { continue; }
      const current = 'currentValue' in opt ? opt.currentValue : undefined;
      if (current === value) { continue; }
      try {
        await this.setConfigOption(session.sessionId, configId, value);
      } catch {
        // stored choice may no longer be valid for this adapter/provider
      }
    }
  }

  private rememberDraftSnapshot(agentName: string, session: SessionInfo): void {
    if (!session.configOptions?.length && !session.availableCommands?.length) { return; }
    this.configStore.saveDraftSnapshot(agentName, {
      configOptions: session.configOptions ?? [],
      availableCommands: session.availableCommands ?? [],
    });
  }

  private handleSessionUpdate(notification: SessionNotification): void {
    const { sessionId, update } = notification;
    const session = this.store.get(sessionId);
    const agentName = session?.agentName ?? 'Agent';
    this.transcripts.ensureSession(sessionId, agentName);
    const suppress = this.loadingSessions.has(sessionId);

    const kind = update.sessionUpdate;
    switch (kind) {
      case 'agent_message_chunk': {
        const msgId = (update as { messageId?: string }).messageId;
        const content = update.content;
        if (content.type === 'text') {
          const prevSnap = this.transcripts.snapshot(sessionId);
          const prevLast = prevSnap?.entries[prevSnap.entries.length - 1];
          const prevLen = prevLast?.kind === 'assistant' && prevLast.streaming && !prevLast.origin
            ? prevLast.text.length
            : -1;
          const entry = this.transcripts.appendAssistantChunk(sessionId, content.text, msgId);
          if (entry && !suppress) {
            if (prevLast && prevLast.id === entry.id && prevLen >= 0) {
              this.broadcast({
                type: 'transcript.appendText',
                sessionId,
                entryId: entry.id,
                offset: prevLen,
                text: content.text,
              });
            } else {
              this.broadcast({ type: 'transcript.append', sessionId, entries: [entry] });
            }
          }
        } else {
          const block = toContentView(content);
          if (block) {
            const entry = this.transcripts.appendContent(sessionId, [block]);
            if (entry && !suppress) {
              this.broadcast({ type: 'transcript.append', sessionId, entries: [entry] });
            }
          }
        }
        break;
      }
      case 'agent_thought_chunk': {
        const msgId = (update as { messageId?: string }).messageId;
        const content = update.content;
        if (content.type === 'text') {
          const prevSnap = this.transcripts.snapshot(sessionId);
          const prevLast = prevSnap?.entries[prevSnap.entries.length - 1];
          const prevLen = prevLast?.kind === 'thought' && prevLast.streaming && !prevLast.origin
            ? prevLast.text.length
            : -1;
          const entry = this.transcripts.appendThoughtChunk(sessionId, content.text, msgId);
          if (entry && !suppress) {
            if (prevLast && prevLast.id === entry.id && prevLen >= 0) {
              this.broadcast({
                type: 'transcript.appendText',
                sessionId,
                entryId: entry.id,
                offset: prevLen,
                text: content.text,
              });
            } else {
              this.broadcast({ type: 'transcript.append', sessionId, entries: [entry] });
            }
          }
        }
        break;
      }
      case 'user_message_chunk': {
        const msgId = (update as { messageId?: string }).messageId;
        const content = update.content;
        if (content.type === 'text') {
          if (isCompactSummaryText(content.text)) {
            const res = this.transcripts.upsertCompact(
              sessionId,
              msgId || `replay-compact-${Date.now()}`,
              { status: 'completed', text: content.text },
            );
            if (res && !suppress) {
              this.broadcast({ type: 'transcript.append', sessionId, entries: [res.entry] });
            }
          } else if (isHostInjectedUserText(content.text)) {
            const entry = this.transcripts.appendNotice(sessionId, 'meta', content.text.slice(0, 240));
            if (entry && !suppress) {
              this.broadcast({ type: 'transcript.append', sessionId, entries: [entry] });
            }
          } else {
            const entry = this.transcripts.appendUser(sessionId, content.text, undefined, msgId);
            if (entry && !suppress) {
              this.broadcast({ type: 'transcript.append', sessionId, entries: [entry] });
            }
          }
        } else {
          const block = toContentView(content);
          if (block) {
            const entry = this.transcripts.appendContent(sessionId, [block]);
            if (entry && !suppress) {
              this.broadcast({ type: 'transcript.append', sessionId, entries: [entry] });
            }
          }
        }
        break;
      }
      case 'tool_call': {
        this.transcripts.finalizeStreaming(sessionId);
        const call = update as unknown as ToolCall;
        const inv = this.tools.upsertCall(sessionId, call);
        const entry = this.transcripts.appendTool(sessionId, call.toolCallId);
        if (entry) {
          let map = this.toolEntries.get(sessionId);
          if (!map) { map = new Map(); this.toolEntries.set(sessionId, map); }
          map.set(call.toolCallId, entry.id);
          if (!suppress) {
            this.broadcast({
              type: 'transcript.append',
              sessionId,
              entries: [entry],
              tools: { [call.toolCallId]: toToolView(inv) },
            });
          }
        } else if (!suppress) {
          const existingId = this.toolEntries.get(sessionId)?.get(call.toolCallId);
          if (existingId) {
            this.broadcast({
              type: 'transcript.toolUpdate',
              sessionId,
              entryId: existingId,
              tool: toToolView(inv),
            });
          }
        }
        break;
      }
      case 'tool_call_update': {
        const patch = update as unknown as ToolCallUpdate;
        const inv = this.tools.upsertUpdate(sessionId, patch);
        if (inv && !suppress) {
          const entryId = this.toolEntries.get(sessionId)?.get(patch.toolCallId);
          if (entryId) {
            this.broadcast({
              type: 'transcript.toolUpdate',
              sessionId,
              entryId,
              tool: toToolView(inv),
            });
          }
        }
        break;
      }
      case 'plan': {
        const entry = this.transcripts.appendPlan(sessionId, update.entries);
        if (entry && !suppress) {
          this.broadcast({ type: 'transcript.append', sessionId, entries: [entry] });
        }
        break;
      }
      case 'config_option_update': {
        if (session) {
          session.configOptions = update.configOptions;
          this.rememberDraftSnapshot(session.agentName, session);
          if (!suppress) {
            this.broadcast({ type: 'session.meta', sessionId, meta: this.metaOf(session) });
          }
        }
        break;
      }
      case 'available_commands_update': {
        if (session) {
          session.availableCommands = update.availableCommands;
          this.rememberDraftSnapshot(session.agentName, session);
          if (!suppress) {
            this.broadcast({ type: 'session.meta', sessionId, meta: this.metaOf(session) });
          }
        }
        break;
      }
      case 'current_mode_update': {
        if (session) {
          if (session.modes) {
            session.modes = { ...session.modes, currentModeId: update.currentModeId };
          }
          if (!suppress) {
            this.broadcast({ type: 'session.meta', sessionId, meta: this.metaOf(session) });
          }
        }
        break;
      }
      case 'session_info_update': {
        if (session) {
          if (typeof update.title === 'string' && update.title) { session.title = update.title; }
          if (typeof update.updatedAt === 'string' && update.updatedAt) {
            this.sessionUpdatedAt.set(sessionId, update.updatedAt);
          }
          if (!suppress) {
            this.broadcast({ type: 'session.meta', sessionId, meta: this.metaOf(session) });
            this.broadcastSessions();
          }
        }
        break;
      }
      case 'usage_update': {
        const raw = update as {
          used?: number;
          size?: number;
          cost?: { amount?: number; currency?: string } | null;
          _meta?: Record<string, unknown>;
        };
        const claudeUsage = raw._meta?.['_claude/usage'] as {
          input_tokens?: number;
          output_tokens?: number;
          cache_read_input_tokens?: number;
          cache_creation_input_tokens?: number;
        } | undefined;
        this.contextStats.noteUsage(sessionId, {
          used: raw.used,
          size: raw.size,
          costAmount: raw.cost?.amount,
          costCurrency: raw.cost?.currency,
          parts: claudeUsage ? {
            inputTokens: claudeUsage.input_tokens ?? 0,
            outputTokens: claudeUsage.output_tokens ?? 0,
            cachedReadTokens: claudeUsage.cache_read_input_tokens ?? 0,
            cachedWriteTokens: claudeUsage.cache_creation_input_tokens ?? 0,
          } : undefined,
        });
        if (session && !suppress) {
          this.broadcast({ type: 'session.meta', sessionId, meta: this.metaOf(session) });
        }
        break;
      }
      default: {
        const anyUpdate = update as Record<string, unknown>;
        if (kind === 'cursor_update') {
          this.cursors.applyUpdate(sessionId, anyUpdate as CursorUpdateWire);
        } else if (kind === 'compaction_update') {
          const cid = typeof anyUpdate.compactionId === 'string' ? anyUpdate.compactionId : `compact-${Date.now()}`;
          const status = anyUpdate.status === 'completed' || anyUpdate.status === 'failed' || anyUpdate.status === 'cancelled'
            ? anyUpdate.status
            : undefined;
          const text = typeof anyUpdate.summary === 'string' ? anyUpdate.summary : undefined;
          const res = this.transcripts.upsertCompact(sessionId, cid, { status, text });
          if (res && !suppress) {
            this.broadcast({ type: 'transcript.append', sessionId, entries: [res.entry] });
          }
        }
        break;
      }
    }
  }

  private metaOf(session: SessionInfo): WebSessionMeta {
    const snap = this.configStore.agentSnapshot();
    const base = resolveBaseAgentName(session.agentName, snap);
    const kind = resolveAgentKind(session.agentName, snap);
    const profile = profileFor(kind);
    const provider = resolveProviderOfAgent(session.agentName, snap, this.env);
    const providers: ModelProviderChoice[] = resolveProvidersForAgent(base, snap).map(p => ({
      id: p.id,
      name: p.name,
      apiType: p.apiType,
      models: p.models,
      compatible: providerApplies(p, kind),
    }));
    const usage = this.contextStats.snapshot(session.sessionId);
    const caps = this.connector.capabilities(session.agentName);
    const parent = session.sideChat ? this.store.get(session.sideChat.parentSessionId) : undefined;
    return {
      sessionId: session.sessionId,
      agentName: session.agentName,
      baseAgentName: base,
      agentKind: kind,
      cwd: session.cwd,
      title: session.title || 'Untitled session',
      running: this.inFlightTurns.has(session.sessionId),
      connected: this.connector.isConnected(session.agentName),
      providerId: provider?.id,
      providerName: provider?.name,
      configOptions: session.configOptions ?? [],
      availableCommands: session.availableCommands ?? [],
      customModels: resolveAgentCustomModels(session.agentName, snap, this.env),
      customModelsSupported: profile.customModels,
      modelProviders: providers,
      liveProviderSwitch: session.sideChat ? false : profile.liveProviderSwitch,
      subagentModelsSupported: profile.subagentModel,
      subagentModel: this.subagentModels.get(session.sessionId) ?? null,
      usage,
      canRewind: this.cursors.hasRewindCursor(session.sessionId),
      ephemeralFork: Boolean(caps?.fork && caps?.ephemeralFork),
      ephemeral: session.ephemeral,
      sideOf: session.sideChat ? {
        parentSessionId: session.sideChat.parentSessionId,
        parentTitle: parent?.title || session.title || 'Main session',
        forkedAt: session.sideChat.forkedAt,
      } : undefined,
    };
  }

  private snapshotOf(sessionId: string): WebTranscriptSnapshot {
    const raw = this.transcripts.snapshot(sessionId);
    const entries = raw?.entries ?? [];
    const tools: Record<string, WebToolView> = {};
    for (const entry of entries) {
      if (entry.kind === 'tool') {
        const inv = this.tools.get(sessionId, entry.toolCallId);
        if (inv) { tools[entry.toolCallId] = toToolView(inv); }
      }
    }
    return { sessionId, entries, tools };
  }

  async dispose(): Promise<void> {
    if (this.disposed) { return; }
    this.disposed = true;
    this.watcher.dispose();
    this.permissionBridge.cancelAll();
    this.elicitationBridge.cancelAll();
    this.connector.clear();
    this.connections.dispose();
    this.agentManager.dispose();
    this.sessionUpdates.dispose();
    this.removeAllListeners();
    log('WebSessionRuntime disposed.');
  }
}
