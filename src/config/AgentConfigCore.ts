import { migrateAgents } from '../agents/AgentMigration';
import { inferAgentKind, resolveDefaultAgent, type AgentKind } from '../agents/AgentProfile';
import { codexExtraModelsEnv, providerApplies, providerLaunchEnv } from '../agents/ProviderRouting';
import type { CustomModel } from './CustomModelList';
import { providerAgentName, resolveApiKey, splitProviderAgent, type ModelProvider } from './ModelProviders';

export interface AgentConfigEntry {
  kind?: AgentKind;
  command: string;
  args?: string[];
  env?: Record<string, string>;
  displayName?: string;
  /** Set on derived provider connections: they share the configured agent's runtime cache. */
  installName?: string;
}

export interface AgentConfigSnapshot {
  agents: Record<string, AgentConfigEntry>;
  customModels: CustomModel[];
  modelProviders: ModelProvider[];
  defaultAgent?: string;
}

export function normalizeAgentConfigs(
  configured: Record<string, AgentConfigEntry>,
): Record<string, AgentConfigEntry> {
  const { agents, changed } = migrateAgents(configured);
  return changed.length > 0 ? agents : configured;
}

function providerRoute(
  name: string,
  configs: Record<string, AgentConfigEntry>,
  providers: ModelProvider[],
  env: NodeJS.ProcessEnv,
): { provider: ModelProvider; config: AgentConfigEntry } | undefined {
  const { base, providerId } = splitProviderAgent(name, candidate => !!configs[candidate]);
  const baseConfig = configs[base];
  if (!providerId || !baseConfig) { return undefined; }
  const kind = inferAgentKind(base, baseConfig);
  const provider = providers.find(p => p.id === providerId && providerApplies(p, kind));
  if (!provider) { return undefined; }
  const baseEnv = { ...env, ...(baseConfig.env ?? {}) };
  const routing = providerLaunchEnv(kind, provider, resolveApiKey(provider, env), baseEnv);
  if (!routing) { return undefined; }
  return {
    provider,
    config: {
      ...baseConfig,
      kind,
      env: { ...(baseConfig.env ?? {}), ...routing },
      displayName: `${baseConfig.displayName || base} · ${provider.name}`,
      installName: base,
    },
  };
}

export function resolveAgentCustomModels(
  name: string,
  snapshot: AgentConfigSnapshot,
  env: NodeJS.ProcessEnv = process.env,
): CustomModel[] {
  const configs = normalizeAgentConfigs(snapshot.agents);
  if (configs[name]) { return snapshot.customModels; }
  return providerRoute(name, configs, snapshot.modelProviders, env)?.provider.models ?? [];
}

export function resolveAgentConfig(
  name: string,
  snapshot: AgentConfigSnapshot,
  env: NodeJS.ProcessEnv = process.env,
): AgentConfigEntry | undefined {
  const configs = normalizeAgentConfigs(snapshot.agents);
  const config = configs[name] ?? providerRoute(name, configs, snapshot.modelProviders, env)?.config;
  if (!config) { return undefined; }
  const { base } = splitProviderAgent(name, candidate => !!configs[candidate]);
  if (inferAgentKind(base, configs[base]) !== 'codex') { return config; }
  const extra = codexExtraModelsEnv(resolveAgentCustomModels(name, snapshot, env).map(model => model.modelId));
  if (Object.keys(extra).length === 0) { return config; }
  return { ...config, env: { ...(config.env ?? {}), ...extra } };
}

export function resolveAgentKind(name: string, snapshot: AgentConfigSnapshot): AgentKind {
  const configs = normalizeAgentConfigs(snapshot.agents);
  const { base } = splitProviderAgent(name, candidate => !!configs[candidate]);
  return inferAgentKind(base, configs[base]);
}

export function resolveBaseAgentName(name: string, snapshot: AgentConfigSnapshot): string {
  const configs = normalizeAgentConfigs(snapshot.agents);
  return splitProviderAgent(name, candidate => !!configs[candidate]).base;
}

export function resolveProviderOfAgent(
  name: string,
  snapshot: AgentConfigSnapshot,
  env: NodeJS.ProcessEnv = process.env,
): ModelProvider | undefined {
  const configs = normalizeAgentConfigs(snapshot.agents);
  return providerRoute(name, configs, snapshot.modelProviders, env)?.provider;
}

export function resolveProvidersForAgent(
  agentName: string,
  snapshot: AgentConfigSnapshot,
): ModelProvider[] {
  const kind = resolveAgentKind(agentName, snapshot);
  return snapshot.modelProviders.filter(provider => providerApplies(provider, kind));
}

export function resolveAgentForProvider(
  baseAgent: string,
  providerId: string,
  snapshot: AgentConfigSnapshot,
): string {
  return providerAgentName(resolveBaseAgentName(baseAgent, snapshot), providerId);
}

export function resolveAgentNames(snapshot: AgentConfigSnapshot): string[] {
  return Object.keys(normalizeAgentConfigs(snapshot.agents));
}

export function resolvePrimaryAgentName(snapshot: AgentConfigSnapshot): string | undefined {
  return resolveDefaultAgent(resolveAgentNames(snapshot), snapshot.defaultAgent);
}
