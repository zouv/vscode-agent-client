import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { AvailableCommand, SessionConfigOption } from '@agentclientprotocol/sdk/unstable';

import {
  normalizeAgentConfigs,
  type AgentConfigEntry,
  type AgentConfigSnapshot,
} from '../config/AgentConfigCore';
import { normalizeCustomModels, type CustomModel } from '../config/CustomModelList';
import { globalSettingsPath, parseGlobalSettings, vacHome } from '../config/GlobalSettings';
import { normalizeModelProviders, type ModelProvider } from '../config/ModelProviders';

export const DEFAULT_WEB_AGENTS: Record<string, AgentConfigEntry> = {
  'Claude Code': {
    kind: 'claude',
    command: 'npx',
    args: ['-y', 'github:zouv/claude-agent-acp#main'],
    env: {},
  },
  'Codex CLI': {
    kind: 'codex',
    command: 'npx',
    args: ['-y', 'github:zouv/codex-acp#main'],
    env: {},
  },
};

export interface WebVacSettings {
  agents: Record<string, AgentConfigEntry>;
  defaultAgent: string;
  autoApprovePermissions: 'ask' | 'allowAll';
  sessionTitleModel: string;
  sessionTitleSourceMaxChars: number;
  defaultWorkingDirectory: string;
  customModels: CustomModel[];
  modelProviders: ModelProvider[];
}

export interface WebDraftSnapshotEntry {
  configOptions: SessionConfigOption[];
  availableCommands: AvailableCommand[];
}

export interface WebStateShape {
  version: 1;
  favoriteDirs: string[];
  recentDirs: string[];
  sessionConfigValues: Record<string, Record<string, string | boolean>>;
  sessionAgents: Record<string, string>;
  draftOptions: Record<string, WebDraftSnapshotEntry>;
}

const MAX_RECENT_DIRS = 20;
const MAX_SESSION_STATE = 200;

function defaultState(): WebStateShape {
  return {
    version: 1,
    favoriteDirs: [],
    recentDirs: [],
    sessionConfigValues: {},
    sessionAgents: {},
    draftOptions: {},
  };
}

function atomicWriteJson(filePath: string, data: unknown, mode?: number): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const temp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`, mode ? { encoding: 'utf8', mode } : 'utf8');
  renameSync(temp, filePath);
}

function normalizeAgentsRecord(raw: unknown): Record<string, AgentConfigEntry> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return normalizeAgentConfigs({ ...DEFAULT_WEB_AGENTS });
  }
  const entries: Record<string, AgentConfigEntry> = {};
  for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!name.trim() || !value || typeof value !== 'object' || Array.isArray(value)) { continue; }
    const obj = value as Record<string, unknown>;
    if (typeof obj.command !== 'string' || !obj.command.trim()) { continue; }
    const entry: AgentConfigEntry = {
      command: obj.command.trim(),
      args: Array.isArray(obj.args) ? obj.args.filter((a): a is string => typeof a === 'string') : [],
      env: obj.env && typeof obj.env === 'object' && !Array.isArray(obj.env)
        ? Object.fromEntries(Object.entries(obj.env as Record<string, unknown>).filter(([, v]) => typeof v === 'string') as Array<[string, string]>)
        : {},
    };
    if (obj.kind === 'claude' || obj.kind === 'codex' || obj.kind === 'generic') {
      entry.kind = obj.kind;
    }
    if (typeof obj.displayName === 'string' && obj.displayName.trim()) {
      entry.displayName = obj.displayName.trim();
    }
    entries[name] = entry;
  }
  if (Object.keys(entries).length === 0) {
    return normalizeAgentConfigs({ ...DEFAULT_WEB_AGENTS });
  }
  return normalizeAgentConfigs(entries);
}

/**
 * Shared VAC config + Web runtime state store.
 * Reads/writes `~/.vac/config.json` (same `vac.*` schema used by the VS Code extension)
 * and persists Web-specific state (directory favorites, recent dirs, per-session configValues)
 * in `~/.vac/web-state.json`.
 */
export class WebConfigStore {
  private readonly env: NodeJS.ProcessEnv;
  private state: WebStateShape;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    this.env = env;
    this.state = this.loadState();
  }

  get homeDir(): string {
    return vacHome(this.env);
  }

  get configPath(): string {
    return globalSettingsPath(this.env);
  }

  get statePath(): string {
    return join(this.homeDir, 'web-state.json');
  }

  get agentsCacheDir(): string {
    return join(this.homeDir, 'agents');
  }

  readRawConfigValues(): Record<string, unknown> {
    try {
      if (!existsSync(this.configPath)) { return {}; }
      return parseGlobalSettings(readFileSync(this.configPath, 'utf8'));
    } catch {
      return {};
    }
  }

  readSettings(): WebVacSettings {
    const values = this.readRawConfigValues();
    const agents = normalizeAgentsRecord(values['vac.agents']);
    const defaultAgent = typeof values['vac.defaultAgent'] === 'string' ? values['vac.defaultAgent'] : '';
    const autoApprovePermissions = values['vac.autoApprovePermissions'] === 'allowAll' ? 'allowAll' : 'ask';
    const sessionTitleModel = typeof values['vac.sessionTitleModel'] === 'string' ? values['vac.sessionTitleModel'] : '';
    const rawMaxChars = typeof values['vac.sessionTitleSourceMaxChars'] === 'number'
      ? values['vac.sessionTitleSourceMaxChars']
      : 4000;
    const sessionTitleSourceMaxChars = Number.isFinite(rawMaxChars)
      ? Math.max(100, Math.min(20_000, Math.round(rawMaxChars)))
      : 4000;
    const defaultWorkingDirectory = typeof values['vac.defaultWorkingDirectory'] === 'string'
      ? values['vac.defaultWorkingDirectory'].trim()
      : '';
    const customModels = normalizeCustomModels(values['vac.customModels']);
    const modelProviders = normalizeModelProviders(values['vac.modelProviders']);
    return {
      agents,
      defaultAgent,
      autoApprovePermissions,
      sessionTitleModel,
      sessionTitleSourceMaxChars,
      defaultWorkingDirectory,
      customModels,
      modelProviders,
    };
  }

  agentSnapshot(): AgentConfigSnapshot {
    const settings = this.readSettings();
    return {
      agents: settings.agents,
      customModels: settings.customModels,
      modelProviders: settings.modelProviders,
      defaultAgent: settings.defaultAgent || undefined,
    };
  }

  updateSettings(patch: Partial<WebVacSettings>): WebVacSettings {
    const values = this.readRawConfigValues();
    if (patch.agents !== undefined) {
      values['vac.agents'] = normalizeAgentsRecord(patch.agents);
    }
    if (patch.defaultAgent !== undefined) {
      values['vac.defaultAgent'] = String(patch.defaultAgent);
    }
    if (patch.autoApprovePermissions !== undefined) {
      values['vac.autoApprovePermissions'] = patch.autoApprovePermissions === 'allowAll' ? 'allowAll' : 'ask';
    }
    if (patch.sessionTitleModel !== undefined) {
      values['vac.sessionTitleModel'] = String(patch.sessionTitleModel);
    }
    if (patch.sessionTitleSourceMaxChars !== undefined) {
      const n = Number(patch.sessionTitleSourceMaxChars);
      values['vac.sessionTitleSourceMaxChars'] = Number.isFinite(n)
        ? Math.max(100, Math.min(20_000, Math.round(n)))
        : 4000;
    }
    if (patch.defaultWorkingDirectory !== undefined) {
      values['vac.defaultWorkingDirectory'] = String(patch.defaultWorkingDirectory).trim();
    }
    if (patch.customModels !== undefined) {
      values['vac.customModels'] = normalizeCustomModels(patch.customModels);
    }
    if (patch.modelProviders !== undefined) {
      values['vac.modelProviders'] = normalizeModelProviders(patch.modelProviders);
    }
    atomicWriteJson(this.configPath, { version: 1, values }, 0o600);
    return this.readSettings();
  }

  getFavoriteDirs(): string[] {
    return [...this.state.favoriteDirs];
  }

  setFavoriteDir(dir: string, favorite: boolean): void {
    const trimmed = dir.trim();
    if (!trimmed) { return; }
    const exists = this.state.favoriteDirs.includes(trimmed);
    if (favorite && !exists) {
      this.state.favoriteDirs.push(trimmed);
      this.saveState();
    } else if (!favorite && exists) {
      this.state.favoriteDirs = this.state.favoriteDirs.filter(d => d !== trimmed);
      this.saveState();
    }
  }

  getRecentDirs(): string[] {
    return [...this.state.recentDirs];
  }

  recordRecentDir(dir: string): void {
    const trimmed = dir.trim();
    if (!trimmed) { return; }
    const next = [trimmed, ...this.state.recentDirs.filter(d => d !== trimmed)].slice(0, MAX_RECENT_DIRS);
    this.state.recentDirs = next;
    this.saveState();
  }

  getSessionConfigValues(sessionId: string): Record<string, string | boolean> | undefined {
    const entry = this.state.sessionConfigValues[sessionId];
    return entry ? { ...entry } : undefined;
  }

  setSessionConfigValue(sessionId: string, configId: string, value: string | boolean): void {
    const current = this.state.sessionConfigValues[sessionId] ?? {};
    current[configId] = value;
    this.state.sessionConfigValues[sessionId] = current;
    this.trimSessionMap(this.state.sessionConfigValues);
    this.saveState();
  }

  setSessionConfigValues(sessionId: string, values: Record<string, string | boolean>): void {
    this.state.sessionConfigValues[sessionId] = { ...values };
    this.trimSessionMap(this.state.sessionConfigValues);
    this.saveState();
  }

  getSessionAgent(sessionId: string): string | undefined {
    return this.state.sessionAgents[sessionId];
  }

  setSessionAgent(sessionId: string, agentName: string): void {
    this.state.sessionAgents[sessionId] = agentName;
    this.trimSessionMap(this.state.sessionAgents);
    this.saveState();
  }

  getDraftSnapshot(agentName: string): WebDraftSnapshotEntry | undefined {
    return this.state.draftOptions[agentName];
  }

  saveDraftSnapshot(agentName: string, entry: WebDraftSnapshotEntry): void {
    this.state.draftOptions[agentName] = entry;
    this.saveState();
  }

  private trimSessionMap<T>(map: Record<string, T>): void {
    const keys = Object.keys(map);
    if (keys.length <= MAX_SESSION_STATE) { return; }
    for (const oldKey of keys.slice(0, keys.length - MAX_SESSION_STATE)) {
      delete map[oldKey];
    }
  }

  private loadState(): WebStateShape {
    try {
      if (!existsSync(this.statePath)) { return defaultState(); }
      const raw = JSON.parse(readFileSync(this.statePath, 'utf8')) as Partial<WebStateShape>;
      return {
        version: 1,
        favoriteDirs: Array.isArray(raw.favoriteDirs) ? raw.favoriteDirs.filter((d): d is string => typeof d === 'string') : [],
        recentDirs: Array.isArray(raw.recentDirs) ? raw.recentDirs.filter((d): d is string => typeof d === 'string') : [],
        sessionConfigValues: raw.sessionConfigValues && typeof raw.sessionConfigValues === 'object' ? raw.sessionConfigValues : {},
        sessionAgents: raw.sessionAgents && typeof raw.sessionAgents === 'object' ? raw.sessionAgents : {},
        draftOptions: raw.draftOptions && typeof raw.draftOptions === 'object' ? raw.draftOptions : {},
      };
    } catch {
      return defaultState();
    }
  }

  private saveState(): void {
    try {
      atomicWriteJson(this.statePath, this.state, 0o600);
    } catch { /* best effort */ }
  }
}
