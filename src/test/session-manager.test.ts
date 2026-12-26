// SessionManager 的协议细节：不起真实 agent，用替身连接核对发出去的请求形状。
import * as assert from 'assert';
import type { ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type * as vscode from 'vscode';

import { AgentManager, type AgentInstance } from '../core/AgentManager';
import { summarizeCapabilities } from '../core/AgentConnector';
import { setAuthSecrets, takesApiKey } from '../core/auth';
import { ConnectionManager, type ConnectionInfo } from '../core/ConnectionManager';
import { SessionHistoryStore } from '../core/SessionHistoryStore';
import { SessionManager } from '../core/SessionManager';
import type { AgentCapabilitySummary } from '../core/types';
import { SessionUpdateHandler } from '../handlers/SessionUpdateHandler';

type Call = { method: string; params: unknown };

/** One fake connection whose ACP methods record their params; `newSession` can be made to fail. */
function fakeConnection(calls: Call[], opts: { failNewSession?: boolean } = {}): ConnectionInfo {
  const record = (method: string) => async (params: unknown) => {
    calls.push({ method, params });
    if (method === 'newSession') {
      if (opts.failNewSession) { throw new Error('cwd rejected'); }
      return { sessionId: `s-${calls.length}` };
    }
    if (method === 'unstable_forkSession') { return { sessionId: `side-${calls.length}` }; }
    return method === 'setSessionConfigOption' ? { configOptions: [] } : {};
  };
  return {
    agentId: 'agent_1',
    connection: {
      newSession: record('newSession'),
      setSessionConfigOption: record('setSessionConfigOption'),
      unstable_forkSession: record('unstable_forkSession'),
      closeSession: record('closeSession'),
      deleteSession: record('deleteSession'),
    },
    client: {},
    initResponse: { protocolVersion: 1 },
    terminals: { killAll() { /* none */ }, dispose() { /* none */ } },
    supportsSteering: false,
  } as unknown as ConnectionInfo;
}

class RecordingAgents extends AgentManager {
  readonly killed: string[] = [];
  override killAgent(agentId: string): boolean { this.killed.push(agentId); return true; }
  override getRunningAgents(): AgentInstance[] { return []; }
  override spawnAgent(): AgentInstance { return { id: 'agent_1', name: 'x', process: {} as ChildProcess, config: { command: 'x' } }; }
}

class FixedConnections extends ConnectionManager {
  constructor(private readonly info: ConnectionInfo) { super(new SessionUpdateHandler()); }
  override getConnection(): ConnectionInfo | undefined { return this.info; }
}

function managerWith(info: ConnectionInfo, agents = new RecordingAgents()): SessionManager {
  const manager = new SessionManager(agents, new FixedConnections(info));
  (manager as unknown as { ensureConnected: () => Promise<ConnectionInfo> }).ensureConnected = async () => info;
  return manager;
}

function seed(manager: SessionManager, sessionId: string, configOptions: unknown[] = []): void {
  manager.seedSession({
    sessionId,
    agentId: 'agent_1',
    agentName: 'Codex CLI',
    agentDisplayName: 'Codex CLI',
    cwd: process.cwd(),
    createdAt: new Date().toISOString(),
    initResponse: {},
    modes: null,
    models: null,
    configOptions,
    availableCommands: [],
  } as unknown as Parameters<SessionManager['seedSession']>[0]);
}

function setCapabilities(manager: SessionManager, overrides: Partial<AgentCapabilitySummary>): void {
  const capabilities: AgentCapabilitySummary = {
    list: false,
    load: false,
    resume: false,
    close: false,
    delete: false,
    fork: false,
    ephemeralFork: false,
    additionalDirectories: false,
    logout: false,
    ...overrides,
  };
  (manager as unknown as { getCachedCapabilities: () => AgentCapabilitySummary }).getCachedCapabilities = () => capabilities;
}

suite('session manager: protocol details', () => {
  test('summarizes the ephemeral fork capability from fork._meta', () => {
    const supported = summarizeCapabilities({
      sessionCapabilities: { fork: { _meta: { ephemeral: {} } } },
    } as never);
    const plainFork = summarizeCapabilities({
      sessionCapabilities: { fork: {} },
    } as never);

    assert.strictEqual(supported.fork, true);
    assert.strictEqual(supported.ephemeralFork, true);
    assert.strictEqual(plainFork.fork, true);
    assert.strictEqual(plainFork.ephemeralFork, false);
  });

  test('boolean config options go on the wire typed; select options stay strings', async () => {
    const calls: Call[] = [];
    const manager = managerWith(fakeConnection(calls));
    seed(manager, 's1', [
      { id: 'fast', name: 'Fast', type: 'boolean', currentValue: false },
      { id: 'effort', name: 'Effort', type: 'select', currentValue: 'low', options: [] },
    ]);

    await manager.setConfigOption('s1', 'fast', 'true');
    await manager.setConfigOption('s1', 'effort', 'high');

    assert.deepStrictEqual(calls.map(c => c.params), [
      { sessionId: 's1', configId: 'fast', type: 'boolean', value: true },
      { sessionId: 's1', configId: 'effort', value: 'high' },
    ]);
  });

  test('a failed session/new keeps the agent process and its other sessions alive', async () => {
    const calls: Call[] = [];
    const agents = new RecordingAgents();
    const manager = managerWith(fakeConnection(calls, { failNewSession: true }), agents);
    seed(manager, 'sibling');

    await assert.rejects(manager.createSession('Codex CLI', { cwd: process.cwd() }), /cwd rejected/);

    assert.deepStrictEqual(agents.killed, []);
    assert.ok(manager.getSession('sibling'), 'the sibling session must survive');
  });

  test('side fork registers inherited state without loading, focusing, or exposing a main tab', async () => {
    const calls: Call[] = [];
    const manager = managerWith(fakeConnection(calls));
    setCapabilities(manager, { fork: true, ephemeralFork: true });
    seed(manager, 'source', [
      { id: 'model', name: 'Model', type: 'select', currentValue: 'fast', options: [] },
    ]);
    const source = manager.getSession('source')!;
    source.additionalDirectories = ['/workspace/shared'];
    source.title = 'Main session';
    source.modes = {
      currentModeId: 'ask',
      availableModes: [{ id: 'ask', name: 'Ask' }, { id: 'code', name: 'Code' }],
    };
    source.models = {
      currentModelId: 'fast',
      availableModels: [{ modelId: 'fast', name: 'Fast' }],
    };
    source.availableCommands = [{ name: 'review', description: 'Review' }];
    manager.focusSession('source');
    const origins: string[] = [];
    manager.on('session-created', (_id, _agent, origin) => origins.push(origin));

    const side = await manager.forkSideSession('Codex CLI', 'source');
    const secondSide = await manager.forkSideSession('Codex CLI', 'source');

    assert.notStrictEqual(side.sessionId, secondSide.sessionId);
    assert.deepStrictEqual(calls.map(call => call.method), ['unstable_forkSession', 'unstable_forkSession']);
    assert.deepStrictEqual(calls[0].params, {
      sessionId: 'source',
      cwd: process.cwd(),
      additionalDirectories: ['/workspace/shared'],
      _meta: { ephemeral: true },
    });
    assert.strictEqual(manager.getActiveSessionId(), 'source');
    assert.deepStrictEqual(origins, ['side', 'side']);
    assert.strictEqual(side.ephemeral, true);
    assert.strictEqual(secondSide.ephemeral, true);
    assert.deepStrictEqual(side.sideChat, { parentSessionId: 'source', forkedAt: side.createdAt });
    assert.deepStrictEqual(secondSide.sideChat, { parentSessionId: 'source', forkedAt: secondSide.createdAt });
    assert.deepStrictEqual(manager.getMainLiveSessions().map(session => session.sessionId), ['source']);
    assert.deepStrictEqual(manager.getLiveSessions().map(session => session.sessionId), ['source', side.sessionId, secondSide.sessionId]);
    assert.deepStrictEqual(manager.getSessionIdsForAgent('Codex CLI'), ['source']);
    assert.deepStrictEqual(manager.getSessionIdsForAgent('Codex CLI', { includeSide: true }), ['source', side.sessionId, secondSide.sessionId]);
    assert.strictEqual(side.modes?.currentModeId, 'ask');
    assert.strictEqual(side.models?.currentModelId, 'fast');
    assert.strictEqual(side.configOptions?.[0]?.id, 'model');
    assert.strictEqual(side.availableCommands[0]?.name, 'review');
    side.modes!.currentModeId = 'code';
    assert.strictEqual(source.modes?.currentModeId, 'ask');
    manager.focusSession(side.sessionId);
    assert.strictEqual(manager.getActiveSessionId(), 'source');
    await assert.rejects(manager.forkSideSession('Codex CLI', side.sessionId), /live main session/);
    await assert.rejects(manager.forkSession('Codex CLI', side.sessionId), /live main session/);
  });

  test('side fork fails cleanly when the agent does not advertise fork', async () => {
    const calls: Call[] = [];
    const manager = managerWith(fakeConnection(calls));
    seed(manager, 'source');

    await assert.rejects(manager.forkSideSession('Codex CLI', 'source'), /does not support session\/fork/);

    assert.deepStrictEqual(calls, []);
    assert.deepStrictEqual(manager.getLiveSessions().map(session => session.sessionId), ['source']);
  });

  test('side fork fails cleanly when the agent cannot fork ephemerally', async () => {
    const calls: Call[] = [];
    const manager = managerWith(fakeConnection(calls));
    setCapabilities(manager, { fork: true });
    seed(manager, 'source');

    await assert.rejects(manager.forkSideSession('Codex CLI', 'source'), /does not support ephemeral session\/fork/);

    assert.deepStrictEqual(calls, []);
    assert.deepStrictEqual(manager.getLiveSessions().map(session => session.sessionId), ['source']);
  });

  test('deleting an ephemeral session closes it without agent session/delete', async () => {
    const calls: Call[] = [];
    const manager = managerWith(fakeConnection(calls));
    setCapabilities(manager, { close: true, delete: true });
    seed(manager, 'side');
    manager.getSession('side')!.ephemeral = true;

    await manager.deleteSession('Codex CLI', 'side');

    assert.deepStrictEqual(calls.map(call => call.method), ['closeSession']);
    assert.strictEqual(manager.getSession('side'), undefined);
  });

  test('deleting an idle side settles pending requests before close and delete', async () => {
    const calls: Call[] = [];
    const manager = managerWith(fakeConnection(calls));
    setCapabilities(manager, { close: true, delete: true });
    seed(manager, 'side');
    const order: string[] = [];
    let permissionsCancelled = false;
    let formsCancelled = false;
    manager.setPermissionBridge({
      cancelSession: () => {
        if (!permissionsCancelled) { order.push('permissions'); }
        permissionsCancelled = true;
      },
    } as never);
    manager.setElicitationBridge({
      cancelSession: () => {
        if (!formsCancelled) { order.push('forms'); }
        formsCancelled = true;
      },
    } as never);
    manager.on('session-closed', () => order.push('removed'));

    await manager.deleteSession('Codex CLI', 'side');

    assert.deepStrictEqual(order, ['permissions', 'forms', 'removed']);
    assert.deepStrictEqual(calls.map(call => call.method), ['closeSession', 'deleteSession']);
    assert.strictEqual(manager.getSession('side'), undefined);
  });

  test('auth required mid-prompt: a stored API key authenticates silently and the prompt is retried', async () => {
    const stored = new Map<string, string>([['vac.apiKey.Codex CLI', 'sk-test']]);
    setAuthSecrets({
      get: async (k: string) => stored.get(k),
      store: async (k: string, v: string) => { stored.set(k, v); },
      delete: async (k: string) => { stored.delete(k); },
    } as unknown as vscode.SecretStorage);

    const calls: Call[] = [];
    let prompts = 0;
    const info = fakeConnection(calls);
    Object.assign(info.connection, {
      prompt: async () => {
        prompts++;
        if (prompts === 1) { throw Object.assign(new Error('Authentication required'), { code: -32000 }); }
        return { stopReason: 'end_turn' };
      },
      authenticate: async (params: unknown) => { calls.push({ method: 'authenticate', params }); return {}; },
    });
    (info as { initResponse: unknown }).initResponse = {
      protocolVersion: 1,
      authMethods: [
        { id: 'chat-gpt', name: 'ChatGPT' },
        { id: 'api-key', name: 'API Key', _meta: { 'api-key': { provider: 'openai' } } },
      ],
    };
    const manager = managerWith(info);
    seed(manager, 's1');

    const response = await manager.sendPrompt('s1', 'hi');

    assert.strictEqual(response.stopReason, 'end_turn');
    assert.strictEqual(prompts, 2);
    assert.deepStrictEqual(calls.map(c => c.params), [
      { methodId: 'api-key', _meta: { 'api-key': { apiKey: 'sk-test' } } },
    ]);
  });

  test('only methods marked _meta["api-key"] take a client-supplied key', () => {
    assert.strictEqual(takesApiKey({ id: 'a', name: 'A', _meta: { 'api-key': { provider: 'openai' } } }), true);
    assert.strictEqual(takesApiKey({ id: 'b', name: 'B' }), false);
    assert.strictEqual(takesApiKey({ id: 'c', name: 'C', _meta: { 'api-key': null } }), false);
  });

  // [CUSTOM- "prompt went out" is one event even when auth retries the call:
  // the panel consumes the pending attachments from it (they must not linger for
  // the whole turn, but a retry must not broadcast an empty list twice either).
  test('sendPrompt reports the dispatch once, before the prompt RPC', async () => {
    const stored = new Map<string, string>([['vac.apiKey.Codex CLI', 'sk-test']]);
    setAuthSecrets({
      get: async (k: string) => stored.get(k),
      store: async (k: string, v: string) => { stored.set(k, v); },
      delete: async (k: string) => { stored.delete(k); },
    } as unknown as vscode.SecretStorage);

    const calls: Call[] = [];
    let prompts = 0;
    const info = fakeConnection(calls);
    let dispatchedAtPrompt = -1;
    let dispatched = 0;
    Object.assign(info.connection, {
      prompt: async () => {
        prompts++;
        if (prompts === 1) { throw Object.assign(new Error('Authentication required'), { code: -32000 }); }
        dispatchedAtPrompt = dispatched;
        return { stopReason: 'end_turn' };
      },
      authenticate: async () => ({}),
    });
    (info as { initResponse: unknown }).initResponse = {
      protocolVersion: 1,
      authMethods: [{ id: 'api-key', name: 'API Key', _meta: { 'api-key': { provider: 'openai' } } }],
    };
    const manager = managerWith(info);
    seed(manager, 's1');

    await manager.sendPrompt('s1', 'hi', () => { dispatched++; });

    assert.strictEqual(prompts, 2);
    assert.strictEqual(dispatched, 1, 'one dispatch per prompt, not one per auth retry');
    assert.strictEqual(dispatchedAtPrompt, 1, 'the callback runs before the RPC that actually succeeds');
  });
});

// [CUSTOM- 2026-12-22] 会话恢复模型 / 同会话切换提供商。
suite('session manager: provider switch and config restoration', () => {
  class MemoryMemento {
    private readonly values = new Map<string, unknown>();
    get<T>(key: string, fallback?: T): T | undefined {
      return (this.values.has(key) ? this.values.get(key) : fallback) as T | undefined;
    }
    update(key: string, value: unknown): Promise<void> {
      if (value === undefined) { this.values.delete(key); } else { this.values.set(key, value); }
      return Promise.resolve();
    }
    keys(): readonly string[] { return [...this.values.keys()]; }
  }

  class SwitchAgents extends AgentManager {
    override spawnAgent(name: string): AgentInstance {
      return { id: `agent-${name}`, name, process: {} as ChildProcess, config: { command: 'unused' } };
    }
    override getRunningAgents(): AgentInstance[] { return []; }
    override killAgent(): boolean { return true; }
  }

  class SwitchConnections extends ConnectionManager {
    private readonly live = new Map<string, ConnectionInfo>();
    constructor(
      private readonly make: (agentId: string) => ConnectionInfo,
      updates: SessionUpdateHandler = new SessionUpdateHandler(),
    ) {
      super(updates);
    }
    override async connect(agentId: string): Promise<ConnectionInfo> {
      const conn = this.make(agentId);
      this.live.set(agentId, conn);
      return conn;
    }
    override getConnection(agentId: string): ConnectionInfo | undefined { return this.live.get(agentId); }
    override removeConnection(agentId: string): void {
      this.live.delete(agentId);
      super.removeConnection(agentId);
    }
    override dispose(): void {
      this.live.clear();
      super.dispose();
    }
  }

  const modelOption = (currentValue: string, values: string[]) => ({
    id: 'model', name: 'Model', category: 'model', type: 'select', currentValue,
    options: values.map(value => ({ value, name: value })),
  });
  const modeOption = (currentValue: string) => ({
    id: 'mode', name: 'Mode', category: 'mode', type: 'select', currentValue,
    options: [{ value: 'ask', name: 'Ask' }, { value: 'plan', name: 'Plan' }],
  });

  function configurableConnection(
    agentId: string,
    calls: Call[],
    defaults: { options: unknown[]; loadOptions?: unknown[] },
  ): ConnectionInfo {
    let current = defaults.options.map(option => ({ ...(option as Record<string, unknown>) }));
    const clone = () => current.map(option => ({ ...option }));
    const apply = (params: { configId: string; value: unknown; type?: string }) => {
      current = current.map(option => option.id === params.configId
        ? { ...option, currentValue: params.type === 'boolean' ? params.value === true : params.value }
        : option);
    };
    const connection = {
      resumeSession: async (params: unknown) => {
        calls.push({ method: 'resumeSession', params });
        current = defaults.options.map(option => ({ ...(option as Record<string, unknown>) }));
        return { configOptions: clone() };
      },
      loadSession: async (params: unknown) => {
        calls.push({ method: 'loadSession', params });
        const options = defaults.loadOptions ?? defaults.options;
        current = options.map(option => ({ ...(option as Record<string, unknown>) }));
        return { configOptions: clone() };
      },
      setSessionConfigOption: async (params: { configId: string; value: unknown; type?: string }) => {
        calls.push({ method: 'setSessionConfigOption', params });
        apply(params);
        return { configOptions: clone() };
      },
      closeSession: async (params: unknown) => {
        calls.push({ method: 'closeSession', params });
        return {};
      },
    };
    return {
      agentId,
      connection,
      client: {},
      initResponse: {
        protocolVersion: 1,
        agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {}, close: {} } },
      },
      terminals: { killAll() { /* none */ }, dispose() { /* none */ } },
      supportsSteering: false,
    } as unknown as ConnectionInfo;
  }

  test('switching providers re-resumes the same session on the target connection and keeps mode/model', async () => {
    const previousHome = process.env.VAC_HOME;
    const home = mkdtempSync(join(tmpdir(), 'vac-provider-switch-'));
    writeFileSync(join(home, 'config.json'), JSON.stringify({
      version: 1,
      values: {
        'vac.modelProviders': [{
          id: 'GS', name: 'GS', apiType: 'anthropic',
          baseUrl: 'https://gs.example', anthropicBaseUrl: 'https://gs.example',
          models: [{ modelId: 'gs-model', name: 'GS Model' }],
        }],
      },
    }));
    process.env.VAC_HOME = home;
    try {
      const calls: Call[] = [];
      const baseId = 'agent-Claude Code';
      const targetId = 'agent-Claude Code@GS';
      const baseConn = configurableConnection(baseId, calls, {
        options: [modelOption('sonnet', ['sonnet']), modeOption('plan')],
      });
      const targetConn = configurableConnection(targetId, calls, {
        options: [modelOption('sonnet', ['sonnet', 'gs-model']), modeOption('ask')],
      });
      const agents = new SwitchAgents();
      const updates = new SessionUpdateHandler();
      const connections = new SwitchConnections(agentId =>
        agentId === targetId ? targetConn : baseConn, updates);
      const manager = new SessionManager(agents, connections, updates);
      const history = new SessionHistoryStore(new MemoryMemento() as unknown as vscode.Memento);
      manager.setHistoryStore(history);
      const base = await manager.ensureConnected('Claude Code');
      const session = {
        sessionId: 's1', agentId: base.agentId, agentName: 'Claude Code', agentDisplayName: 'Claude Code',
        cwd: process.cwd(), createdAt: new Date().toISOString(), initResponse: base.initResponse,
        modes: null, models: null,
        configOptions: [modelOption('sonnet', ['sonnet']), modeOption('plan')],
        availableCommands: [], title: 'Same conversation',
      };
      manager.seedSession(session as unknown as Parameters<SessionManager['seedSession']>[0]);
      manager.focusSession('s1');
      history.upsertNew('Claude Code', session.cwd, 's1');
      history.setConfigValues('Claude Code', 's1', { model: 'sonnet', mode: 'plan' });

      const switched = await manager.switchProvider('s1', 'GS', 'gs-model');
      await new Promise(resolve => setTimeout(resolve, 10));

      assert.strictEqual(switched, session);
      assert.strictEqual(session.agentName, 'Claude Code@GS');
      assert.strictEqual(session.agentId, targetId);
      assert.strictEqual(session.title, 'Same conversation');
      assert.strictEqual(updates.accepts('s1', baseId), false, 'old connection no longer owns the session id');
      assert.strictEqual(updates.accepts('s1', targetId), true, 'target connection owns the session id');
      assert.deepStrictEqual(manager.getSessionIdsForAgent('Claude Code'), []);
      assert.deepStrictEqual(manager.getSessionIdsForAgent('Claude Code@GS'), ['s1']);
      const resume = calls.find(call => call.method === 'resumeSession' && call.params);
      assert.ok(resume, 'the same session is resumed on the target connection');
      assert.strictEqual((resume.params as { sessionId: string }).sessionId, 's1');
      const env = ((resume.params as { _meta?: { claudeCode?: { options?: { env?: Record<string, string> } } } })
        ._meta?.claudeCode?.options?.env) ?? {};
      assert.strictEqual(env.ANTHROPIC_BASE_URL, 'https://gs.example');
      assert.ok(calls.some(call => call.method === 'closeSession' && call.params), 'the old connection releases the session');
      const current = Object.fromEntries((session.configOptions ?? []).map(option => [
        option.id, (option as { currentValue?: unknown }).currentValue,
      ]));
      assert.deepStrictEqual(current, { model: 'gs-model', mode: 'plan' });
      assert.strictEqual(history.get('Claude Code', 's1'), undefined);
      assert.ok(history.get('Claude Code@GS', 's1'));
      assert.deepStrictEqual(history.getConfigValues('Claude Code@GS', 's1'),
        { model: 'gs-model', mode: 'plan' });
    } finally {
      if (previousHome === undefined) { delete process.env.VAC_HOME; }
      else { process.env.VAC_HOME = previousHome; }
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('resumeSession and loadSession restore the saved model and mode', async () => {
    for (const load of [false, true]) {
      const calls: Call[] = [];
      const agentId = 'agent-Claude Code';
      const connection = configurableConnection(agentId, calls, {
        options: [modelOption('sonnet', ['sonnet', 'deepseek/deepseek-v4.1-flash']), modeOption('ask')],
      });
      const manager = new SessionManager(new SwitchAgents(), new SwitchConnections(() => connection));
      const history = new SessionHistoryStore(new MemoryMemento() as unknown as vscode.Memento);
      manager.setHistoryStore(history);
      history.upsertNew('Claude Code', process.cwd(), 's1');
      history.setConfigValues('Claude Code', 's1', {
        model: 'deepseek/deepseek-v4.1-flash',
        mode: 'plan',
      });

      const restored = load
        ? await manager.loadSession('Claude Code', 's1')
        : await manager.resumeSession('Claude Code', 's1');

      const current = Object.fromEntries((restored.configOptions ?? []).map(option => [
        option.id, (option as { currentValue?: unknown }).currentValue,
      ]));
      assert.deepStrictEqual(current, {
        model: 'deepseek/deepseek-v4.1-flash',
        mode: 'plan',
      }, load ? 'load restores saved config' : 'resume restores saved config');
      assert.ok(calls.some(call => call.method === 'setSessionConfigOption'));
      assert.deepStrictEqual(history.getConfigValues('Claude Code', 's1'), current);
    }
  });
});
