import type { ChildProcess } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute } from 'node:path';
import type {
  CreateElicitationRequest,
  CreateElicitationResponse,
  CreateTerminalRequest,
  CreateTerminalResponse,
  KillTerminalRequest,
  KillTerminalResponse,
  ReadTextFileRequest,
  ReadTextFileResponse,
  ReleaseTerminalRequest,
  ReleaseTerminalResponse,
  RequestPermissionRequest,
  RequestPermissionResponse,
  TerminalOutputRequest,
  TerminalOutputResponse,
  WaitForTerminalExitRequest,
  WaitForTerminalExitResponse,
  WriteTextFileRequest,
  WriteTextFileResponse,
} from '@agentclientprotocol/sdk/unstable';

import type {
  AcpElicitationHandler,
  AcpFsHandler,
  AcpPermissionHandler,
  AcpTerminalHandler,
} from '../core/AcpClientImpl';
import type { TerminalLifecycle } from '../core/ConnectionCore';
import type { ElicitationBridge } from '../handlers/ElicitationBridge';
import { sliceLines } from '../handlers/FileSlice';
import type { PermissionBridge } from '../handlers/PermissionBridge';
import { log, logError } from '../utils/LogCore';
import { terminateTree } from '../utils/ProcessTree';
import { TailBuffer } from '../utils/TailBuffer';
import { mergeEnv, spawnTerminalCommand } from '../utils/TerminalCommand';

const DEFAULT_OUTPUT_BYTE_LIMIT = 1_048_576;

/** Pure-Node ACP file system handler (no VS Code workspace dependency). */
export class NodeFileSystemHandler implements AcpFsHandler {
  async readTextFile(params: ReadTextFileRequest): Promise<ReadTextFileResponse> {
    if (!params.path || !isAbsolute(params.path)) {
      throw new Error(`readTextFile requires an absolute path: ${params.path}`);
    }
    const raw = await readFile(params.path, 'utf8');
    const content = sliceLines(raw, params.line ?? undefined, params.limit ?? undefined);
    return { content };
  }

  async writeTextFile(params: WriteTextFileRequest): Promise<WriteTextFileResponse> {
    if (!params.path || !isAbsolute(params.path)) {
      throw new Error(`writeTextFile requires an absolute path: ${params.path}`);
    }
    await mkdir(dirname(params.path), { recursive: true });
    await writeFile(params.path, params.content, 'utf8');
    return {};
  }
}

interface ManagedTerminal {
  id: string;
  child: ChildProcess;
  output: TailBuffer;
  exitStatus: { exitCode?: number | null; signal?: string | null } | null;
  exitPromise: Promise<{ exitCode?: number | null; signal?: string | null }>;
  resolveExit: (status: { exitCode?: number | null; signal?: string | null }) => void;
  released: boolean;
}

/** Pure-Node ACP terminal handler using shell-free spawning + TailBuffer + process-tree termination. */
export class NodeTerminalHandler implements AcpTerminalHandler, TerminalLifecycle {
  private readonly terminals = new Map<string, ManagedTerminal>();
  private nextId = 0;
  private retired = false;

  async createTerminal(params: CreateTerminalRequest): Promise<CreateTerminalResponse> {
    if (this.retired) {
      throw new Error('Terminal handler has been retired.');
    }
    const id = `web-term-${++this.nextId}`;
    const envPairs: Record<string, string> = {};
    for (const item of params.env ?? []) {
      envPairs[item.name] = item.value;
    }
    const mergedEnv = mergeEnv(process.env, envPairs);
    const cwd = params.cwd || process.cwd();
    const args = params.args ?? [];
    const output = new TailBuffer(params.outputByteLimit ?? DEFAULT_OUTPUT_BYTE_LIMIT);
    const child = spawnTerminalCommand(params.command, args, cwd, mergedEnv);

    let resolveExit!: (status: { exitCode?: number | null; signal?: string | null }) => void;
    const exitPromise = new Promise<{ exitCode?: number | null; signal?: string | null }>(resolve => {
      resolveExit = resolve;
    });

    const entry: ManagedTerminal = {
      id,
      child,
      output,
      exitStatus: null,
      exitPromise,
      resolveExit,
      released: false,
    };

    const settle = (status: { exitCode?: number | null; signal?: string | null }) => {
      if (entry.exitStatus) { return; }
      entry.exitStatus = status;
      entry.resolveExit(status);
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      entry.output.append(chunk);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      entry.output.append(chunk);
    });
    child.on('error', err => {
      logError(`NodeTerminalHandler(${id}) spawn error`, err);
      entry.output.append(Buffer.from(`${err.message}\n`, 'utf8'));
      settle({ exitCode: 127, signal: null });
    });
    child.on('exit', (code, signal) => {
      settle({ exitCode: code, signal });
    });

    this.terminals.set(id, entry);
    log(`NodeTerminalHandler: created ${id} (${params.command})`);
    return { terminalId: id };
  }

  async terminalOutput(params: TerminalOutputRequest): Promise<TerminalOutputResponse> {
    const entry = this.terminals.get(params.terminalId);
    if (!entry) {
      throw new Error(`Unknown terminal: ${params.terminalId}`);
    }
    return {
      output: entry.output.text(),
      truncated: entry.output.truncated,
      exitStatus: entry.exitStatus ?? undefined,
    };
  }

  async waitForTerminalExit(params: WaitForTerminalExitRequest): Promise<WaitForTerminalExitResponse> {
    const entry = this.terminals.get(params.terminalId);
    if (!entry) {
      throw new Error(`Unknown terminal: ${params.terminalId}`);
    }
    const status = await entry.exitPromise;
    return { exitCode: status.exitCode ?? undefined, signal: status.signal ?? undefined };
  }

  async killTerminal(params: KillTerminalRequest): Promise<KillTerminalResponse> {
    const entry = this.terminals.get(params.terminalId);
    if (!entry) { return {}; }
    this.killEntry(entry);
    return {};
  }

  async releaseTerminal(params: ReleaseTerminalRequest): Promise<ReleaseTerminalResponse> {
    const entry = this.terminals.get(params.terminalId);
    if (!entry) { return {}; }
    entry.released = true;
    this.killEntry(entry);
    this.terminals.delete(params.terminalId);
    return {};
  }

  retire(): void {
    this.dispose();
  }

  dispose(): void {
    this.retired = true;
    for (const entry of this.terminals.values()) {
      this.killEntry(entry);
    }
    this.terminals.clear();
  }

  private killEntry(entry: ManagedTerminal): void {
    const { child } = entry;
    if (child.exitCode === null && child.signalCode === null && child.pid) {
      terminateTree(child, 'SIGTERM');
    }
  }
}

/** Pure-Node permission handler: auto-approves when configured, else delegates to PermissionBridge. */
export class NodePermissionHandler implements AcpPermissionHandler {
  constructor(
    private readonly bridge: PermissionBridge,
    private readonly getAutoApprove: () => 'ask' | 'allowAll',
  ) {}

  async requestPermission(params: RequestPermissionRequest): Promise<RequestPermissionResponse> {
    if (this.getAutoApprove() === 'allowAll') {
      const preferred = params.options.find(o => o.kind === 'allow_always' || o.kind === 'allow_once') ?? params.options[0];
      if (preferred) {
        return { outcome: { outcome: 'selected', optionId: preferred.optionId } };
      }
    }
    return this.bridge.request(params, async () => ({ outcome: { outcome: 'cancelled' } }));
  }
}

/** Pure-Node elicitation handler: delegates to ElicitationBridge; cancels if no presenter can own it. */
export class NodeElicitationHandler implements AcpElicitationHandler {
  constructor(private readonly bridge: ElicitationBridge) {}

  create(params: CreateElicitationRequest): Promise<CreateElicitationResponse> {
    return this.bridge.request(params, async () => ({ action: 'cancel' }));
  }
}
