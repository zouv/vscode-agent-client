import { existsSync, watch, type FSWatcher } from 'node:fs';
import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { createInterface } from 'node:readline';

import type { AgentKind } from '../agents/AgentProfile';
import { defaultCodexSessionsDir } from '../dashboard/usage/CodexUsageSource';
import type { TranscriptEntry } from '../ui/chat/transcript/types';
import type { WebToolView, WebTranscriptSnapshot } from './protocol';

export interface DiscoveredDiskSession {
  sessionId: string;
  agentKind: AgentKind;
  cwd: string;
  title: string;
  updatedAt: string;
  mtimeMs: number;
  pcActive: boolean;
  filePath: string;
}

const MAX_SCAN_LINES = 120;
const MAX_LINE_CHARS = 2_000_000;
const MAX_TITLE_CHARS = 120;
const PC_ACTIVE_WINDOW_MS = 15_000;
const WATCH_DEBOUNCE_MS = 500;

export function defaultClaudeProjectsDir(env: NodeJS.ProcessEnv = process.env): string {
  const base = env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
  return join(base, 'projects');
}

function cleanTitle(raw: string): string {
  const single = raw.replace(/\s+/g, ' ').trim();
  if (!single) { return ''; }
  return single.length > MAX_TITLE_CHARS ? `${single.slice(0, MAX_TITLE_CHARS - 1)}…` : single;
}

function extractClaudeText(content: unknown): string {
  if (typeof content === 'string') { return content; }
  if (!Array.isArray(content)) { return ''; }
  for (const item of content) {
    if (item && typeof item === 'object' && (item as { type?: unknown }).type === 'text') {
      const text = (item as { text?: unknown }).text;
      if (typeof text === 'string' && text.trim()) { return text; }
    }
  }
  return '';
}

function isClaudeNoise(text: string): boolean {
  const t = text.trim();
  return !t
    || t.startsWith('<command-name>')
    || t.startsWith('<local-command-')
    || t.startsWith('<system-reminder>')
    || t.startsWith('<task-notification>')
    || t.startsWith('Caveat:');
}

export async function inspectClaudeSessionFile(
  filePath: string,
  nowMs: number = Date.now(),
): Promise<DiscoveredDiskSession | null> {
  let mtimeMs: number;
  try {
    const st = await stat(filePath);
    if (!st.isFile() || st.size === 0) { return null; }
    mtimeMs = st.mtimeMs;
  } catch {
    return null;
  }

  const fallbackId = basename(filePath, '.jsonl');
  if (!fallbackId || fallbackId.startsWith('agent-')) { return null; }

  let sessionId = fallbackId;
  let cwd = '';
  let title = '';
  let customTitle = '';
  let linesRead = 0;

  const stream = createReadStream(filePath, { encoding: 'utf8' });
  const rl = createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of rl) {
      if (++linesRead > MAX_SCAN_LINES) { break; }
      if (!line || line.length > MAX_LINE_CHARS) { continue; }
      let obj: Record<string, unknown>;
      try { obj = JSON.parse(line) as Record<string, unknown>; } catch { continue; }

      if (typeof obj.sessionId === 'string' && obj.sessionId) { sessionId = obj.sessionId; }
      if (!cwd && typeof obj.cwd === 'string' && obj.cwd) { cwd = obj.cwd; }
      if (obj.type === 'custom-title' && typeof obj.customTitle === 'string' && obj.customTitle.trim()) {
        customTitle = cleanTitle(obj.customTitle);
      }
      if (!title && obj.type === 'user' && obj.isMeta !== true) {
        const msg = obj.message as { content?: unknown } | undefined;
        const text = extractClaudeText(msg?.content);
        if (text && !isClaudeNoise(text)) {
          title = cleanTitle(text);
        }
      }
      if (cwd && (customTitle || title) && linesRead >= 20) { break; }
    }
  } catch {
    // ignore partial/locked file
  } finally {
    rl.close();
    stream.destroy();
  }

  if (!cwd) { return null; }
  return {
    sessionId,
    agentKind: 'claude',
    cwd,
    title: customTitle || title || 'Claude session',
    updatedAt: new Date(mtimeMs).toISOString(),
    mtimeMs,
    pcActive: nowMs - mtimeMs <= PC_ACTIVE_WINDOW_MS,
    filePath,
  };
}

function extractCodexUserText(payload: Record<string, unknown>): string {
  if (typeof payload.message === 'string' && payload.message.trim()) {
    return payload.message;
  }
  const content = payload.content;
  if (typeof content === 'string' && content.trim()) { return content; }
  if (Array.isArray(content)) {
    for (const part of content) {
      if (!part || typeof part !== 'object') { continue; }
      const p = part as { type?: unknown; text?: unknown };
      if ((p.type === 'input_text' || p.type === 'text') && typeof p.text === 'string' && p.text.trim()) {
        return p.text;
      }
    }
  }
  return '';
}

function isCodexNoise(text: string): boolean {
  const t = text.trim();
  return !t
    || t.startsWith('# AGENTS.md')
    || t.startsWith('<environment_context>')
    || t.startsWith('<INSTRUCTIONS>')
    || t.startsWith('<permissions');
}

export async function inspectCodexSessionFile(
  filePath: string,
  nowMs: number = Date.now(),
): Promise<DiscoveredDiskSession | null> {
  let mtimeMs: number;
  try {
    const st = await stat(filePath);
    if (!st.isFile() || st.size === 0) { return null; }
    mtimeMs = st.mtimeMs;
  } catch {
    return null;
  }

  let sessionId = '';
  let cwd = '';
  let title = '';
  let linesRead = 0;

  const stream = createReadStream(filePath, { encoding: 'utf8' });
  const rl = createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of rl) {
      if (++linesRead > MAX_SCAN_LINES) { break; }
      if (!line || line.length > MAX_LINE_CHARS) { continue; }
      let obj: Record<string, unknown>;
      try { obj = JSON.parse(line) as Record<string, unknown>; } catch { continue; }

      const type = obj.type;
      const payload = (obj.payload && typeof obj.payload === 'object' ? obj.payload : obj) as Record<string, unknown>;

      if (type === 'session_meta') {
        if (typeof payload.id === 'string' && payload.id) { sessionId = payload.id; }
        if (typeof payload.cwd === 'string' && payload.cwd) { cwd = payload.cwd; }
      } else if (type === 'turn_context') {
        if (!cwd && typeof payload.cwd === 'string' && payload.cwd) { cwd = payload.cwd; }
      } else if (type === 'event_msg' && payload.type === 'user_message' && !title) {
        const text = extractCodexUserText(payload);
        if (text && !isCodexNoise(text)) { title = cleanTitle(text); }
      } else if (type === 'response_item' && payload.type === 'message' && payload.role === 'user' && !title) {
        const text = extractCodexUserText(payload);
        if (text && !isCodexNoise(text)) { title = cleanTitle(text); }
      }
      if (sessionId && cwd && title) { break; }
    }
  } catch {
    // ignore partial/locked file
  } finally {
    rl.close();
    stream.destroy();
  }

  if (!sessionId) {
    // Codex rollout filenames end with the UUIDv7 session id: rollout-YYYY-MM-DDTHH-MM-SS-<uuid>.jsonl
    const match = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i.exec(basename(filePath));
    if (match) { sessionId = match[1]; }
  }
  if (!sessionId) { return null; }

  return {
    sessionId,
    agentKind: 'codex',
    cwd: cwd || process.cwd(),
    title: title || 'Codex session',
    updatedAt: new Date(mtimeMs).toISOString(),
    mtimeMs,
    pcActive: nowMs - mtimeMs <= PC_ACTIVE_WINDOW_MS,
    filePath,
  };
}

async function collectJsonlFiles(dir: string, maxDepth: number, acc: string[]): Promise<void> {
  if (maxDepth < 0 || !existsSync(dir)) { return; }
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'subagents') { continue; }
      await collectJsonlFiles(full, maxDepth - 1, acc);
    } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
      acc.push(full);
    }
  }
}

export interface SessionWatcherOptions {
  claudeProjectsDir?: string;
  codexSessionsDir?: string;
  maxPerAgent?: number;
  pollIntervalMs?: number;
}

/**
 * Discovers Claude Code & Codex CLI sessions on disk and watches for new/updated PC conversations.
 * Caches file metadata by (path, mtimeMs) so rescanning is fast even with hundreds of sessions.
 */
export class DiskSessionWatcher {
  private readonly claudeDir: string;
  private readonly codexDir: string;
  private readonly maxPerAgent: number;
  private readonly pollIntervalMs: number;
  private readonly cache = new Map<string, { mtimeMs: number; row: DiscoveredDiskSession | null }>();
  private readonly watchers: FSWatcher[] = [];
  private readonly listeners = new Set<(sessions: DiscoveredDiskSession[]) => void>();
  private debounceTimer: NodeJS.Timeout | undefined;
  private pollTimer: NodeJS.Timeout | undefined;
  private latest: DiscoveredDiskSession[] = [];
  private lastFingerprint = '';
  private scanning = false;
  private pendingScan = false;
  private disposed = false;

  constructor(options: SessionWatcherOptions = {}, env: NodeJS.ProcessEnv = process.env) {
    this.claudeDir = options.claudeProjectsDir ?? defaultClaudeProjectsDir(env);
    this.codexDir = options.codexSessionsDir ?? defaultCodexSessionsDir(env);
    this.maxPerAgent = options.maxPerAgent ?? 100;
    this.pollIntervalMs = options.pollIntervalMs ?? 5_000;
  }

  onChange(listener: (sessions: DiscoveredDiskSession[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getSnapshot(): DiscoveredDiskSession[] {
    const now = Date.now();
    return this.latest.map(row => ({
      ...row,
      pcActive: now - row.mtimeMs <= PC_ACTIVE_WINDOW_MS,
    }));
  }

  findSession(sessionId: string, agentKind?: AgentKind): DiscoveredDiskSession | undefined {
    return this.latest.find(row => row.sessionId === sessionId && (!agentKind || row.agentKind === agentKind));
  }

  async start(): Promise<DiscoveredDiskSession[]> {
    const initial = await this.scan(false);
    this.attachWatch(this.claudeDir);
    this.attachWatch(this.codexDir);
    if (this.pollIntervalMs > 0) {
      this.pollTimer = setInterval(() => { void this.scan(true); }, this.pollIntervalMs);
      this.pollTimer.unref?.();
    }
    return initial;
  }

  async scan(emitIfChanged = true): Promise<DiscoveredDiskSession[]> {
    if (this.disposed) { return this.latest; }
    if (this.scanning) {
      this.pendingScan = true;
      return this.latest;
    }
    this.scanning = true;
    try {
      const nowMs = Date.now();
      const [claudeFiles, codexFiles] = await Promise.all([
        this.listTopFiles(this.claudeDir, 2),
        this.listTopFiles(this.codexDir, 4),
      ]);

      const rows: DiscoveredDiskSession[] = [];
      for (const file of claudeFiles) {
        const row = await this.readCached(file.path, file.mtimeMs, 'claude', nowMs);
        if (row) { rows.push(row); }
      }
      for (const file of codexFiles) {
        const row = await this.readCached(file.path, file.mtimeMs, 'codex', nowMs);
        if (row) { rows.push(row); }
      }

      // Deduplicate by agentKind + sessionId keeping newest mtime
      const dedup = new Map<string, DiscoveredDiskSession>();
      for (const row of rows) {
        const key = `${row.agentKind}\0${row.sessionId}`;
        const prev = dedup.get(key);
        if (!prev || row.mtimeMs > prev.mtimeMs) {
          dedup.set(key, row);
        }
      }
      const sorted = Array.from(dedup.values()).sort((a, b) => b.mtimeMs - a.mtimeMs);
      this.latest = sorted;

      const fp = sorted.map(s => `${s.agentKind}:${s.sessionId}:${s.mtimeMs}:${s.title}`).join('|');
      if (emitIfChanged && fp !== this.lastFingerprint) {
        this.lastFingerprint = fp;
        this.emitChange();
      } else if (!this.lastFingerprint) {
        this.lastFingerprint = fp;
      }
      return sorted;
    } finally {
      this.scanning = false;
      if (this.pendingScan && !this.disposed) {
        this.pendingScan = false;
        void this.scan(true);
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.debounceTimer) { clearTimeout(this.debounceTimer); this.debounceTimer = undefined; }
    if (this.pollTimer) { clearInterval(this.pollTimer); this.pollTimer = undefined; }
    for (const w of this.watchers) {
      try { w.close(); } catch { /* ignore */ }
    }
    this.watchers.length = 0;
    this.listeners.clear();
  }

  private async listTopFiles(root: string, maxDepth: number): Promise<Array<{ path: string; mtimeMs: number }>> {
    const paths: string[] = [];
    await collectJsonlFiles(root, maxDepth, paths);
    const stats = await Promise.all(
      paths.map(async filePath => {
        try {
          const st = await stat(filePath);
          return st.isFile() && st.size > 0 ? { path: filePath, mtimeMs: st.mtimeMs } : null;
        } catch {
          return null;
        }
      }),
    );
    return stats
      .filter((item): item is { path: string; mtimeMs: number } => item !== null)
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .slice(0, this.maxPerAgent);
  }

  private async readCached(
    filePath: string,
    mtimeMs: number,
    kind: 'claude' | 'codex',
    nowMs: number,
  ): Promise<DiscoveredDiskSession | null> {
    const hit = this.cache.get(filePath);
    if (hit && hit.mtimeMs === mtimeMs) {
      return hit.row ? { ...hit.row, pcActive: nowMs - hit.row.mtimeMs <= PC_ACTIVE_WINDOW_MS } : null;
    }
    const row = kind === 'claude'
      ? await inspectClaudeSessionFile(filePath, nowMs)
      : await inspectCodexSessionFile(filePath, nowMs);
    this.cache.set(filePath, { mtimeMs, row });
    return row;
  }

  private attachWatch(dir: string): void {
    if (!existsSync(dir)) { return; }
    try {
      const watcher = watch(dir, { recursive: true }, () => this.scheduleScan());
      watcher.on('error', () => { /* rely on poll fallback */ });
      this.watchers.push(watcher);
    } catch {
      // Recursive fs.watch may be unsupported on some Linux kernels; poll timer covers it.
    }
  }

  private scheduleScan(): void {
    if (this.disposed) { return; }
    if (this.debounceTimer) { clearTimeout(this.debounceTimer); }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = undefined;
      void this.scan(true);
    }, WATCH_DEBOUNCE_MS);
    this.debounceTimer.unref?.();
  }

  private emitChange(): void {
    const snapshot = this.getSnapshot();
    for (const listener of Array.from(this.listeners)) {
      try { listener(snapshot); } catch { /* ignore */ }
    }
  }
}

const MAX_REPLAY_ENTRIES = 400;
const MAX_REPLAY_TEXT = 32 * 1024;

function clampReplayText(text: string): string {
  if (text.length <= MAX_REPLAY_TEXT) { return text; }
  return `${text.slice(0, MAX_REPLAY_TEXT)}\n\n…[truncated ${text.length - MAX_REPLAY_TEXT} chars]`;
}

function parseTimestamp(value: unknown, fallback: number): number {
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) { return parsed; }
  }
  return fallback;
}

function extractCodexMessageText(content: unknown): string {
  if (typeof content === 'string') { return content; }
  if (!Array.isArray(content)) { return ''; }
  const parts: string[] = [];
  for (const item of content) {
    if (!item || typeof item !== 'object') { continue; }
    const p = item as { type?: unknown; text?: unknown };
    if ((p.type === 'input_text' || p.type === 'output_text' || p.type === 'text') && typeof p.text === 'string') {
      parts.push(p.text);
    }
  }
  return parts.join('\n').trim();
}

function extractCodexReasoningText(payload: Record<string, unknown>): string {
  if (typeof payload.text === 'string' && payload.text.trim()) { return payload.text.trim(); }
  const summary = payload.summary;
  if (Array.isArray(summary)) {
    const parts: string[] = [];
    for (const item of summary) {
      if (typeof item === 'string') { parts.push(item); }
      else if (item && typeof item === 'object' && typeof (item as { text?: unknown }).text === 'string') {
        parts.push((item as { text: string }).text);
      }
    }
    return parts.join('\n').trim();
  }
  return '';
}

function summarizeToolCall(name: string, rawInput: unknown): { title: string; kind: string } {
  const obj = rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)
    ? (rawInput as Record<string, unknown>)
    : null;
  const pickStr = (...keys: string[]): string => {
    if (!obj) { return ''; }
    for (const k of keys) {
      const v = obj[k];
      if (typeof v === 'string' && v.trim()) { return v.trim(); }
      if (Array.isArray(v) && v.every(x => typeof x === 'string')) { return (v as string[]).join(' ').trim(); }
    }
    return '';
  };
  const clip = (s: string, max = 110) => {
    const one = s.replace(/\s+/g, ' ').trim();
    return one.length > max ? `${one.slice(0, max - 1)}…` : one;
  };
  const lower = name.toLowerCase();
  if (lower === 'exec_command' || lower === 'shell_command' || lower === 'shell' || lower === 'bash') {
    const cmd = pickStr('cmd', 'command');
    return { title: cmd ? `RUN ${clip(cmd)}` : name, kind: 'execute' };
  }
  if (lower === 'view_image' || lower === 'read' || lower === 'read_file') {
    const p = pickStr('path', 'file_path');
    return { title: p ? `READ ${clip(p)}` : name, kind: 'read' };
  }
  if (lower === 'edit' || lower === 'write' || lower === 'apply_patch') {
    const p = pickStr('file_path', 'path');
    if (p) { return { title: `EDIT ${clip(p)}`, kind: 'edit' }; }
    if (typeof rawInput === 'string') {
      const m = /^\*\*\* (?:Update|Add|Delete) File:\s*(.+)$/m.exec(rawInput);
      if (m?.[1]) { return { title: `EDIT ${clip(m[1])}`, kind: 'edit' }; }
    }
    return { title: name, kind: 'edit' };
  }
  const summary = pickStr('description', 'pattern', 'query', 'path', 'file_path', 'url');
  return { title: summary ? `${name} · ${clip(summary)}` : name, kind: 'other' };
}

/**
 * Fallback read-only transcript reader from a local Claude/Codex JSONL file.
 * Used when ACP `session/load` is rejected because another client holds the session lock.
 */
export async function readDiskTranscript(
  filePath: string,
  sessionId: string,
  agentKind: AgentKind,
): Promise<WebTranscriptSnapshot> {
  const entries: TranscriptEntry[] = [];
  const tools: Record<string, WebToolView> = {};
  let seq = 0;
  const nextId = () => `disk-${++seq}`;
  let hasResponseItemMessages = false;

  const stream = createReadStream(filePath, { encoding: 'utf8' });
  const rl = createInterface({ input: stream, crlfDelay: Infinity });
  const rawLines: Array<Record<string, unknown>> = [];
  try {
    for await (const line of rl) {
      if (!line || line.length > MAX_LINE_CHARS) { continue; }
      try {
        const parsed = JSON.parse(line) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object') {
          rawLines.push(parsed);
          if (agentKind === 'codex' && parsed.type === 'response_item') {
            const p = parsed.payload as Record<string, unknown> | undefined;
            if (p?.type === 'message' && (p.role === 'user' || p.role === 'assistant')) {
              hasResponseItemMessages = true;
            }
          }
        }
      } catch { /* ignore malformed line */ }
    }
  } finally {
    rl.close();
    stream.destroy();
  }

  let fallbackClock = Date.now() - rawLines.length * 1000;
  for (const obj of rawLines) {
    const at = parseTimestamp(obj.timestamp, ++fallbackClock);
    if (agentKind === 'codex') {
      const type = obj.type;
      const payload = (obj.payload && typeof obj.payload === 'object' ? obj.payload : {}) as Record<string, unknown>;

      if (type === 'response_item') {
        if (payload.type === 'message' && (payload.role === 'user' || payload.role === 'assistant')) {
          const text = extractCodexMessageText(payload.content);
          if (!text) { continue; }
          if (payload.role === 'user') {
            if (isCodexNoise(text)) { continue; }
            entries.push({ id: nextId(), kind: 'user', at, text: clampReplayText(text) });
          } else {
            entries.push({ id: nextId(), kind: 'assistant', at, text: clampReplayText(text), streaming: false });
          }
        } else if (payload.type === 'reasoning') {
          const text = extractCodexReasoningText(payload);
          if (text) {
            entries.push({ id: nextId(), kind: 'thought', at, text: clampReplayText(text), streaming: false });
          }
        } else if (payload.type === 'function_call' || payload.type === 'custom_tool_call') {
          const callId = typeof payload.call_id === 'string' && payload.call_id ? payload.call_id : `tool-${seq + 1}`;
          const name = typeof payload.name === 'string' && payload.name ? payload.name : 'Tool call';
          let rawInput: unknown = payload.arguments ?? payload.input;
          if (typeof rawInput === 'string') {
            try { rawInput = JSON.parse(rawInput); } catch { /* keep raw string */ }
          }
          const summarized = summarizeToolCall(name, rawInput);
          tools[callId] = {
            toolCallId: callId,
            title: summarized.title,
            kind: summarized.kind,
            status: 'completed',
            locations: [],
            content: [],
            rawInput,
          };
          entries.push({ id: nextId(), kind: 'tool', at, toolCallId: callId });
        } else if (payload.type === 'function_call_output' || payload.type === 'custom_tool_call_output') {
          const callId = typeof payload.call_id === 'string' ? payload.call_id : '';
          if (callId && tools[callId]) {
            tools[callId] = {
              ...tools[callId],
              rawOutput: typeof payload.output === 'string' ? clampReplayText(payload.output) : payload.output,
            };
          }
        }
      } else if (!hasResponseItemMessages && type === 'event_msg') {
        if (payload.type === 'user_message') {
          const text = extractCodexUserText(payload);
          if (text && !isCodexNoise(text)) {
            entries.push({ id: nextId(), kind: 'user', at, text: clampReplayText(text) });
          }
        } else if (payload.type === 'agent_message' && typeof payload.message === 'string' && payload.message.trim()) {
          entries.push({ id: nextId(), kind: 'assistant', at, text: clampReplayText(payload.message), streaming: false });
        } else if (payload.type === 'agent_reasoning' && typeof payload.text === 'string' && payload.text.trim()) {
          entries.push({ id: nextId(), kind: 'thought', at, text: clampReplayText(payload.text), streaming: false });
        }
      }
    } else if (agentKind === 'claude') {
      if (obj.type === 'user' && obj.isMeta !== true) {
        const msg = obj.message as { content?: unknown } | undefined;
        const text = extractClaudeText(msg?.content);
        if (text && !isClaudeNoise(text)) {
          entries.push({ id: nextId(), kind: 'user', at, text: clampReplayText(text) });
        }
      } else if (obj.type === 'assistant') {
        const msg = obj.message as { content?: unknown } | undefined;
        const content = msg?.content;
        if (typeof content === 'string' && content.trim()) {
          entries.push({ id: nextId(), kind: 'assistant', at, text: clampReplayText(content), streaming: false });
        } else if (Array.isArray(content)) {
          for (const block of content) {
            if (!block || typeof block !== 'object') { continue; }
            const b = block as Record<string, unknown>;
            if (b.type === 'text' && typeof b.text === 'string' && b.text.trim()) {
              entries.push({ id: nextId(), kind: 'assistant', at, text: clampReplayText(b.text), streaming: false });
            } else if (b.type === 'thinking' && typeof b.thinking === 'string' && b.thinking.trim()) {
              entries.push({ id: nextId(), kind: 'thought', at, text: clampReplayText(b.thinking), streaming: false });
            } else if (b.type === 'tool_use') {
              const callId = typeof b.id === 'string' && b.id ? b.id : `tool-${seq + 1}`;
              const name = typeof b.name === 'string' && b.name ? b.name : 'Tool';
              const summarized = summarizeToolCall(name, b.input);
              tools[callId] = {
                toolCallId: callId,
                title: summarized.title,
                kind: summarized.kind,
                status: 'completed',
                locations: [],
                content: [],
                rawInput: b.input,
              };
              entries.push({ id: nextId(), kind: 'tool', at, toolCallId: callId });
            }
          }
        }
      }
    }
  }

  const trimmed = entries.length > MAX_REPLAY_ENTRIES ? entries.slice(-MAX_REPLAY_ENTRIES) : entries;
  return { sessionId, entries: trimmed, tools };
}

