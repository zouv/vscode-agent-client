import * as vscode from 'vscode';
import { withDeadline } from '../utils/AsyncDeadline';
import { Readable, Writable } from 'node:stream';
import type { ChildProcess } from 'node:child_process';
import {
  client as createClient,
  PROTOCOL_VERSION,
  ndJsonStream,
  type AuthenticateRequest,
  type AuthenticateResponse,
  type CancelNotification,
  type ClientConnection,
  type ClientContext,
  type CloseSessionRequest,
  type DeleteSessionRequest,
  type ForkSessionRequest,
  type ForkSessionResponse,
  type InitializeRequest,
  type InitializeResponse,
  type ListSessionsRequest,
  type ListSessionsResponse,
  type LoadSessionRequest,
  type LoadSessionResponse,
  type LogoutRequest,
  type LogoutResponse,
  type NewSessionRequest,
  type NewSessionResponse,
  type PromptRequest,
  type PromptResponse,
  type ResumeSessionRequest,
  type ResumeSessionResponse,
  type RewindSessionRequest,
  type RewindSessionResponse,
  type SetSessionConfigOptionRequest,
  type SetSessionConfigOptionResponse,
  type SetSessionModeRequest,
  type SetSessionModeResponse,
  type Stream,
} from '@agentclientprotocol/sdk/unstable';

import { ElicitationHandler } from '../handlers/ElicitationHandler';
import type { ElicitationBridge } from '../handlers/ElicitationBridge';
import { FileSystemHandler } from '../handlers/FileSystemHandler';
import { PermissionHandler } from '../handlers/PermissionHandler';
import type { PermissionBridge } from '../handlers/PermissionBridge';
import type { SessionUpdateHandler } from '../handlers/SessionUpdateHandler';
import { TerminalHandler, newRetainedTerminalPool } from '../handlers/TerminalHandler';
import { log, logError, logTraffic } from '../utils/Logger';
import { readPackageVersion } from '../utils/BuildInfo';
import { AcpClientImpl } from './AcpClientImpl';

/** The subset of ACP agent methods the client calls, over the SDK v2 client connection. */
export interface AcpConnection {
  readonly signal: AbortSignal;
  initialize(params: InitializeRequest): Promise<InitializeResponse>;
  newSession(params: NewSessionRequest): Promise<NewSessionResponse>;
  loadSession(params: LoadSessionRequest): Promise<LoadSessionResponse>;
  resumeSession(params: ResumeSessionRequest): Promise<ResumeSessionResponse>;
  unstable_forkSession(params: ForkSessionRequest): Promise<ForkSessionResponse>;
  rewindSession(params: RewindSessionRequest): Promise<RewindSessionResponse | void>;
  prompt(params: PromptRequest): Promise<PromptResponse>;
  cancel(params: CancelNotification): Promise<void>;
  setSessionMode(params: SetSessionModeRequest): Promise<SetSessionModeResponse>;
  setSessionConfigOption(params: SetSessionConfigOptionRequest): Promise<SetSessionConfigOptionResponse>;
  listSessions(params: ListSessionsRequest): Promise<ListSessionsResponse>;
  deleteSession(params: DeleteSessionRequest): Promise<void>;
  closeSession(params: CloseSessionRequest): Promise<void>;
  authenticate(params: AuthenticateRequest): Promise<AuthenticateResponse>;
  logout(params: LogoutRequest): Promise<LogoutResponse>;
  extMethod(method: string, params: Record<string, unknown>): Promise<Record<string, unknown>>;
}

class AcpConnectionHandle implements AcpConnection {
  constructor(private readonly ctx: ClientContext, private readonly connection: ClientConnection) {}

  get signal(): AbortSignal { return this.connection.signal; }
  initialize(params: InitializeRequest): Promise<InitializeResponse> {
    return this.ctx.request('initialize', params);
  }
  newSession(params: NewSessionRequest): Promise<NewSessionResponse> {
    return this.ctx.request('session/new', params);
  }
  loadSession(params: LoadSessionRequest): Promise<LoadSessionResponse> {
    return this.ctx.request('session/load', params) as Promise<LoadSessionResponse>;
  }
  resumeSession(params: ResumeSessionRequest): Promise<ResumeSessionResponse> {
    return this.ctx.request('session/resume', params);
  }
  unstable_forkSession(params: ForkSessionRequest): Promise<ForkSessionResponse> {
    return this.ctx.request('session/fork', params);
  }
  rewindSession(params: RewindSessionRequest): Promise<RewindSessionResponse | void> {
    return this.ctx.request('session/rewind', params);
  }
  prompt(params: PromptRequest): Promise<PromptResponse> {
    return this.ctx.request('session/prompt', params);
  }
  cancel(params: CancelNotification): Promise<void> {
    return this.ctx.notify('session/cancel', params);
  }
  setSessionMode(params: SetSessionModeRequest): Promise<SetSessionModeResponse> {
    return this.ctx.request('session/set_mode', params);
  }
  setSessionConfigOption(params: SetSessionConfigOptionRequest): Promise<SetSessionConfigOptionResponse> {
    return this.ctx.request('session/set_config_option', params);
  }
  listSessions(params: ListSessionsRequest): Promise<ListSessionsResponse> {
    return this.ctx.request('session/list', params);
  }
  deleteSession(params: DeleteSessionRequest): Promise<void> {
    return this.ctx.request('session/delete', params).then(() => undefined);
  }
  closeSession(params: CloseSessionRequest): Promise<void> {
    return this.ctx.request('session/close', params).then(() => undefined);
  }
  authenticate(params: AuthenticateRequest): Promise<AuthenticateResponse> {
    return this.ctx.request('authenticate', params);
  }
  logout(params: LogoutRequest): Promise<LogoutResponse> {
    return this.ctx.request('logout', params);
  }
  extMethod(method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.ctx.request(method, params);
  }
}

export interface ConnectionInfo {
  agentId: string;
  connection: AcpConnection;
  client: AcpClientImpl;
  initResponse: InitializeResponse;
  terminals: TerminalHandler;
  /** `_session/steering` is advertised in `initialize._meta.steering.supported`. */
  supportsSteering: boolean;
}

/**
 * After the SDK closes a connection we wait this long before declaring it lost, so a
 * process that is exiting anyway reports through `agent-closed` (with its exit code) first.
 */
export const CONNECTION_LOST_GRACE_MS = 500;

export type ConnectionLostListener = (agentId: string, reason: unknown) => void;

function tapStream(stream: Stream): Stream {
  const send = new TransformStream({
    transform(chunk: unknown, controller) {
      logTraffic('send', chunk);
      controller.enqueue(chunk);
    },
  });
  const recv = new TransformStream({
    transform(chunk: unknown, controller) {
      logTraffic('recv', chunk);
      controller.enqueue(chunk);
    },
  });
  void send.readable.pipeTo(stream.writable).catch(e => logError('traffic tap (send) closed', e));
  void stream.readable.pipeTo(recv.writable).catch(e => logError('traffic tap (recv) closed', e));
  return { writable: send.writable, readable: recv.readable };
}

/** Builds an ACP `ClientSideConnection` per agent process and runs the `initialize` handshake. */
export class ConnectionManager {
  private disposed = false;
  private readonly pendingTerminals = new Map<string, TerminalHandler>();
  /** Released/retired VS Code terminals of every connection, capped (see RETAINED_TERMINAL_CAP). */
  private readonly retainedTerminals = newRetainedTerminalPool();
  private readonly connections = new Map<string, ConnectionInfo>();
  private readonly lostListeners = new Set<ConnectionLostListener>();

  constructor(
    private readonly sessionUpdates: SessionUpdateHandler,
    private readonly permissionBridge?: PermissionBridge,
    private readonly elicitationBridge?: ElicitationBridge,
    private readonly options: { initializeTimeoutMs?: number } = {},
  ) {}

  async connect(agentId: string, child: ChildProcess, signal?: AbortSignal): Promise<ConnectionInfo> {
    if (this.disposed) { throw new Error('Connection manager is disposed.'); }
    this.sessionUpdates.activateAgent(agentId);
    if (!child.stdout || !child.stdin) {
      throw new Error('Agent process missing stdio streams');
    }
    log(`ConnectionManager: connecting to agent ${agentId}`);

    const stream = tapStream(ndJsonStream(
      Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
      Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
    ));

    const terminals = new TerminalHandler(this.retainedTerminals);
    this.pendingTerminals.set(agentId, terminals);
    const client = new AcpClientImpl({
      fs: new FileSystemHandler(),
      terminal: terminals,
      permission: new PermissionHandler(this.permissionBridge),
      sessionUpdate: this.sessionUpdates,
      elicitation: new ElicitationHandler(this.elicitationBridge),
    }, agentId);
    const app = createClient({ name: 'vscode-agent-client' })
      .onRequest('session/request_permission', ctx => client.requestPermission(ctx.params))
      .onRequest('fs/read_text_file', ctx => client.readTextFile(ctx.params))
      .onRequest('fs/write_text_file', ctx => client.writeTextFile(ctx.params))
      .onRequest('terminal/create', ctx => client.createTerminal(ctx.params))
      .onRequest('terminal/output', ctx => client.terminalOutput(ctx.params))
      .onRequest('terminal/release', ctx => client.releaseTerminal(ctx.params))
      .onRequest('terminal/wait_for_exit', ctx => client.waitForTerminalExit(ctx.params))
      .onRequest('terminal/kill', ctx => client.killTerminal(ctx.params))
      .onRequest('elicitation/create', ctx => client.createElicitation(ctx.params))
      .onNotification('session/update', ctx => client.sessionUpdate(ctx.params));
    const rawConnection = app.connect(stream);
    const connection = new AcpConnectionHandle(rawConnection.agent, rawConnection);

    try {
      const configured = vscode.workspace.getConfiguration('vac').get<number>('connectionTimeoutMs', 60_000);
      const timeoutMs = this.options.initializeTimeoutMs ?? (Number.isFinite(configured) ? Math.max(1_000, Math.min(300_000, configured)) : 60_000);
      const initResponse = await withDeadline(() => connection.initialize({
        protocolVersion: PROTOCOL_VERSION,
        clientInfo: { name: 'vscode-agent-client', version: readPackageVersion() || '0.0.0' },
        clientCapabilities: {
          fs: { readTextFile: true, writeTextFile: true },
          terminal: true,
          // Without this the Claude adapter disables AskUserQuestion outright; `url` mode is
          // deliberately undeclared because agents fail closed on modes the client never renders.
          elicitation: { form: {} },
          // Draft (agent-client-protocol #1992): the adapter then reports each Claude Code
          // sub-agent as a child session (`subagent_update`), which we surface as a card.
          subagents: {},
          // The composer renders boolean options; without this agents must not send any.
          // Declaring compaction makes Claude replay a compact summary as
          // `compaction_update` instead of a user_message_chunk (a 64KB user bubble).
          // Cursors + rewind opt in to the unstable `cursor_update` / `session_rewound`
          // updates and the in-place `session/rewind` method.
          session: {
            configOptions: { boolean: {} },
            compaction: {},
            cursors: {},
            rewind: {},
          },
          // [CUSTOM- Agent map (2026-11-09): the adapter then enriches every
          // `subagent_update` with `_meta["vac/agentMap"]` (times, tokens, tool count,
          // summary). Without it the map still works from the RFD body, just sparser.
          _meta: { 'vac/agentMap': true },
        },
      }), timeoutMs, 'ACP initialize', signal);
      log(`ConnectionManager: initialized. Agent: ${initResponse.agentInfo?.name || 'unknown'} v${initResponse.agentInfo?.version || '?'}`);

      const meta = initResponse._meta as { steering?: { supported?: unknown } } | null | undefined;
      const supportsSteering = meta?.steering?.supported === true;
      log(`ConnectionManager: steering ${supportsSteering ? 'supported' : 'not supported'} by ${agentId}`);

      if (this.disposed || this.pendingTerminals.get(agentId) !== terminals) {
        throw new Error('Agent connection cancelled.');
      }
      const info: ConnectionInfo = { agentId, connection, client, initResponse, terminals, supportsSteering };
      this.connections.set(agentId, info);
      this.watchClose(info);
      return info;
    } catch (error) {
      terminals.dispose();
      this.sessionUpdates.releaseAgent(agentId);
      throw error;
    } finally {
      if (this.pendingTerminals.get(agentId) === terminals) { this.pendingTerminals.delete(agentId); }
    }
  }

  /**
   * Fires when the SDK closed a registered connection by itself (stream error, a message over
   * its size limit) while nobody removed it: every RPC on it now fails, so the owner has to
   * treat the agent as gone even though its process may still be alive.
   */
  onConnectionLost(listener: ConnectionLostListener): () => void {
    this.lostListeners.add(listener);
    return () => this.lostListeners.delete(listener);
  }

  private watchClose(info: ConnectionInfo): void {
    const signal = info.connection.signal as AbortSignal | undefined;
    if (!signal) { return; }
    const lost = () => {
      const timer = setTimeout(() => {
        if (this.disposed || this.connections.get(info.agentId) !== info) { return; }
        logError(`ConnectionManager: ACP connection to ${info.agentId} closed underneath a live registration`, signal.reason);
        for (const listener of Array.from(this.lostListeners)) {
          try { listener(info.agentId, signal.reason); } catch (e) { logError('connection-lost listener failed', e); }
        }
      }, CONNECTION_LOST_GRACE_MS);
      timer.unref?.();
    };
    if (signal.aborted) { lost(); } else { signal.addEventListener('abort', lost, { once: true }); }
  }

  getConnection(agentId: string): ConnectionInfo | undefined {
    return this.connections.get(agentId);
  }

  removeConnection(agentId: string): void {
    this.sessionUpdates.releaseAgent(agentId);
    this.pendingTerminals.get(agentId)?.dispose();
    this.pendingTerminals.delete(agentId);
    const terminals = this.connections.get(agentId)?.terminals;
    terminals?.retire();
    this.connections.delete(agentId);
  }

  dispose(): void {
    if (this.disposed) { return; }
    this.disposed = true;
    for (const [agentId, terminals] of this.pendingTerminals) {
      terminals.dispose();
      this.sessionUpdates.releaseAgent(agentId);
    }
    this.pendingTerminals.clear();
    this.retainedTerminals.clear();
    for (const info of this.connections.values()) {
      info.terminals.dispose();
      this.sessionUpdates.releaseAgent(info.agentId);
    }
    this.connections.clear();
    this.lostListeners.clear();
  }
}
