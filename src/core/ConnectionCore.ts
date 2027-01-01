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

import type { SessionUpdateHandler } from '../handlers/SessionUpdateHandler';
import { withDeadline } from '../utils/AsyncDeadline';
import { readPackageVersion } from '../utils/BuildInfo';
import { log, logError, logTraffic } from '../utils/LogCore';
import { AcpClientImpl, type ClientHandlers } from './AcpClientImpl';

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

export interface TerminalLifecycle {
  retire(): void;
  dispose(): void;
}

export interface ConnectionInfo<TTerminals extends TerminalLifecycle = TerminalLifecycle> {
  agentId: string;
  connection: AcpConnection;
  client: AcpClientImpl;
  initResponse: InitializeResponse;
  terminals: TTerminals;
  /** `_session/steering` is advertised in `initialize._meta.steering.supported`. */
  supportsSteering: boolean;
}

/**
 * After the SDK closes a connection we wait this long before declaring it lost, so a
 * process that is exiting anyway reports through `agent-closed` (with its exit code) first.
 */
export const CONNECTION_LOST_GRACE_MS = 500;

export type ConnectionLostListener = (agentId: string, reason: unknown) => void;

export interface ConnectionCoreOptions<TTerminals extends TerminalLifecycle = TerminalLifecycle> {
  initializeTimeoutMs?: number;
  getInitializeTimeoutMs?: () => number;
  createHandlers: (agentId: string) => { handlers: ClientHandlers; terminals: TTerminals };
  onDispose?: () => void;
  clientName?: string;
}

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

/** Pure-Node ACP connection manager: owns stdio→ndJsonStream, initialize handshake and close watch. */
export class ConnectionCore<TTerminals extends TerminalLifecycle = TerminalLifecycle> {
  private disposed = false;
  private readonly pendingTerminals = new Map<string, TTerminals>();
  private readonly connections = new Map<string, ConnectionInfo<TTerminals>>();
  private readonly lostListeners = new Set<ConnectionLostListener>();

  constructor(
    private readonly sessionUpdates: SessionUpdateHandler,
    private readonly options: ConnectionCoreOptions<TTerminals>,
  ) {}

  async connect(agentId: string, child: ChildProcess, signal?: AbortSignal): Promise<ConnectionInfo<TTerminals>> {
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

    const { handlers, terminals } = this.options.createHandlers(agentId);
    this.pendingTerminals.set(agentId, terminals);
    const client = new AcpClientImpl(handlers, agentId);
    const clientName = this.options.clientName ?? 'vscode-agent-client';
    const app = createClient({ name: clientName })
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
      const configured = this.options.getInitializeTimeoutMs?.() ?? 60_000;
      const timeoutMs = this.options.initializeTimeoutMs
        ?? (Number.isFinite(configured) ? Math.max(1_000, Math.min(300_000, configured)) : 60_000);
      const initResponse = await withDeadline(() => connection.initialize({
        protocolVersion: PROTOCOL_VERSION,
        clientInfo: { name: clientName, version: readPackageVersion() || '0.0.0' },
        clientCapabilities: {
          fs: { readTextFile: true, writeTextFile: true },
          terminal: true,
          elicitation: { form: {} },
          subagents: {},
          session: {
            configOptions: { boolean: {} },
            compaction: {},
            cursors: {},
            rewind: {},
          },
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
      const info: ConnectionInfo<TTerminals> = { agentId, connection, client, initResponse, terminals, supportsSteering };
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

  onConnectionLost(listener: ConnectionLostListener): () => void {
    this.lostListeners.add(listener);
    return () => this.lostListeners.delete(listener);
  }

  private watchClose(info: ConnectionInfo<TTerminals>): void {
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

  getConnection(agentId: string): ConnectionInfo<TTerminals> | undefined {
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
    this.options.onDispose?.();
    for (const info of this.connections.values()) {
      info.terminals.dispose();
      this.sessionUpdates.releaseAgent(info.agentId);
    }
    this.connections.clear();
    this.lostListeners.clear();
  }
}
