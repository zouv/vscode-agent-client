export type AgentKind = 'claude' | 'codex' | 'generic';

export interface CustomModel {
  modelId: string;
  name?: string;
  description?: string;
}

export interface ModelProvider {
  id: string;
  name: string;
  apiType: 'anthropic' | 'openai';
  baseUrl: string;
  apiKey?: string;
  apiKeyEnv?: string;
  models: CustomModel[];
}

export interface ModelProviderChoice {
  id: string;
  name: string;
  apiType: 'anthropic' | 'openai';
  models: CustomModel[];
  compatible: boolean;
}

export interface SelectOptionItem {
  value: string;
  name: string;
  description?: string | null;
}

export interface SelectOptionGroup {
  group: string;
  name: string;
  options: SelectOptionItem[];
}

export type SessionConfigOption =
  | {
      id: string;
      name: string;
      description?: string | null;
      category?: string | null;
      type: 'select';
      currentValue: string;
      options: Array<SelectOptionItem | SelectOptionGroup>;
    }
  | {
      id: string;
      name: string;
      description?: string | null;
      category?: string | null;
      type: 'boolean';
      currentValue: boolean;
    };

export interface AvailableCommand {
  name: string;
  description?: string;
  input?: { hint?: string } | null;
}

export interface WebAgentChoice {
  name: string;
  label: string;
  kind: AgentKind;
  connected: boolean;
  liveProviderSwitch: boolean;
  customModelsSupported: boolean;
  subagentModelsSupported: boolean;
  messageFork: boolean;
}

export interface WebSessionItem {
  sessionId: string;
  agentName: string;
  baseAgentName: string;
  agentKind: AgentKind;
  cwd: string;
  title: string;
  updatedAt: string;
  source: 'live' | 'disk' | 'agent';
  running: boolean;
  pcActive?: boolean;
  providerId?: string;
  providerName?: string;
}

export interface ContextUsageView {
  used: number;
  size: number;
  costAmount?: number;
  costCurrency?: string;
}

export interface WebSessionMeta {
  sessionId: string;
  agentName: string;
  baseAgentName: string;
  agentKind: AgentKind;
  cwd: string;
  title: string;
  running: boolean;
  connected: boolean;
  providerId?: string;
  providerName?: string;
  configOptions: SessionConfigOption[];
  availableCommands: AvailableCommand[];
  customModels: CustomModel[];
  customModelsSupported: boolean;
  modelProviders: ModelProviderChoice[];
  liveProviderSwitch: boolean;
  subagentModelsSupported: boolean;
  subagentModel: string | null;
  usage?: ContextUsageView;
  canRewind: boolean;
  ephemeralFork?: boolean;
  ephemeral?: boolean;
  sideOf?: {
    parentSessionId: string;
    parentTitle: string;
    forkedAt: string;
  };
  readOnlyReason?: string;
}

export type DetailItem =
  | { id: string; kind: 'tool'; tool: WebToolView }
  | {
      id: string;
      kind: 'message';
      role: 'user' | 'assistant' | 'thought' | 'notice';
      title: string;
      text: string;
      at?: number;
    };

export interface ContentBlockView {
  type: 'text' | 'image' | 'audio' | 'resource_link' | 'resource';
  text?: string;
  mimeType?: string;
  dataUri?: string;
  name?: string;
  uri?: string;
  path?: string;
  title?: string;
}

export interface PermissionOptionView {
  optionId: string;
  name: string;
  kind: string;
}

export interface PermissionState {
  promptId: string;
  sessionId: string;
  toolCallId: string;
  title: string;
  kind?: string;
  options: PermissionOptionView[];
  status: 'pending' | 'deferred' | 'selected' | 'cancelled';
  selectedOptionId?: string;
}

export interface ElicitationFieldView {
  name: string;
  kind: 'select' | 'multi' | 'text' | 'number' | 'boolean';
  title?: string;
  description?: string;
  options?: Array<{ value: string; title: string; description?: string; preview?: string }>;
  customFor?: string;
}

export interface ElicitationState {
  promptId: string;
  sessionId: string;
  toolCallId?: string;
  message: string;
  fields: ElicitationFieldView[];
  status: 'pending' | 'deferred' | 'accepted' | 'declined' | 'cancelled';
  summary?: string;
  answers?: Record<string, unknown>;
}

export interface PlanEntry {
  content: string;
  status: string;
  priority?: string;
}

export type TranscriptEntry =
  | { id: string; kind: 'user'; at: number; text: string; messageId?: string; attachments?: ContentBlockView[] }
  | { id: string; kind: 'assistant'; at: number; text: string; streaming: boolean; origin?: string }
  | { id: string; kind: 'thought'; at: number; text: string; streaming: boolean; elapsedMs?: number }
  | { id: string; kind: 'tool'; at: number; toolCallId: string }
  | { id: string; kind: 'plan'; at: number; entries: PlanEntry[] }
  | { id: string; kind: 'content'; at: number; blocks: ContentBlockView[] }
  | { id: string; kind: 'notice'; at: number; level: 'info' | 'warn' | 'error' | 'switch' | 'meta'; text: string }
  | { id: string; kind: 'permission'; at: number; permission: PermissionState }
  | { id: string; kind: 'elicitation'; at: number; elicitation: ElicitationState }
  | { id: string; kind: 'compact'; at: number; compactionId: string; text: string; status?: string; trigger?: string }
  | { id: string; kind: 'subagent'; at: number; subagentSessionId: string; title?: string; status?: string };

export interface WebToolView {
  toolCallId: string;
  title: string;
  kind?: string;
  status?: string;
  description?: string;
  elapsedMs?: number;
  locations: Array<{ path: string; line?: number | null }>;
  content: Array<Record<string, unknown>>;
  rawInput?: unknown;
  rawOutput?: unknown;
}

export interface WebTranscriptSnapshot {
  sessionId: string;
  entries: TranscriptEntry[];
  tools: Record<string, WebToolView>;
}

export interface WebDraftOptions {
  agentName: string;
  agentKind: AgentKind;
  agentLabel: string;
  agentConnected: boolean;
  configOptions: SessionConfigOption[];
  availableCommands: AvailableCommand[];
  customModels: CustomModel[];
  customModelsSupported: boolean;
  modelProviders: ModelProviderChoice[];
  subagentModelsSupported: boolean;
}

export interface WebDirectoryChoices {
  favorites: string[];
  recent: string[];
  defaultCwd: string;
}

export interface WebFileTreeEntry {
  name: string;
  path: string;
  kind: 'file' | 'directory';
}

export interface WebSettingsPayload {
  agents: Record<string, { kind?: AgentKind; command: string; args?: string[]; env?: Record<string, string>; displayName?: string }>;
  defaultAgent: string;
  autoApprovePermissions: 'ask' | 'allowAll';
  sessionTitleModel: string;
  sessionTitleSourceMaxChars: number;
  defaultWorkingDirectory: string;
  customModels: CustomModel[];
  modelProviders: ModelProvider[];
  mode: 'full' | 'readonly';
  configPath: string;
}

export interface WebImageAttachment {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
}

export type WebServerMessage =
  | { type: 'hello'; mode: 'full' | 'readonly'; version: string; agents: WebAgentChoice[]; defaultAgent: string | null; sessions: WebSessionItem[] }
  | { type: 'pong' }
  | { type: 'sessions.updated'; sessions: WebSessionItem[]; agents: WebAgentChoice[] }
  | { type: 'connection.state'; agentName: string; state: 'preparing' | 'connecting' | 'connected' | 'failed'; message?: string }
  | { type: 'session.loading'; sessionId: string; agentName: string; loading: boolean }
  | { type: 'session.opened'; session: WebSessionMeta; snapshot: WebTranscriptSnapshot }
  | { type: 'session.meta'; sessionId: string; meta: WebSessionMeta }
  | { type: 'session.closed'; sessionId: string; reason: string }
  | { type: 'side.opened'; session: WebSessionMeta; snapshot: WebTranscriptSnapshot; quote?: string }
  | { type: 'side.closed'; sessionId: string; reason: string }
  | { type: 'transcript.append'; sessionId: string; entries: TranscriptEntry[]; tools?: Record<string, WebToolView> }
  | { type: 'transcript.appendText'; sessionId: string; entryId: string; offset: number; text: string }
  | { type: 'transcript.revise'; sessionId: string; entryId: string; patch: Record<string, unknown> }
  | { type: 'transcript.toolUpdate'; sessionId: string; entryId: string; tool: WebToolView }
  | { type: 'session.rewound'; sessionId: string; text: string; snapshot: WebTranscriptSnapshot }
  | { type: 'draft.options'; requestId?: string; options: WebDraftOptions }
  | { type: 'dirs.choices'; choices: WebDirectoryChoices }
  | { type: 'dirs.picked'; requestId?: string; path: string | null; cancelled?: boolean; error?: string }
  | { type: 'files.listed'; requestId: string; path: string; entries: WebFileTreeEntry[]; error?: string }
  | { type: 'file.preview'; requestId: string; path: string; content?: string; truncated?: boolean; error?: string }
  | { type: 'settings.data'; settings: WebSettingsPayload }
  | { type: 'error'; requestId?: string; sessionId?: string; message: string };

export function flattenSelectOptions(options: Array<SelectOptionItem | SelectOptionGroup>): SelectOptionItem[] {
  const out: SelectOptionItem[] = [];
  for (const item of options) {
    if ('options' in item && Array.isArray(item.options)) {
      out.push(...item.options);
    } else {
      out.push(item as SelectOptionItem);
    }
  }
  return out;
}
