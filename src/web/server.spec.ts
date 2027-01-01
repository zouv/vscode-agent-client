import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { startWebServer } from './server';

describe('Web HTTP + WebSocket server integration', () => {
  it('enforces token auth, exchanges cookie, and serves WS hello + ping', async () => {
    const home = mkdtempSync(join(tmpdir(), 'vac-web-srv-'));
    const started = await startWebServer({
      cwd: home,
      publicDir: join(home, 'public'),
      env: {
        VAC_WEB_PORT: '0',
        VAC_WEB_HOST: '127.0.0.1',
        VAC_WEB_TOKEN: 'integration-token',
        VAC_WEB_MODE: 'full',
        VAC_HOME: home,
        CLAUDE_CONFIG_DIR: join(home, 'no-claude'),
        CODEX_HOME: join(home, 'no-codex'),
      },
      silent: true,
    });
    const base = `http://127.0.0.1:${started.config.port}`;
    try {
      const health = await fetch(`${base}/api/health`).then(r => r.json()) as { ok: boolean; mode: string };
      expect(health.ok).toBe(true);
      expect(health.mode).toBe('full');

      const unauth = await fetch(`${base}/api/sessions`);
      expect(unauth.status).toBe(401);

      const badLogin = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: 'wrong' }),
      });
      expect(badLogin.status).toBe(401);

      const loginRes = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: 'integration-token' }),
      });
      expect(loginRes.status).toBe(200);
      const setCookie = loginRes.headers.get('set-cookie') ?? '';
      expect(setCookie).toContain('vac_web_session=');
      const cookieHeader = setCookie.split(';')[0];

      const authedSessions = await fetch(`${base}/api/sessions`, {
        headers: { Cookie: cookieHeader },
      });
      expect(authedSessions.status).toBe(200);
      const body = await authedSessions.json() as { agents: Array<{ name: string }> };
      expect(body.agents.map(a => a.name)).toEqual(['Claude Code', 'Codex CLI']);

      // Verify WebSocket handshake + hello + ping/pong via native Node 22 WebSocket
      const wsMessages: Array<{ type: string }> = [];
      await new Promise<void>((resolveTest, rejectTest) => {
        const ws = new WebSocket(`ws://127.0.0.1:${started.config.port}/ws?token=integration-token`);
        const timer = setTimeout(() => { ws.close(); rejectTest(new Error('WS timeout')); }, 5000);
        ws.addEventListener('message', ev => {
          const parsed = JSON.parse(String(ev.data)) as { type: string };
          wsMessages.push(parsed);
          if (parsed.type === 'hello') {
            ws.send(JSON.stringify({ type: 'ping' }));
          } else if (parsed.type === 'pong') {
            clearTimeout(timer);
            ws.close();
            resolveTest();
          }
        });
        ws.addEventListener('error', err => { clearTimeout(timer); rejectTest(err); });
      });
      expect(wsMessages.map(m => m.type)).toEqual(['hello', 'pong']);
    } finally {
      await started.close();
      rmSync(home, { recursive: true, force: true });
    }
  });
});
