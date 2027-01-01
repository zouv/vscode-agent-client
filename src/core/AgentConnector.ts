import type { AgentCapabilities } from '@agentclientprotocol/sdk/unstable';

import { abortable } from '../utils/Abortable';
import { DeadlineExceededError, withDeadline } from '../utils/AsyncDeadline';
import type { AgentConfigEntry } from '../config/AgentConfigCore';
import type { AgentManager } from './AgentManager';
import type { ConnectionCore, ConnectionInfo, TerminalLifecycle } from './ConnectionCore';
import type { AgentCapabilitySummary } from './types';

/**
 * Per-task deadline of the control-plane queue: when it passes, the caller's promise rejects
 * with `DeadlineExceededError` and the queue moves on (the RPC itself may still answer later).
 */
export const CONTROL_PLANE_TIMEOUT_MS = 60_000;
/** `session/load` replays the whole history before answering, so it gets longer. */
export const SESSION_LOAD_TIMEOUT_MS = 300_000;
/** session/close is best-effort (the session is already gone locally): don't let it hold the queue long. */
export const SESSION_CLOSE_TIMEOUT_MS = 15_000;

export interface EnqueueOptions {
  timeoutMs?: number;
  label?: string;
}

export interface ConnectorHooks {
  resolveCwd(): string;
  resolveConfig(agentName: string): AgentConfigEntry | undefined;
  onConnected(agentName: string): void;
}

/** The SDK only says "ACP connection closed" when the process dies mid-handshake; keep stderr. */
function withStderr(error: unknown, stderr: string | undefined): unknown {
  const detail = (stderr ?? '').trim();
  if (!detail) { return error; }
  const message = error instanceof Error ? error.message : String(error);
  if (!message || message.includes(detail)) { return error; }
  const next = `${message}: ${detail.length > 300 ? `${detail.slice(0, 297)}...` : detail}`;
  if (error instanceof Error) { error.message = next; return error; }
  return new Error(next);
}

export function summarizeCapabilities(caps: AgentCapabilities | undefined | null): AgentCapabilitySummary {
  const sc = (caps as { sessionCapabilities?: Record<string, unknown> } | undefined | null)?.sessionCapabilities;
  const fork = sc?.fork as { _meta?: Record<string, unknown> } | null | undefined;
  return {
    list: !!sc?.list,
    load: !!(caps as { loadSession?: unknown } | undefined | null)?.loadSession,
    resume: !!sc?.resume,
    close: !!sc?.close,
    delete: !!sc?.delete,
    fork: !!sc?.fork,
    ephemeralFork: !!fork?._meta?.ephemeral,
    additionalDirectories: !!sc?.additionalDirectories,
    logout: !!(caps as { auth?: { logout?: unknown } } | undefined | null)?.auth?.logout,
  };
}

/**
 * Owns the agent-name ↔ process index, spawn-and-handshake de-duplication,
 * cached capabilities and the per-connection control-plane queue.
 */
export class AgentConnector<TTerminals extends TerminalLifecycle = TerminalLifecycle> {
  private readonly idByName = new Map<string, string>();
  private readonly nameById = new Map<string, string>();
  private readonly connecting = new Map<string, { promise: Promise<ConnectionInfo<TTerminals>>; controller: AbortController; agentId?: string }>();
  private disposed = false;
  private readonly capabilityCache = new Map<string, AgentCapabilitySummary>();
  private readonly queues = new Map<string, Promise<unknown>>();
  /** The launch config each running process was spawned with (to tell when it went stale). */
  private readonly spawnedWith = new Map<string, string>();

  constructor(
    private readonly agents: AgentManager,
    private readonly connections: ConnectionCore<TTerminals>,
    private readonly hooks: ConnectorHooks,
  ) {}

  isConnected(agentName: string): boolean { return this.idByName.has(agentName); }
  connectedNames(): string[] { return Array.from(this.idByName.keys()); }
  agentIdOf(agentName: string): string | undefined { return this.idByName.get(agentName); }
  nameOf(agentId: string): string | undefined { return this.nameById.get(agentId); }
  capabilities(agentName: string): AgentCapabilitySummary | undefined { return this.capabilityCache.get(agentName); }

  /** The running process was spawned with a launch config that no longer matches the current one. */
  isStale(agentName: string): boolean {
    const spawned = this.spawnedWith.get(agentName);
    return spawned !== undefined && this.idByName.has(agentName) && spawned !== JSON.stringify(this.hooks.resolveConfig(agentName) ?? null);
  }

  register(agentName: string, agentId: string): void {
    this.idByName.set(agentName, agentId);
    this.nameById.set(agentId, agentName);
  }

  /** Removes the indices and returns the process id so the caller can kill it. */
  detach(agentName: string): string | undefined {
    const agentId = this.idByName.get(agentName);
    this.idByName.delete(agentName);
    this.spawnedWith.delete(agentName);
    if (agentId) {
      this.nameById.delete(agentId);
      this.queues.delete(agentId);
    }
    return agentId;
  }

  /** Concurrent callers for one agent share a single spawn+handshake. */
  ensure(agentName: string, preferredCwd?: string): Promise<ConnectionInfo<TTerminals>> {
    if (this.disposed) { return Promise.reject(new Error('Agent connector is disposed.')); }
    const inFlight = this.connecting.get(agentName);
    if (inFlight) { return inFlight.promise; }
    const controller = new AbortController();
    const attempt = { promise: undefined as unknown as Promise<ConnectionInfo<TTerminals>>, controller, agentId: undefined as string | undefined };
    this.connecting.set(agentName, attempt);
    attempt.promise = abortable(controller.signal, () => this.ensureOnce(agentName, preferredCwd, attempt)).finally(() => {
      if (this.connecting.get(agentName) === attempt) { this.connecting.delete(agentName); }
    });
    return attempt.promise;
  }

  cancel(agentName: string): boolean {
    const attempt = this.connecting.get(agentName);
    if (!attempt) { return false; }
    this.connecting.delete(agentName);
    attempt.controller.abort();
    if (attempt.agentId) {
      this.connections.removeConnection(attempt.agentId);
      this.agents.killAgent(attempt.agentId);
    }
    return true;
  }

  /**
   * Control-plane RPCs (new/load/resume/close/delete/fork) run one at a time per connection;
   * prompts stay concurrent. Each task has a deadline measured from when it starts, so one
   * hung RPC cannot block every later one. Keep interactive UI (auth dialogs) out of tasks.
   */
  enqueue<T>(agentId: string, task: (expired: AbortSignal) => Promise<T>, opts: EnqueueOptions = {}): Promise<T> {
    const prev = this.queues.get(agentId) ?? Promise.resolve();
    const run = () => {
      if (this.disposed || !this.nameById.has(agentId) || !this.connections.getConnection(agentId)) {
        throw new Error('Agent connection cancelled.');
      }
      // `expired` aborts once the caller has been rejected, so a late answer can skip its side effects.
      const expired = new AbortController();
      return withDeadline(() => task(expired.signal), opts.timeoutMs ?? CONTROL_PLANE_TIMEOUT_MS, opts.label ?? 'ACP control-plane request')
        .catch((error: unknown) => {
          if (error instanceof DeadlineExceededError) { expired.abort(error); }
          throw error;
        });
    };
    const next = prev.then(run, run);
    this.queues.set(agentId, next.catch(() => undefined));
    return next;
  }

  clear(): void {
    this.idByName.clear();
    this.nameById.clear();
    this.disposed = true;
    for (const name of Array.from(this.connecting.keys())) { this.cancel(name); }
    this.connecting.clear();
    this.capabilityCache.clear();
    this.queues.clear();
    this.spawnedWith.clear();
  }

  private async ensureOnce(agentName: string, preferredCwd: string | undefined, attempt: { controller: AbortController; agentId?: string }): Promise<ConnectionInfo<TTerminals>> {
    const known = this.idByName.get(agentName);
    if (known) {
      const conn = this.connections.getConnection(known);
      if (conn) { return this.remember(agentName, conn); }
      this.detach(agentName);
    }

    for (const instance of this.agents.getRunningAgents()) {
      if (instance.name !== agentName) { continue; }
      const conn = this.connections.getConnection(instance.id);
      if (conn) {
        this.register(agentName, instance.id);
        return this.remember(agentName, conn);
      }
    }

    const config = this.hooks.resolveConfig(agentName);
    if (!config) { throw new Error(`Unknown agent: ${agentName}.`); }

    const refresh = this.agents.refreshRuntimeIfStale(agentName, config, attempt.controller.signal);
    if (refresh) { await refresh; }
    if (attempt.controller.signal.aborted || this.disposed) {
      throw new Error('Agent connection cancelled.');
    }
    const instance = this.agents.spawnAgent(agentName, config, preferredCwd || this.hooks.resolveCwd());
    attempt.agentId = instance.id;
    let conn: ConnectionInfo<TTerminals>;
    try {
      conn = await this.connections.connect(instance.id, instance.process, attempt.controller.signal);
    } catch (e) {
      const stderr = this.agents.lastStderrOf(instance.id);
      this.agents.killAgent(instance.id);
      throw withStderr(e, stderr);
    }
    if (attempt.controller.signal.aborted || this.disposed) {
      this.connections.removeConnection(instance.id);
      this.agents.killAgent(instance.id);
      throw new Error('Agent connection cancelled.');
    }
    this.register(agentName, instance.id);
    this.spawnedWith.set(agentName, JSON.stringify(config));
    this.remember(agentName, conn);
    this.hooks.onConnected(agentName);
    return conn;
  }

  private remember(agentName: string, conn: ConnectionInfo<TTerminals>): ConnectionInfo<TTerminals> {
    this.capabilityCache.set(agentName, summarizeCapabilities(conn.initResponse.agentCapabilities));
    return conn;
  }
}
