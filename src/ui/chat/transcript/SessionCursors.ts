import type { TranscriptEntry } from './types';

/** ACP v1 unstable session cursor anchor (RFC: session cursors). */
export interface CursorAnchor {
  type: string;
  position?: 'before' | 'after' | string;
  messageId?: string;
  toolCallId?: string;
  compactionId?: string;
}

export interface StoredCursor {
  id: string;
  anchor: CursorAnchor;
  fork: boolean;
  rewind: boolean;
  /** Announcement order, used to drop cursors announced after a rewind. */
  order: number;
}

export interface CursorUpdateWire {
  cursorId?: unknown;
  capabilities?: unknown;
  anchor?: unknown;
}

export interface CursorBoundary {
  /** Index of the first entry removed by this cursor (entries.length = empty cut). */
  removeFrom: number;
}

function objectCapability(value: unknown): boolean {
  return typeof value === 'object' && value !== null;
}

function anchorOf(value: unknown): CursorAnchor | undefined {
  if (typeof value !== 'object' || value === null) { return undefined; }
  const raw = value as Record<string, unknown>;
  if (typeof raw.type !== 'string' || raw.type.length === 0) { return undefined; }
  const anchor: CursorAnchor = { type: raw.type };
  if (typeof raw.position === 'string') { anchor.position = raw.position; }
  if (typeof raw.messageId === 'string') { anchor.messageId = raw.messageId; }
  if (typeof raw.toolCallId === 'string') { anchor.toolCallId = raw.toolCallId; }
  if (typeof raw.compactionId === 'string') { anchor.compactionId = raw.compactionId; }
  return anchor;
}

/** Which transcript entry an anchor names, or -1 when the client holds no such entity. */
export function resolveAnchorIndex(entries: readonly TranscriptEntry[], anchor: CursorAnchor): number {
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (anchor.type === 'user_message') {
      if (entry.kind === 'user' && anchor.messageId && entry.messageId === anchor.messageId) { return i; }
    } else if (anchor.type === 'agent_message') {
      if (entry.kind === 'assistant' && anchor.messageId && entry.messageId === anchor.messageId) { return i; }
    } else if (anchor.type === 'agent_thought') {
      if (entry.kind === 'thought' && anchor.messageId && entry.messageId === anchor.messageId) { return i; }
    } else if (anchor.type === 'tool_call') {
      if (entry.kind === 'tool' && anchor.toolCallId && entry.toolCallId === anchor.toolCallId) { return i; }
    } else if (anchor.type === 'compaction') {
      if (entry.kind === 'compact' && anchor.compactionId && entry.compactionId === anchor.compactionId) { return i; }
    }
  }
  return -1;
}

/** First transcript index removed when rewinding to this cursor. */
export function resolveCursorBoundary(
  entries: readonly TranscriptEntry[],
  anchor: CursorAnchor,
): CursorBoundary | undefined {
  const index = resolveAnchorIndex(entries, anchor);
  if (index < 0) { return undefined; }
  if (anchor.position === 'before') { return { removeFrom: index }; }
  if (anchor.position === 'after') { return { removeFrom: index + 1 }; }
  return undefined;
}

export class SessionCursorStore {
  private readonly bySession = new Map<string, Map<string, StoredCursor>>();
  private seq = 0;

  clear(sessionId: string): void { this.bySession.delete(sessionId); }

  drop(sessionId: string): void { this.bySession.delete(sessionId); }

  get(sessionId: string, cursorId: string): StoredCursor | undefined {
    return this.bySession.get(sessionId)?.get(cursorId);
  }

  list(sessionId: string): StoredCursor[] {
    return Array.from(this.bySession.get(sessionId)?.values() ?? []);
  }

  hasRewindCursor(sessionId: string): boolean {
    return this.list(sessionId).some(cursor => cursor.rewind);
  }

  /** Apply one `cursor_update`, honoring its patch semantics for capabilities/anchor. */
  applyUpdate(sessionId: string, update: CursorUpdateWire): StoredCursor | undefined {
    if (typeof update.cursorId !== 'string' || update.cursorId.length === 0) { return undefined; }
    let bucket = this.bySession.get(sessionId);
    if (!bucket) {
      bucket = new Map();
      this.bySession.set(sessionId, bucket);
    }
    let cursor = bucket.get(update.cursorId);
    if (!cursor) {
      const anchor = anchorOf(update.anchor);
      if (!anchor) { return undefined; }
      cursor = {
        id: update.cursorId,
        anchor,
        fork: false,
        rewind: false,
        order: ++this.seq,
      };
      bucket.set(cursor.id, cursor);
    } else if (update.anchor !== undefined && update.anchor !== null) {
      const anchor = anchorOf(update.anchor);
      if (anchor) { cursor.anchor = anchor; }
    }
    if (update.capabilities === null) {
      cursor.fork = false;
      cursor.rewind = false;
    } else if (objectCapability(update.capabilities)) {
      const caps = update.capabilities as Record<string, unknown>;
      cursor.fork = objectCapability(caps.fork);
      cursor.rewind = objectCapability(caps.rewind);
    }
    return cursor;
  }

  /**
   * The cursor to send to `session/rewind` for a target user entry: a rewind-capable
   * cursor whose position removes that user message as the first removed user turn.
   * When several cursors share that position (a turn that reported no entity), the
   * latest announced wins, as the protocol requires.
   */
  findRewindCursorForUser(
    sessionId: string,
    entries: readonly TranscriptEntry[],
    userEntryId: string,
  ): string | undefined {
    const target = entries.findIndex(entry => entry.id === userEntryId && entry.kind === 'user');
    if (target < 0) { return undefined; }
    let best: StoredCursor | undefined;
    for (const cursor of this.list(sessionId)) {
      if (!cursor.rewind) { continue; }
      const boundary = resolveCursorBoundary(entries, cursor.anchor);
      if (!boundary || boundary.removeFrom > target) { continue; }
      let firstUser = -1;
      for (let i = boundary.removeFrom; i < entries.length; i++) {
        if (entries[i].kind === 'user') { firstUser = i; break; }
      }
      if (firstUser !== target) { continue; }
      if (!best || cursor.order > best.order) { best = cursor; }
    }
    return best?.id;
  }

  /** Drop the rewind cursor, later cursors and cursors anchored to removed entities. */
  applyRewound(sessionId: string, cursorId: string, remaining: readonly TranscriptEntry[]): void {
    const bucket = this.bySession.get(sessionId);
    if (!bucket) { return; }
    const target = bucket.get(cursorId);
    for (const [id, cursor] of Array.from(bucket.entries())) {
      if (id === cursorId) { bucket.delete(id); continue; }
      if (target && cursor.order > target.order) { bucket.delete(id); continue; }
      if (resolveAnchorIndex(remaining, cursor.anchor) < 0) { bucket.delete(id); }
    }
    if (bucket.size === 0) { this.bySession.delete(sessionId); }
  }
}
