import { terminateTree } from '../utils/ProcessTree';
import { spawn, type ChildProcess, type StdioOptions } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { EventEmitter } from 'node:events';

import type { AgentConfigEntry } from '../config/AgentConfigCore';
import { log, logError } from '../utils/LogCore';
import { LineSplitter } from '../utils/LineSplitter';
import { cmdShimCommandLine, isBatchFile, mergeEnv, resolveWindowsCommand } from '../utils/TerminalCommand';
import { adapterPinForSpec, pinnedInstallSpec } from './AdapterPins';
import {
  entryFromInstall,
  installDirFor,
  npxSpecOf,
  readInstalled,
  readInstalledMarker,
  writeInstalled,
} from './AgentInstall';

const FORCE_KILL_AFTER_MS = 5000;
/** 等首轮连接稳定之后再在后台缓存运行时，别和 npx 冷启动抢 CPU/网络。 */
const INSTALL_DELAY_MS = 15000;
/** Retry delays for a pinned adapter download; after the list ends it keeps the last delay. */
const INSTALL_RETRY_DELAYS_MS = [2000, 5000, 10000, 20000, 30000];
/** One npm install attempt that hangs is killed and retried. */
const INSTALL_TIMEOUT_MS = 5 * 60 * 1000;
/** Give up after a bounded number of automatic retries; the next Connect restarts the loop. */
const MAX_INSTALL_ATTEMPTS = 5;
const INSTALL_TOTAL_BUDGET_MS = 10 * 60 * 1000;

interface InstallResult {
  ok: boolean;
  error?: string;
}

function installFailureReason(stderr: string, fallback: string): string {
  const lines = stderr.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const line = lines.reverse().find(item => !/^(npm (warn|notice)|added \d+|up to date)/i.test(item));
  const text = (line ?? fallback).replace(/^npm (error|ERR!)\s*/i, '');
  return text.length > 160 ? `${text.slice(0, 157)}...` : text;
}

export interface AgentInstance {
  id: string;
  name: string;
  process: ChildProcess;
  config: AgentConfigEntry;
}

function shellQuote(arg: string): string {
  return `'${arg.replace(/'/g, "'\\''")}'`;
}

function isAlive(child: ChildProcess): boolean {
  return child.exitCode === null && child.signalCode === null;
}

/**
 * Login shells source the user's profile so PATH contains nvm/Homebrew; only
 * POSIX-compatible shells accept `-l -c` reliably.
 */
function resolveUnixShell(): { shell: string; login: boolean } {
  const userShell = process.env.SHELL;
  if (userShell) {
    const base = userShell.split('/').pop() || '';
    if (['zsh', 'bash', 'ksh'].includes(base)) { return { shell: userShell, login: true }; }
    if (['fish', 'sh', 'dash'].includes(base)) { return { shell: userShell, login: false }; }
    log(`User shell "${userShell}" is not POSIX-compatible, falling back to bash/sh`);
  }
  for (const candidate of ['/bin/bash', '/usr/bin/bash']) {
    if (existsSync(candidate)) { return { shell: candidate, login: true }; }
  }
  return { shell: '/bin/sh', login: false };
}

function launchCommand(
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  cwd: string | undefined,
  stdio: StdioOptions = ['pipe', 'pipe', 'pipe'],
): ChildProcess {
  if (process.platform === 'win32') {
    // No `shell: true`: cmd expands %VAR% even inside quotes. Executables start directly;
    // .cmd shims (npx & friends) go through cmd with every argument quoted and checked.
    const executable = resolveWindowsCommand(command, cwd, env);
    if (isBatchFile(executable)) {
      const line = cmdShimCommandLine(executable, args);
      return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/v:off', '/c', `"${line}"`], {
        stdio, env, cwd, windowsHide: true, windowsVerbatimArguments: true,
      });
    }
    return spawn(executable, args, { stdio, env, cwd, windowsHide: true });
  }

  const { shell, login } = resolveUnixShell();
  const line = [command, ...args].map(shellQuote).join(' ');
  return spawn(shell, login ? ['-l', '-c', line] : ['-c', line], {
    stdio,
    env,
    cwd,
    // own process group so the whole npx -> node tree can be signalled at once
    detached: true,
  });
}

function launch(config: AgentConfigEntry, cwd: string | undefined): ChildProcess {
  return launchCommand(
    config.command,
    config.args ?? [],
    mergeEnv(process.env, config.env),
    cwd || undefined,
  );
}


/** Spawns and reaps ACP agent child processes. Events: agent-stderr, agent-error, agent-closed. */
export class AgentManager extends EventEmitter {
  private readonly agents = new Map<string, AgentInstance>();
  private readonly installs = new Map<string, ChildProcess>();
  private readonly installJobs = new Map<string, Promise<InstallResult>>();
  private readonly installTimers = new Set<NodeJS.Timeout>();
  private readonly dying = new Set<ChildProcess>();
  private readonly lastStderr = new Map<string, string>();
  private nextId = 1;

  /** `installRoot` 是扩展的 globalStorage：给了它，npx 启动的 agent 会缓存成 node 直启。 */
  constructor(private readonly installRoot?: string) {
    super();
  }

  /**
   * Compare the cached runtime with the adapter pin shipped by this extension.
   * If nothing is cached yet, or the cache is an older build, install the pinned
   * commit before starting (staged + auto-retrying) so an extension update takes
   * effect without any network version lookup. Custom specs the pin does not
   * cover are left alone.
   */
  refreshRuntimeIfStale(
    agentName: string,
    config: AgentConfigEntry,
    signal?: AbortSignal,
  ): void | Promise<void> {
    if (!this.installRoot) { return; }
    const spec = npxSpecOf(config.command, config.args ?? []);
    if (!spec) { return; }
    const pin = adapterPinForSpec(spec.spec);
    if (!pin) { return; }
    const installName = config.installName ?? agentName;
    const target = `github:${pin.repo}#${pin.commit}`;
    if (this.installedReady(installName, target, pin.version)) { return; }
    const previous = readInstalledMarker(installDirFor(this.installRoot, installName));
    return this.ensurePinnedRuntime(agentName, installName, target, pin, previous?.version, signal);
  }

  private installedReady(installName: string, target: string, version: string): boolean {
    if (!this.installRoot) { return false; }
    const cached = readInstalled(installDirFor(this.installRoot, installName), target, Date.now(), { ignoreAge: true });
    return !!cached && cached.version === version;
  }

  private emitProgress(agentName: string, message: string, phase: 'preparing' | 'starting' = 'preparing'): void {
    this.emit('agent-runtime-progress', { agentName, message, phase });
  }

  /**
   * Install/update a pinned adapter until it succeeds, keeping the user informed
   * and retrying transient download failures automatically. Abort (session/agent
   * cancel or extension dispose) stops the loop and the npm child.
   */
  private async ensurePinnedRuntime(
    agentName: string,
    installName: string,
    target: string,
    pin: { version: string; commit: string },
    fromVersion: string | undefined,
    signal?: AbortSignal,
  ): Promise<void> {
    const updating = !!fromVersion;
    const initial = updating
      ? (fromVersion === pin.version
        ? `Refreshing ${agentName} adapter ${pin.version}...`
        : `Updating ${agentName} adapter ${fromVersion} to ${pin.version}...`)
      : `Downloading ${agentName} adapter ${pin.version}...`;
    log(`${initial} (${target})`);
    this.emitProgress(agentName, initial, 'preparing');
    const loopStartedAt = Date.now();
    let attempt = 0;
    let lastError = '';
    while (!signal?.aborted) {
      attempt += 1;
      const attemptLabel = attempt === 1
        ? initial
        : `Downloading ${agentName} adapter ${pin.version}... (attempt ${attempt})`;
      this.emitProgress(agentName, attemptLabel, 'preparing');
      // Re-emit once a second while npm runs so a Connect clicked during prewarm switches
      // the card to the download phase immediately (and keeps the hint fresh).
      const ticker = setInterval(() => {
        if (!signal?.aborted) { this.emitProgress(agentName, attemptLabel, 'preparing'); }
      }, 1000);
      ticker.unref?.();
      let result: InstallResult;
      try {
        result = await this.installOnce(installName, target, { revision: pin.commit }, signal);
      } finally {
        clearInterval(ticker);
      }
      if (signal?.aborted) { return; }
      if (result.ok) {
        const done = updating && fromVersion !== pin.version
          ? `${agentName} adapter updated to ${pin.version}; starting...`
          : `${agentName} adapter ${pin.version} ready; starting...`;
        log(done);
        this.emitProgress(agentName, done, 'starting');
        return;
      }
      lastError = result.error || 'download failed';
      log(`Agent runtime install for "${agentName}" attempt ${attempt} failed: ${lastError}`);
      if (attempt >= MAX_INSTALL_ATTEMPTS || Date.now() - loopStartedAt >= INSTALL_TOTAL_BUDGET_MS) {
        throw new Error(`Could not download ${agentName} adapter ${pin.version}. Click Connect to retry.`);
      }
      const delayMs = INSTALL_RETRY_DELAYS_MS[Math.min(attempt - 1, INSTALL_RETRY_DELAYS_MS.length - 1)];
      const reason = installFailureReason(lastError, 'download failed');
      await this.waitRetry(delayMs, signal, (remainingMs) => {
        const secs = Math.max(1, Math.ceil(remainingMs / 1000));
        this.emitProgress(
          agentName,
          `Download failed (${reason}). Retrying in ${secs}s... (attempt ${attempt + 1})`,
          'preparing',
        );
      });
    }
  }

  private waitRetry(
    delayMs: number,
    signal: AbortSignal | undefined,
    onTick: (remainingMs: number) => void,
  ): Promise<void> {
    return new Promise<void>((resolve) => {
      if (signal?.aborted) { resolve(); return; }
      const end = Date.now() + delayMs;
      let timer: NodeJS.Timeout | undefined;
      const finish = (): void => {
        if (timer) { clearTimeout(timer); timer = undefined; }
        signal?.removeEventListener('abort', onAbort);
        resolve();
      };
      const onAbort = (): void => finish();
      signal?.addEventListener('abort', onAbort, { once: true });
      const tick = (): void => {
        if (signal?.aborted) { finish(); return; }
        const remaining = end - Date.now();
        if (remaining <= 0) { finish(); return; }
        onTick(remaining);
        timer = setTimeout(tick, Math.min(1000, remaining));
        timer.unref?.();
      };
      tick();
    });
  }

  spawnAgent(name: string, config: AgentConfigEntry, cwd?: string): AgentInstance {
    const id = `agent_${this.nextId++}`;
    const args = config.args ?? [];
    const spec = npxSpecOf(config.command, args);
    const pin = spec ? adapterPinForSpec(spec.spec) : undefined;
    const installSpec = spec ? pinnedInstallSpec(spec.spec) : undefined;
    const launchArgs = spec && installSpec && installSpec !== spec.spec
      ? args.map(arg => arg === spec.spec ? installSpec : arg)
      : args;
    const installName = config.installName ?? name;
    const cached = spec && installSpec && this.installRoot
      ? readInstalled(installDirFor(this.installRoot, installName), installSpec, Date.now(), { ignoreAge: !!pin })
      : null;
    const env = mergeEnv(process.env, config.env);
    const child = cached && spec
      // [CUSTOM- 本地缓存命中：直接 `node <entry>`，跳过 `npm exec` 的每次 reify
      // （真机实测 npx 11–17s，直启 ~0.6s）。
      ? launchCommand('node', [cached.entry, ...spec.extraArgs], env, cwd || undefined)
      : launch({ ...config, args: launchArgs }, cwd);
    log(cached
      ? `Spawning agent "${name}" (${id}): node ${cached.entry} (cached runtime${cached.version ? ` v${cached.version}` : ''})`
      : `Spawning agent "${name}" (${id}): ${config.command} ${launchArgs.join(' ')}`);
    const instance: AgentInstance = { id, name, process: child, config };
    this.agents.set(id, instance);

    child.stdin?.on('error', () => { /* agent died; the stream layer reports it */ });
    // Chunk boundaries split lines and UTF-8 characters; the splitter reassembles both.
    const stderrLines = new LineSplitter();
    const emitStderr = (lines: string[]): void => {
      for (const raw of lines) {
        const line = raw.trim();
        if (!line) { continue; }
        const previous = this.lastStderr.get(id) ?? '';
        const combined = previous ? `${previous}\n${line}` : line;
        this.lastStderr.set(id, combined.length > 600 ? combined.slice(-600) : combined);
        log(`[${name} stderr] ${line}`);
        this.emit('agent-stderr', { agentId: id, line });
      }
    };
    child.stderr?.on('data', (data: Buffer) => emitStderr(stderrLines.push(data)));
    child.stderr?.on('end', () => emitStderr(stderrLines.end()));
    child.on('error', err => {
      logError(`Agent "${name}" process error`, err);
      this.emit('agent-error', { agentId: id, name, error: err });
    });
    child.on('close', (code, signal) => {
      log(`Agent "${name}" exited (code=${code}, signal=${signal})`);
      this.agents.delete(id);
      this.emit('agent-closed', { agentId: id, name, code, signal });
    });
    // [CUSTOM- 非固定 spec 的首次启动：等这一轮连接稳定后再把运行时缓存下来。
    if (spec && installSpec && this.installRoot && !cached) {
      this.scheduleInstall(installName, installSpec, pin?.commit);
    }
    return instance;
  }

  /** Cache an npx package in the background so the next start can run it with plain `node`. */
  private scheduleInstall(agentName: string, spec: string, revision?: string): void {
    if (this.installJobs.has(agentName)) { return; }
    const timer = setTimeout(() => {
      this.installTimers.delete(timer);
      void this.installOnce(agentName, spec, revision ? { revision } : {}).then(result => {
        if (!result.ok) { log(`Agent runtime cache for "${agentName}" failed: ${result.error ?? 'unknown error'}`); }
      });
    }, INSTALL_DELAY_MS);
    timer.unref?.();
    this.installTimers.add(timer);
  }

  private installOnce(
    installName: string,
    spec: string,
    opts: { revision?: string },
    signal?: AbortSignal,
  ): Promise<InstallResult> {
    const pending = this.installJobs.get(installName);
    if (pending) { return pending; }
    const job = this.runInstallStaged(installName, spec, opts, signal)
      .catch((e) => {
        const error = (e as Error)?.message ?? String(e);
        log(`Agent runtime install for "${installName}" failed: ${error}`);
        return { ok: false, error };
      })
      .finally(() => {
        if (this.installJobs.get(installName) === job) { this.installJobs.delete(installName); }
      });
    this.installJobs.set(installName, job);
    return job;
  }

  /**
   * Install into a staging directory and swap it into place only after npm and
   * the entry check succeed, so a failed update never destroys the previous
   * cached runtime.
   */
  private runInstallStaged(
    installName: string,
    spec: string,
    opts: { revision?: string },
    signal?: AbortSignal,
  ): Promise<InstallResult> {
    if (!this.installRoot) { return Promise.resolve({ ok: false, error: 'No cache directory configured.' }); }
    const dir = installDirFor(this.installRoot, installName);
    const stage = `${dir}.staging`;
    const backup = `${dir}.old`;
    try {
      // Recover from a crash between moving the old tree aside and moving the new one in.
      if (!existsSync(dir) && existsSync(backup)) { renameSync(backup, dir); }
      rmSync(stage, { recursive: true, force: true });
      mkdirSync(stage, { recursive: true });
    } catch (e) {
      return Promise.resolve({ ok: false, error: `could not prepare the download directory: ${(e as Error)?.message ?? String(e)}` });
    }

    const started = Date.now();
    log(`Installing agent runtime for "${installName}" (${spec}) in ${dir}`);
    let child: ChildProcess;
    try {
      child = launchCommand(
        'npm',
        ['install', '--prefix', stage, '--no-audit', '--no-fund', '--loglevel=error', spec],
        mergeEnv(process.env, { GIT_TERMINAL_PROMPT: '0' }),
        stage,
        ['ignore', 'ignore', 'pipe'],
      );
    } catch (e) {
      rmSync(stage, { recursive: true, force: true });
      return Promise.resolve({ ok: false, error: `could not start npm: ${(e as Error)?.message ?? String(e)}` });
    }
    this.installs.set(installName, child);
    return new Promise<InstallResult>((resolve) => {
      let stderr = '';
      let settled = false;
      const onAbort = (): void => {
        terminateTree(child, 'SIGTERM');
        this.trackDying(child);
      };
      const finish = (result: InstallResult): void => {
        if (settled) { return; }
        settled = true;
        clearTimeout(timeout);
        this.installs.delete(installName);
        signal?.removeEventListener('abort', onAbort);
        if (!result.ok) { try { rmSync(stage, { recursive: true, force: true }); } catch { /* best effort */ } }
        resolve(result);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      if (signal?.aborted) { onAbort(); }
      const timeout = setTimeout(() => {
        onAbort();
        finish({ ok: false, error: 'download timed out' });
      }, INSTALL_TIMEOUT_MS);
      timeout.unref?.();
      child.stderr?.on('data', (data: Buffer) => { stderr = (stderr + data.toString()).slice(-4000); });
      child.on('error', err => finish({ ok: false, error: err.message }));
      child.on('close', code => {
        if (signal?.aborted) { finish({ ok: false, error: 'download cancelled' }); return; }
        if (code !== 0) {
          finish({ ok: false, error: installFailureReason(stderr, `npm exited with code ${code}`) });
          return;
        }
        const staged = entryFromInstall(stage, spec);
        if (!staged) { finish({ ok: false, error: 'the package has no runnable entry' }); return; }
        let movedOld = false;
        let placedNew = false;
        try {
          rmSync(backup, { recursive: true, force: true });
          if (existsSync(dir)) { renameSync(dir, backup); movedOld = true; }
          try {
            renameSync(stage, dir);
            placedNew = true;
          } catch (e) {
            if (movedOld && existsSync(backup) && !existsSync(dir)) { renameSync(backup, dir); }
            throw e;
          }
          const found = entryFromInstall(dir, spec) ?? {
            entry: staged.entry.replace(stage, dir),
            ...(staged.version ? { version: staged.version } : {}),
          };
          writeInstalled(dir, {
            spec, entry: found.entry, ...(found.version ? { version: found.version } : {}),
            installedAt: Date.now(), ...(opts.revision ? { revision: opts.revision } : {}),
          });
          if (movedOld) { rmSync(backup, { recursive: true, force: true }); }
          log(`Agent runtime installed for "${installName}" in ${Date.now() - started}ms`
            + `${found.version ? ` (v${found.version})` : ''}`);
          finish({ ok: true });
        } catch (e) {
          try {
            if (placedNew && existsSync(dir)) { rmSync(dir, { recursive: true, force: true }); }
            if (movedOld && existsSync(backup) && !existsSync(dir)) { renameSync(backup, dir); }
          } catch { /* leave the previous cache as-is if the swap failed */ }
          finish({ ok: false, error: `could not replace the cached runtime: ${(e as Error)?.message ?? String(e)}` });
        }
      });
    });
  }

  killAgent(agentId: string): boolean {
    const instance = this.agents.get(agentId);
    if (!instance) { return false; }
    log(`Killing agent "${instance.name}" (${agentId})`);

    const { process: child } = instance;
    this.agents.delete(agentId);
    try {
      terminateTree(child, 'SIGTERM');
      this.trackDying(child);
      const timer = setTimeout(() => {
        if (isAlive(child)) { terminateTree(child, 'SIGKILL'); }
      }, FORCE_KILL_AFTER_MS);
      timer.unref?.();
      child.once('close', () => clearTimeout(timer));
    } catch (e) {
      logError(`Failed to kill agent ${agentId}`, e);
    }
    return true;
  }

  /**
   * The SIGKILL fallback timer is unref'd, so an extension host exiting within
   * FORCE_KILL_AFTER_MS would leave a detached agent that ignores SIGTERM running.
   * `process.on('exit')` only allows synchronous work: `process.kill` of the group is.
   */
  private trackDying(child: ChildProcess): void {
    if (process.platform === 'win32' || !isAlive(child)) { return; } // taskkill /T /F is already forceful
    this.dying.add(child);
    if (this.dying.size === 1) { process.on('exit', this.killSurvivors); }
    child.once('close', () => {
      this.dying.delete(child);
      if (this.dying.size === 0) { process.removeListener('exit', this.killSurvivors); }
    });
  }

  private readonly killSurvivors = (): void => {
    for (const child of this.dying) {
      if (!isAlive(child) || child.pid === undefined) { continue; }
      try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* already gone */ } }
    }
    this.dying.clear();
  };

  getAgent(agentId: string): AgentInstance | undefined {
    return this.agents.get(agentId);
  }

  /** Last stderr output of a spawn attempt, to explain a connection that closed during initialize. */
  lastStderrOf(agentId: string): string | undefined {
    return this.lastStderr.get(agentId);
  }

  getRunningAgents(): AgentInstance[] {
    return Array.from(this.agents.values());
  }

  killAll(): void {
    for (const id of Array.from(this.agents.keys())) { this.killAgent(id); }
  }

  dispose(): void {
    for (const timer of this.installTimers) { clearTimeout(timer); }
    this.installTimers.clear();
    for (const child of this.installs.values()) { terminateTree(child, 'SIGTERM'); this.trackDying(child); }
    this.installs.clear();
    this.installJobs.clear();
    this.killAll();
    this.removeAllListeners();
  }
}
