import type { AvailableCommand, SessionConfigOption } from '@agentclientprotocol/sdk/unstable';
import type { AgentKind } from '../agents/AgentProfile';
import type { CustomModel } from '../config/CustomModelList';
import type { ModelProvider } from '../config/ModelProviders';
import type { AgentConfigEntry } from '../config/AgentConfigCore';
import type { ToolInvocation, TranscriptEntry, EntryPatch } from '../ui/chat/transcript/types';
import type { ModelProviderChoice, SessionMeta } from '../ui/chat/protocol';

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
  /** True when the local JSONL was modified within the last few seconds by an external process (e.g. PC). */
  pcActive?: boolean;
  providerId?: string;
  providerName?: string;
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
  usage?: SessionMeta['usage'];
  canRewind: boolean;
  /** True when the agent advertises `sessionCapabilities.fork._meta.ephemeral`. */
  ephemeralFork?: boolean;
  /** True for ephemeral Side Chat sessions (no disk persistence, closed via session/close only). */
  ephemeral?: boolean;
  /** Populated on Side Chat sessions to identify the parent main session they were forked from. */
  sideOf?: {
    parentSessionId: string;
    parentTitle: string;
    forkedAt: string;
  };
  /** Present when the session fell back to local read-only replay (e.g. locked by another Codex client). */
  readOnlyReason?: string;
}

export interface WebToolView {
  toolCallId: string;
  title: string;
  kind?: string;
  status?: string;
  description?: string;
  elapsedMs?: number;
  locations: Array<{ path: string; line?: number | null }>;
  content: ToolInvocation['content'];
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
  agents: Record<string, AgentConfigEntry>;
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

/** Server → Browser WebSocket messages. */
export type WebServerMessage =
  | {
      type: 'hello';
      mode: 'full' | 'readonly';
      version: string;
      agents: WebAgentChoice[];
      defaultAgent: string | null;
      sessions: WebSessionItem[];
    }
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
  | { type: 'transcript.revise'; sessionId: string; entryId: string; patch: EntryPatch }
  | { type: 'transcript.toolUpdate'; sessionId: string; entryId: string; tool: WebToolView }
  | { type: 'session.rewound'; sessionId: string; text: string; snapshot: WebTranscriptSnapshot }
  | { type: 'draft.options'; requestId?: string; options: WebDraftOptions }
  | { type: 'dirs.choices'; choices: WebDirectoryChoices }
  | { type: 'dirs.picked'; requestId?: string; path: string | null; cancelled?: boolean; error?: string }
  | { type: 'files.listed'; requestId: string; path: string; entries: WebFileTreeEntry[]; error?: string }
  | { type: 'file.preview'; requestId: string; path: string; content?: string; truncated?: boolean; error?: string }
  | { type: 'settings.data'; settings: WebSettingsPayload }
  | { type: 'error'; requestId?: string; sessionId?: string; message: string };

/** Browser → Server WebSocket messages. */
export type WebClientMessage =
  | { type: 'ping' }
  | { type: 'sessions.list'; refresh?: boolean }
  | { type: 'session.open'; requestId?: string; agentName: string; sessionId: string; cwd?: string; title?: string }
  | {
      type: 'session.create';
      requestId?: string;
      agentName: string;
      providerId?: string;
      cwd: string;
      text?: string;
      images?: WebImageAttachment[];
      configValues?: Record<string, string | boolean>;
      subagentModel?: string | null;
    }
  | { type: 'prompt.send'; requestId?: string; sessionId: string; text: string; images?: WebImageAttachment[] }
  | { type: 'prompt.cancel'; sessionId: string }
  | { type: 'permission.answer'; sessionId: string; promptId: string; optionId?: string }
  | { type: 'elicitation.submit'; sessionId: string; requestId: string; action: 'accept' | 'decline' | 'cancel'; content?: Record<string, unknown> }
  | { type: 'config.set'; sessionId: string; configId: string; value: string | boolean }
  | { type: 'subagentModel.set'; sessionId: string; modelId: string | null }
  | { type: 'provider.switch'; sessionId: string; providerId?: string; modelId?: string }
  | { type: 'session.rewind'; sessionId: string; entryId: string }
  | { type: 'session.close'; sessionId: string }
  | { type: 'side.open'; requestId?: string; sourceSessionId: string; selectedText?: string }
  | { type: 'side.close'; sessionId: string }
  | { type: 'draft.options'; requestId?: string; agentName?: string; providerId?: string }
  | { type: 'dirs.list' }
  | { type: 'dirs.favorite'; path: string; favorite: boolean }
  | { type: 'dirs.pick'; requestId?: string; initialDir?: string }
  | { type: 'files.list'; requestId: string; path: string }
  | { type: 'file.preview'; requestId: string; path: string; maxBytes?: number }
  | { type: 'settings.get' }
  | { type: 'settings.save'; patch: Partial<Omit<WebSettingsPayload, 'mode' | 'configPath'>> };
