import type { WebServerMessage } from '../types';

export interface AuthStatus {
  authenticated: boolean;
  mode: 'full' | 'readonly';
  version: string;
}

export async function fetchAuthStatus(): Promise<AuthStatus> {
  const res = await fetch('/api/auth/status', { credentials: 'same-origin' });
  if (!res.ok) { throw new Error('Unable to reach VAC Web server'); }
  return res.json() as Promise<AuthStatus>;
}

export async function loginWithToken(token: string): Promise<void> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({})) as { error?: string };
    throw new Error(body.error || 'Invalid token');
  }
}

export async function logout(): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
}

export type WsStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

export class VacWsClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private attempt = 0;
  private disposed = false;
  private readonly messageListeners = new Set<(msg: WebServerMessage) => void>();
  private readonly statusListeners = new Set<(status: WsStatus) => void>();

  onMessage(listener: (msg: WebServerMessage) => void): () => void {
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  }

  onStatus(listener: (status: WsStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  connect(): void {
    if (this.disposed) { return; }
    this.clearTimers();
    this.emitStatus(this.attempt === 0 ? 'connecting' : 'reconnecting');

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
    this.ws = ws;

    ws.addEventListener('open', () => {
      this.attempt = 0;
      this.emitStatus('open');
      this.pingTimer = window.setInterval(() => {
        this.send({ type: 'ping' });
      }, 25_000);
    });

    ws.addEventListener('message', ev => {
      try {
        const parsed = JSON.parse(String(ev.data)) as WebServerMessage;
        for (const fn of this.messageListeners) { fn(parsed); }
      } catch { /* ignore malformed */ }
    });

    ws.addEventListener('close', () => {
      this.clearTimers();
      if (this.disposed) {
        this.emitStatus('closed');
        return;
      }
      const delay = Math.min(10_000, 1000 * Math.pow(1.6, Math.min(this.attempt++, 6)));
      this.emitStatus('reconnecting');
      this.reconnectTimer = window.setTimeout(() => this.connect(), delay);
    });

    ws.addEventListener('error', () => {
      // close event handles reconnect
    });
  }

  send(payload: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) { return false; }
    this.ws.send(JSON.stringify(payload));
    return true;
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimers();
    this.ws?.close();
    this.ws = null;
    this.messageListeners.clear();
    this.statusListeners.clear();
  }

  private clearTimers(): void {
    if (this.reconnectTimer !== null) { window.clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    if (this.pingTimer !== null) { window.clearInterval(this.pingTimer); this.pingTimer = null; }
  }

  private emitStatus(status: WsStatus): void {
    for (const fn of this.statusListeners) { fn(status); }
  }
}
