import type { IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';

import { READONLY_ALLOWED_WS_TYPES, SESSION_COOKIE_NAME, WebAuth } from './auth';

function fakeReq(headers: Record<string, string>): IncomingMessage {
  return { headers } as unknown as IncomingMessage;
}

describe('WebAuth', () => {
  it('auto-generates a 64-char hex token when empty and verifies constant-time', () => {
    const auth = new WebAuth('');
    expect(auth.token).toMatch(/^[0-9a-f]{64}$/);
    expect(auth.verifyToken(auth.token)).toBe(true);
    expect(auth.verifyToken('wrong')).toBe(false);
    expect(auth.verifyToken('')).toBe(false);
  });

  it('issues HttpOnly SameSite=Strict session cookies and authenticates requests', () => {
    const auth = new WebAuth('fixed-secret', 'full');
    const { sid, header } = auth.issueSessionCookie();
    expect(header).toContain(`${SESSION_COOKIE_NAME}=${sid}`);
    expect(header).toContain('HttpOnly');
    expect(header).toContain('SameSite=Strict');

    expect(auth.isAuthenticated(fakeReq({ cookie: `${SESSION_COOKIE_NAME}=${sid}` }))).toBe(true);
    expect(auth.isAuthenticated(fakeReq({ authorization: 'Bearer fixed-secret' }))).toBe(true);
    expect(auth.isAuthenticated(fakeReq({ cookie: `${SESSION_COOKIE_NAME}=invalid` }))).toBe(false);

    auth.clearSessionCookie(sid);
    expect(auth.isAuthenticated(fakeReq({ cookie: `${SESSION_COOKIE_NAME}=${sid}` }))).toBe(false);
  });

  it('keeps session cookies valid across restarts when token is fixed and invalidates them if token changes', () => {
    const first = new WebAuth('fixed-secret', 'full');
    const { sid } = first.issueSessionCookie();

    const restartedSame = new WebAuth('fixed-secret', 'full');
    expect(restartedSame.isAuthenticated(fakeReq({ cookie: `${SESSION_COOKIE_NAME}=${sid}` }))).toBe(true);

    const restartedChanged = new WebAuth('different-secret', 'full');
    expect(restartedChanged.isAuthenticated(fakeReq({ cookie: `${SESSION_COOKIE_NAME}=${sid}` }))).toBe(false);
  });

  it('blocks cross-origin WebSocket upgrades (CSWSH guard)', () => {
    const auth = new WebAuth('t');
    expect(auth.isOriginAllowed(fakeReq({ host: '127.0.0.1:18619' }))).toBe(true);
    expect(auth.isOriginAllowed(fakeReq({ host: '127.0.0.1:18619', origin: 'http://127.0.0.1:18619' }))).toBe(true);
    expect(auth.isOriginAllowed(fakeReq({ host: '127.0.0.1:18619', origin: 'https://evil.example' }))).toBe(false);
  });

  it('distinguishes readonly vs full mode write access', () => {
    const ro = new WebAuth('t', 'readonly');
    expect(ro.canWrite()).toBe(false);
    expect(READONLY_ALLOWED_WS_TYPES.has('sessions.list')).toBe(true);
    expect(READONLY_ALLOWED_WS_TYPES.has('prompt.send')).toBe(false);
    expect(READONLY_ALLOWED_WS_TYPES.has('permission.answer')).toBe(false);
  });
});
