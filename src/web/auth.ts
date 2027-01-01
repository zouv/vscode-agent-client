import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { WebAccessMode } from './env';

export const SESSION_COOKIE_NAME = 'vac_web_session';

export class WebAuth {
  readonly token: string;
  readonly mode: WebAccessMode;
  private readonly sessions = new Set<string>();

  constructor(token: string, mode: WebAccessMode = 'full') {
    this.token = token || randomBytes(32).toString('hex');
    this.mode = mode;
  }

  verifyToken(candidate: string | undefined | null): boolean {
    if (!candidate) { return false; }
    const a = Buffer.from(this.token, 'utf8');
    const b = Buffer.from(candidate, 'utf8');
    if (a.length !== b.length) { return false; }
    return timingSafeEqual(a, b);
  }

  issueSessionCookie(): { sid: string; header: string } {
    const sid = randomBytes(32).toString('hex');
    this.sessions.add(sid);
    return {
      sid,
      header: `${SESSION_COOKIE_NAME}=${sid}; Path=/; HttpOnly; SameSite=Strict`,
    };
  }

  clearSessionCookie(sid: string | undefined): string {
    if (sid) { this.sessions.delete(sid); }
    return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;
  }

  revokeAllSessions(): void {
    this.sessions.clear();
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
    if (sid && this.sessions.has(sid)) { return true; }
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
