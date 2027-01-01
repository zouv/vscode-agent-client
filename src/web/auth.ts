import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { WebAccessMode } from './env';

export const SESSION_COOKIE_NAME = 'vac_web_session';
const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) { return false; }
  return timingSafeEqual(bufA, bufB);
}

export class WebAuth {
  readonly token: string;
  readonly mode: WebAccessMode;
  private readonly revoked = new Set<string>();

  constructor(token: string, mode: WebAccessMode = 'full') {
    this.token = token || randomBytes(32).toString('hex');
    this.mode = mode;
  }

  private signNonce(nonce: string): string {
    return createHmac('sha256', this.token).update(`vac-web-session:${nonce}`).digest('hex');
  }

  private isValidSessionCookie(sid: string): boolean {
    if (!sid || this.revoked.has(sid)) { return false; }
    const dot = sid.indexOf('.');
    if (dot <= 0 || dot === sid.length - 1) { return false; }
    const nonce = sid.slice(0, dot);
    const sig = sid.slice(dot + 1);
    if (!/^[0-9a-f]{32}$/.test(nonce) || !/^[0-9a-f]{64}$/.test(sig)) { return false; }
    return safeEqual(this.signNonce(nonce), sig);
  }

  verifyToken(candidate: string | undefined | null): boolean {
    if (!candidate) { return false; }
    return safeEqual(this.token, candidate);
  }

  issueSessionCookie(): { sid: string; header: string } {
    const nonce = randomBytes(16).toString('hex');
    const sid = `${nonce}.${this.signNonce(nonce)}`;
    return {
      sid,
      header: `${SESSION_COOKIE_NAME}=${sid}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_MAX_AGE_SECONDS}`,
    };
  }

  clearSessionCookie(sid: string | undefined): string {
    if (sid) { this.revoked.add(sid); }
    return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;
  }

  sessionIdFromRequest(req: IncomingMessage): string | undefined {
    const raw = req.headers.cookie;
    if (!raw) { return undefined; }
    for (const part of raw.split(';')) {
      const idx = part.indexOf('=');
      if (idx <= 0) { continue; }
      const key = part.slice(0, idx).trim();
      if (key === SESSION_COOKIE_NAME) {
        return part.slice(idx + 1).trim();
      }
    }
    return undefined;
  }

  bearerFromRequest(req: IncomingMessage): string | undefined {
    const auth = req.headers.authorization;
    if (!auth) { return undefined; }
    const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
    return match?.[1]?.trim();
  }

  isAuthenticated(req: IncomingMessage): boolean {
    const sid = this.sessionIdFromRequest(req);
    if (sid && this.isValidSessionCookie(sid)) { return true; }
    const bearer = this.bearerFromRequest(req);
    if (bearer && this.verifyToken(bearer)) { return true; }
    return false;
  }

  /** Guard WebSocket upgrades against cross-site WebSocket hijacking (CSWSH). */
  isOriginAllowed(req: IncomingMessage): boolean {
    const origin = req.headers.origin;
    if (!origin) { return true; }
    const host = req.headers.host;
    if (!host) { return false; }
    try {
      const parsed = new URL(origin);
      return parsed.host.toLowerCase() === host.toLowerCase();
    } catch {
      return false;
    }
  }

  canWrite(): boolean {
    return this.mode === 'full';
  }
}

export const READONLY_ALLOWED_WS_TYPES: ReadonlySet<string> = new Set([
  'ping',
  'sessions.list',
  'session.open',
  'draft.options',
  'dirs.list',
  'files.list',
  'file.preview',
  'settings.get',
]);
