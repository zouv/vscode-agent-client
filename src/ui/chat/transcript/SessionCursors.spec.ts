import { describe, expect, it } from 'vitest';
import { SessionCursorStore, resolveCursorBoundary } from './SessionCursors';
import type { TranscriptEntry } from './types';

let nextId = 0;
function entry(base: Partial<TranscriptEntry> & { kind: TranscriptEntry['kind'] }): TranscriptEntry {
  return { id: `e${++nextId}`, at: nextId, ...base } as TranscriptEntry;
}
function user(text: string, messageId?: string): TranscriptEntry {
  return entry({ kind: 'user', text, ...(messageId ? { messageId } : {}) });
}
function assistant(messageId: string): TranscriptEntry {
  return entry({ kind: 'assistant', text: messageId, messageId, streaming: false });
}

describe('session cursors', () => {
  it('maps a replay cursor before a user message to that message', () => {
    const store = new SessionCursorStore();
    const u1 = user('one', 'u1');
    const a1 = assistant('a1');
    const u2 = user('two', 'u2');
    const entries = [u1, a1, u2];
    store.applyUpdate('s', {
      cursorId: 'before:u2',
      capabilities: { fork: {}, rewind: {} },
      anchor: { type: 'user_message', messageId: 'u2', position: 'before' },
    });
    expect(store.findRewindCursorForUser('s', entries, u2.id)).toBe('before:u2');
    expect(store.findRewindCursorForUser('s', entries, u1.id)).toBeUndefined();
    expect(resolveCursorBoundary(entries, store.get('s', 'before:u2')!.anchor)).toEqual({ removeFrom: 2 });
  });

  it('maps a live v1 cursor anchored after the previous entity to the next user message', () => {
    const store = new SessionCursorStore();
    const u1 = user('one', 'u1');
    const a1 = assistant('a1');
    const u2 = user('two');
    const a2 = assistant('a2');
    const u3 = user('three');
    const entries = [u1, a1, u2, a2, u3];
    store.applyUpdate('s', {
      cursorId: 'before:t2',
      capabilities: { fork: {}, rewind: {} },
      anchor: { type: 'agent_message', messageId: 'a1', position: 'after' },
    });
    store.applyUpdate('s', {
      cursorId: 'before:t3',
      capabilities: { fork: {}, rewind: {} },
      anchor: { type: 'agent_message', messageId: 'a2', position: 'after' },
    });
    expect(store.findRewindCursorForUser('s', entries, u2.id)).toBe('before:t2');
    expect(store.findRewindCursorForUser('s', entries, u3.id)).toBe('before:t3');
  });

  it('prefers the latest cursor sharing a position and honors capability patches', () => {
    const store = new SessionCursorStore();
    const u1 = user('one', 'u1');
    const entries = [u1];
    store.applyUpdate('s', {
      cursorId: 'c1', capabilities: { fork: {}, rewind: {} },
      anchor: { type: 'user_message', messageId: 'u1', position: 'before' },
    });
    store.applyUpdate('s', {
      cursorId: 'c2', capabilities: { fork: {}, rewind: {} },
      anchor: { type: 'user_message', messageId: 'u1', position: 'before' },
    });
    expect(store.findRewindCursorForUser('s', entries, u1.id)).toBe('c2');
    // Omitted capabilities keep the stored value; null clears both.
    store.applyUpdate('s', { cursorId: 'c2' });
    expect(store.get('s', 'c2')?.rewind).toBe(true);
    store.applyUpdate('s', { cursorId: 'c2', capabilities: null });
    expect(store.get('s', 'c2')?.rewind).toBe(false);
    expect(store.findRewindCursorForUser('s', entries, u1.id)).toBe('c1');
  });

  it('drops the rewind cursor, later cursors and anchors to removed entities', () => {
    const store = new SessionCursorStore();
    const u1 = user('one', 'u1');
    const a1 = assistant('a1');
    store.applyUpdate('s', {
      cursorId: 'c1', capabilities: { rewind: {} },
      anchor: { type: 'user_message', messageId: 'u1', position: 'before' },
    });
    store.applyUpdate('s', {
      cursorId: 'c2', capabilities: { rewind: {} },
      anchor: { type: 'user_message', messageId: 'u2', position: 'before' },
    });
    store.applyUpdate('s', {
      cursorId: 'c3', capabilities: { rewind: {} },
      anchor: { type: 'agent_message', messageId: 'a2', position: 'after' },
    });
    store.applyRewound('s', 'c2', [u1, a1]);
    expect(store.get('s', 'c1')).toBeDefined();
    expect(store.get('s', 'c2')).toBeUndefined();
    expect(store.get('s', 'c3')).toBeUndefined();
  });
});
