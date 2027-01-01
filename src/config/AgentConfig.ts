import * as vscode from 'vscode';

import { migrateAgents } from '../agents/AgentMigration';
import type { AgentKind } from '../agents/AgentProfile';
import { log } from '../utils/Logger';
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
  type AgentConfigEntry,
  type AgentConfigSnapshot,
} from './AgentConfigCore';
import { readCustomModels, readModelProviders, type CustomModel } from './CustomModels';
import type { ModelProvider } from './ModelProviders';

export type { AgentConfigEntry };

function currentSnapshot(): AgentConfigSnapshot {
  const cfg = vscode.workspace.getConfiguration('vac');
  return {
    agents: cfg.get<Record<string, AgentConfigEntry>>('agents', {}),
    customModels: readCustomModels(),
    modelProviders: readModelProviders(),
    defaultAgent: cfg.get<string>('defaultAgent'),
  };
}

export function getAgentConfigs(): Record<string, AgentConfigEntry> {
  const configured = vscode.workspace.getConfiguration('vac').get<Record<string, AgentConfigEntry>>('agents', {});
  return normalizeAgentConfigs(configured);
}

/**
 * The launch config of an agent name. A derived connection name (`<agent>@<providerId>`, see
 * `ModelProviders.ts`) resolves to the configured agent plus the provider's routing env; it is
 * undefined once the provider is gone or no longer fits the agent.
 */
export function getAgentConfig(name: string): AgentConfigEntry | undefined {
  return resolveAgentConfig(name, currentSnapshot());
}

export function getAgentKind(name: string): AgentKind {
  return resolveAgentKind(name, currentSnapshot());
}

/** The configured agent a (possibly derived) connection name belongs to. */
export function baseAgentName(name: string): string {
  return resolveBaseAgentName(name, currentSnapshot());
}

/**
 * The provider a derived connection name routes through. The id is matched **together with the
 * agent's protocol**, so a gateway configured once for Anthropic and once for OpenAI (same id)
 * resolves to the right entry. Undefined for a configured agent.
 */
export function providerOfAgent(name: string): ModelProvider | undefined {
  return resolveProviderOfAgent(name, currentSnapshot());
}

/** Providers whose protocol the agent speaks (`anthropic` → Claude, `openai` → Codex). */
export function providersForAgent(agentName: string): ModelProvider[] {
  return resolveProvidersForAgent(agentName, currentSnapshot());
}

export function agentForProvider(baseAgent: string, providerId: string): string {
  return resolveAgentForProvider(baseAgent, providerId, currentSnapshot());
}

/** The custom models a connection injects: its provider's, or the "Agent default" group. */
export function agentCustomModels(name: string): CustomModel[] {
  return resolveAgentCustomModels(name, currentSnapshot());
}

/** Configured agent names in the order the user wrote them (`vac.agents` object order). */
export function getAgentNames(): string[] {
  return resolveAgentNames(currentSnapshot());
}

/** The agent a sessionless panel connects to: `vac.defaultAgent`, else the first configured. */
export function primaryAgentName(): string | undefined {
  return resolvePrimaryAgentName(currentSnapshot());
}

/**
 * Silently swaps deprecated adapter packages in the user's own `vac.agents`
 * (the shipped default is already current). Each configured scope is rewritten in place;
 * runtime reads also normalize the same way, so adoption never waits on this write.
 */
export async function migrateAgentSettings(): Promise<void> {
  const scopes: Array<{
    target: vscode.ConfigurationTarget;
    uri?: vscode.Uri;
    value: Record<string, AgentConfigEntry> | undefined;
  }> = [];
  const config = vscode.workspace.getConfiguration('vac');
  const inspected = config.inspect<Record<string, AgentConfigEntry>>('agents');
  if (inspected) {
    scopes.push({ target: vscode.ConfigurationTarget.Global, value: inspected.globalValue });
    scopes.push({ target: vscode.ConfigurationTarget.Workspace, value: inspected.workspaceValue });
  }
  for (const folder of vscode.workspace.workspaceFolders ?? []) {
    const folderConfig = vscode.workspace.getConfiguration('vac', folder.uri);
    const folderValue = folderConfig.inspect<Record<string, AgentConfigEntry>>('agents')?.workspaceFolderValue;
    scopes.push({ target: vscode.ConfigurationTarget.WorkspaceFolder, uri: folder.uri, value: folderValue });
  }
  const pending = scopes
    .map(scope => ({ ...scope, result: scope.value ? migrateAgents(scope.value) : null }))
    .filter(item => item.result && item.result.changed.length > 0);
  if (pending.length === 0) { return; }

  const names = Array.from(new Set(pending.flatMap(item => item.result!.changed))).join(', ');
  for (const { target, uri, result } of pending) {
    const targetConfig = uri ? vscode.workspace.getConfiguration('vac', uri) : config;
    await targetConfig.update('agents', result!.agents, target);
  }
  log(`Agent config migrated: ${names}`);
}
