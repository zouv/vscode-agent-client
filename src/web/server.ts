import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';

import { readPackageVersion } from '../utils/BuildInfo';
import { flushLogs, log, logError, setLogSink } from '../utils/LogCore';
import { READONLY_ALLOWED_WS_TYPES, WebAuth } from './auth';
import { WebConfigStore } from './configStore';
import { loadWebEnv, resolveWebConfig, type WebServerConfig } from './env';
import type { WebClientMessage, WebServerMessage } from './protocol';
import { WebSessionRuntime } from './webRuntime';
import { upgradeToWebSocket, type WsConnection } from './ws';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

const MAX_BODY_BYTES = 16 * 1024 * 1024;

function sendJson(res: ServerResponse, status: number, body: unknown, extraHeaders: Record<string, string> = {}): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(payload);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) { throw new Error('Request body too large'); }
    chunks.push(buf);
  }
  if (total === 0) { return {}; }
  const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

function lanAddresses(): string[] {
  const out: string[] = [];
  const ifaces = networkInterfaces();
  for (const list of Object.values(ifaces)) {
    for (const item of list ?? []) {
      if (item.family === 'IPv4' && !item.internal) {
        out.push(item.address);
      }
    }
  }
  return out;
}

export interface StartedWebServer {
  server: Server;
  auth: WebAuth;
  runtime: WebSessionRuntime;
  config: WebServerConfig;
  close(): Promise<void>;
}

export async function startWebServer(options: {
  cwd?: string;
  publicDir?: string;
  env?: NodeJS.ProcessEnv;
  silent?: boolean;
} = {}): Promise<StartedWebServer> {
  const cwd = options.cwd ?? process.cwd();
  const mergedEnv = loadWebEnv(cwd, options.env ?? process.env);
  const config = resolveWebConfig(mergedEnv);
  if (config.vacHome) {
    mergedEnv.VAC_HOME = config.vacHome;
  }

  setLogSink({
    write: line => { if (!options.silent) { console.log(line); } },
    fileName: 'vac-web.log',
  });

  const auth = new WebAuth(config.token, config.mode);
  const configStore = new WebConfigStore(mergedEnv as NodeJS.ProcessEnv);
  const runtime = new WebSessionRuntime(configStore, {}, mergedEnv as NodeJS.ProcessEnv);
  await runtime.start();

  const publicDir = resolve(options.publicDir ?? join(cwd, 'dist', 'web', 'public'));
  const clients = new Set<WsConnection>();
  const version = readPackageVersion() || '0.0.0';

  const unsubRuntime = runtime.onMessage((msg: WebServerMessage) => {
    for (const client of clients) {
      if (client.open) { client.send(msg); }
    }
  });

  const heartbeat = setInterval(() => {
    for (const client of clients) {
      if (client.open) { client.ping(); }
    }
  }, 30_000);
  heartbeat.unref?.();

  const handleWsMessage = async (client: WsConnection, rawText: string) => {
    let msg: WebClientMessage;
    try {
      msg = JSON.parse(rawText) as WebClientMessage;
    } catch {
      client.send({ type: 'error', message: 'Invalid JSON payload' } satisfies WebServerMessage);
      return;
    }
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') { return; }

    if (!auth.canWrite() && !READONLY_ALLOWED_WS_TYPES.has(msg.type)) {
      client.send({
        type: 'error',
        requestId: 'requestId' in msg ? msg.requestId : undefined,
        message: 'Server is running in read-only mode.',
      } satisfies WebServerMessage);
      return;
    }

    const reqId = 'requestId' in msg ? msg.requestId : undefined;
    try {
      switch (msg.type) {
        case 'ping':
          client.send({ type: 'pong' } satisfies WebServerMessage);
          break;
        case 'sessions.list':
          if (msg.refresh) {
            await runtime.refreshSessions();
          } else {
            client.send({
              type: 'sessions.updated',
              sessions: runtime.getSessionList(),
              agents: runtime.getAgentChoices(),
            } satisfies WebServerMessage);
          }
          break;
        case 'session.open': {
          const opened = await runtime.openSession({
            agentName: msg.agentName,
            sessionId: msg.sessionId,
            cwd: msg.cwd,
            title: msg.title,
          });
          client.send({
            type: 'session.opened',
            session: opened.session,
            snapshot: opened.snapshot,
          } satisfies WebServerMessage);
          break;
        }
        case 'session.create': {
          const created = await runtime.createSession({
            agentName: msg.agentName,
            providerId: msg.providerId,
            cwd: msg.cwd,
            text: msg.text,
            images: msg.images,
            configValues: msg.configValues,
            subagentModel: msg.subagentModel,
          });
          client.send({
            type: 'session.opened',
            session: created.session,
            snapshot: created.snapshot,
          } satisfies WebServerMessage);
          break;
        }
        case 'prompt.send':
          await runtime.sendPrompt(msg.sessionId, msg.text, msg.images);
          break;
        case 'prompt.cancel':
          await runtime.cancelTurn(msg.sessionId);
          break;
        case 'permission.answer':
          runtime.answerPermission(msg.sessionId, msg.promptId, msg.optionId);
          break;
        case 'elicitation.submit':
          runtime.submitElicitation(msg.sessionId, msg.requestId, msg.action, msg.content);
          break;
        case 'config.set':
          await runtime.setConfigOption(msg.sessionId, msg.configId, msg.value);
          break;
        case 'subagentModel.set':
          await runtime.setSubagentModel(msg.sessionId, msg.modelId);
          break;
        case 'provider.switch':
          await runtime.switchProvider(msg.sessionId, msg.providerId, msg.modelId);
          break;
        case 'session.rewind':
          await runtime.rewindSession(msg.sessionId, msg.entryId);
          break;
        case 'session.close':
          await runtime.closeSession(msg.sessionId);
          break;
        case 'side.open': {
          const opened = await runtime.openSideSession({
            sourceSessionId: msg.sourceSessionId,
            selectedText: msg.selectedText,
          });
          client.send({
            type: 'side.opened',
            session: opened.session,
            snapshot: opened.snapshot,
            quote: opened.quote,
          } satisfies WebServerMessage);
          break;
        }
        case 'side.close':
          await runtime.closeSideSession(msg.sessionId);
          break;
        case 'draft.options':
          client.send({
            type: 'draft.options',
            requestId: msg.requestId,
            options: runtime.getDraftOptions(msg.agentName, msg.providerId),
          } satisfies WebServerMessage);
          break;
        case 'dirs.list':
          client.send({
            type: 'dirs.choices',
            choices: runtime.getDirectoryChoices(),
          } satisfies WebServerMessage);
          break;
        case 'dirs.favorite':
          configStore.setFavoriteDir(msg.path, msg.favorite);
          client.send({
            type: 'dirs.choices',
            choices: runtime.getDirectoryChoices(),
          } satisfies WebServerMessage);
          break;
        case 'dirs.pick':
          try {
            const picked = await runtime.pickNativeDirectory(msg.initialDir);
            client.send({
              type: 'dirs.picked',
              requestId: msg.requestId,
              path: picked,
              cancelled: picked === null,
            } satisfies WebServerMessage);
            if (picked) {
              client.send({
                type: 'dirs.choices',
                choices: runtime.getDirectoryChoices(),
              } satisfies WebServerMessage);
            }
          } catch (err) {
            client.send({
              type: 'dirs.picked',
              requestId: msg.requestId,
              path: null,
              error: err instanceof Error ? err.message : String(err),
            } satisfies WebServerMessage);
          }
          break;
        case 'files.list':
          try {
            const entries = await runtime.listFiles(msg.path);
            client.send({ type: 'files.listed', requestId: msg.requestId, path: msg.path, entries } satisfies WebServerMessage);
          } catch (err) {
            client.send({
              type: 'files.listed',
              requestId: msg.requestId,
              path: msg.path,
              entries: [],
              error: err instanceof Error ? err.message : String(err),
            } satisfies WebServerMessage);
          }
          break;
        case 'file.preview':
          try {
            const preview = await runtime.readFilePreview(msg.path, msg.maxBytes);
            client.send({
              type: 'file.preview',
              requestId: msg.requestId,
              path: msg.path,
              content: preview.content,
              truncated: preview.truncated,
            } satisfies WebServerMessage);
          } catch (err) {
            client.send({
              type: 'file.preview',
              requestId: msg.requestId,
              path: msg.path,
              error: err instanceof Error ? err.message : String(err),
            } satisfies WebServerMessage);
          }
          break;
        case 'settings.get':
          client.send({
            type: 'settings.data',
            settings: runtime.getSettings(auth.mode),
          } satisfies WebServerMessage);
          break;
        case 'settings.save': {
          const updated = runtime.updateSettings(msg.patch, auth.mode);
          client.send({ type: 'settings.data', settings: updated } satisfies WebServerMessage);
          break;
        }
      }
    } catch (err) {
      logError(`WS handler failed for ${msg.type}`, err);
      client.send({
        type: 'error',
        requestId: reqId,
        sessionId: 'sessionId' in msg ? msg.sessionId : undefined,
        message: err instanceof Error ? err.message : String(err),
      } satisfies WebServerMessage);
    }
  };

  const serveStatic = (urlPath: string, res: ServerResponse): void => {
    if (!existsSync(publicDir)) {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('VAC Mobile Web frontend is not built yet. Run "npm run web:build" first.');
      return;
    }
    const cleanPath = normalize(decodeURIComponent(urlPath.split('?')[0])).replace(/^(\.\.(\/|\\|$))+/, '');
    let filePath = join(publicDir, cleanPath === '/' || cleanPath === '\\' ? 'index.html' : cleanPath);
    if (!filePath.startsWith(publicDir)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
      filePath = join(publicDir, 'index.html');
    }
    if (!existsSync(filePath)) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const cache = ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable';
    res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': cache });
    res.end(readFileSync(filePath));
  };

  const server = createServer((req, res) => {
    void (async () => {
      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = reqUrl.pathname;

      // Health check (unauthenticated)
      if (pathname === '/api/health' && req.method === 'GET') {
        sendJson(res, 200, { ok: true, version, mode: auth.mode });
        return;
      }

      // Auth status
      if (pathname === '/api/auth/status' && req.method === 'GET') {
        sendJson(res, 200, { authenticated: auth.isAuthenticated(req), mode: auth.mode, version });
        return;
      }

      // Login (POST { token })
      if (pathname === '/api/auth/login' && req.method === 'POST') {
        try {
          const body = await readJsonBody(req);
          const candidate = typeof body.token === 'string' ? body.token.trim() : '';
          if (!auth.verifyToken(candidate)) {
            sendJson(res, 401, { error: 'Invalid access token.' });
            return;
          }
          const cookie = auth.issueSessionCookie();
          sendJson(res, 200, { ok: true, mode: auth.mode }, { 'Set-Cookie': cookie.header });
        } catch (err) {
          sendJson(res, 400, { error: err instanceof Error ? err.message : 'Bad request' });
        }
        return;
      }

      // Logout
      if (pathname === '/api/auth/logout' && req.method === 'POST') {
        const sid = auth.sessionIdFromRequest(req);
        sendJson(res, 200, { ok: true }, { 'Set-Cookie': auth.clearSessionCookie(sid) });
        return;
      }

      // One-click token link: /?token=xxx exchanges for HttpOnly cookie and strips query
      if (pathname === '/' && req.method === 'GET' && reqUrl.searchParams.has('token')) {
        const candidate = reqUrl.searchParams.get('token')?.trim();
        if (auth.verifyToken(candidate)) {
          const cookie = auth.issueSessionCookie();
          res.writeHead(302, { 'Set-Cookie': cookie.header, Location: '/' });
          res.end();
          return;
        }
      }

      // Protected REST snapshot endpoint (useful for quick checks & fallback)
      if (pathname.startsWith('/api/')) {
        if (!auth.isAuthenticated(req)) {
          sendJson(res, 401, { error: 'Unauthorized' });
          return;
        }
        if (pathname === '/api/sessions' && req.method === 'GET') {
          sendJson(res, 200, { sessions: runtime.getSessionList(), agents: runtime.getAgentChoices() });
          return;
        }
        if (pathname === '/api/settings' && req.method === 'GET') {
          sendJson(res, 200, runtime.getSettings(auth.mode));
          return;
        }
        sendJson(res, 404, { error: 'Not found' });
        return;
      }

      serveStatic(pathname, res);
    })().catch(err => {
      logError('HTTP handler error', err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'Internal server error' });
      }
    });
  });

  server.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (reqUrl.pathname !== '/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    if (!auth.isOriginAllowed(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    const queryToken = reqUrl.searchParams.get('token');
    if (!auth.isAuthenticated(req) && !auth.verifyToken(queryToken)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const client = upgradeToWebSocket(req, socket, head);
    if (!client) { return; }
    clients.add(client);
    client.onClose(() => clients.delete(client));
    client.onMessage(text => { void handleWsMessage(client, text); });

    client.send({
      type: 'hello',
      mode: auth.mode,
      version,
      agents: runtime.getAgentChoices(),
      defaultAgent: runtime.getDefaultAgent(),
      sessions: runtime.getSessionList(),
    } satisfies WebServerMessage);
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(config.port, config.host, () => {
      server.off('error', rejectListen);
      resolveListen();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : config.port;
  if (!options.silent) {
    log(`VAC Mobile Web Server listening on http://${config.host}:${actualPort} (mode=${auth.mode})`);
    const displayHost = config.host === '0.0.0.0' ? '127.0.0.1' : config.host;
    console.log('');
    console.log(`  VAC Mobile Web ready (${auth.mode} mode)`);
    console.log(`  Local:   http://${displayHost}:${actualPort}/?token=${auth.token}`);
    if (config.host === '0.0.0.0') {
      for (const ip of lanAddresses()) {
        console.log(`  Mobile:  http://${ip}:${actualPort}/?token=${auth.token}`);
      }
    }
    console.log(`  Token:   ${auth.token}`);
    console.log('');
  }

  let closed = false;
  const close = async () => {
    if (closed) { return; }
    closed = true;
    clearInterval(heartbeat);
    unsubRuntime();
    for (const client of Array.from(clients)) {
      client.close(1001, 'Server shutting down');
    }
    clients.clear();
    await new Promise<void>(resolveClose => server.close(() => resolveClose()));
    await runtime.dispose();
    await flushLogs();
  };

  return { server, auth, runtime, config: { ...config, port: actualPort }, close };
}

// CLI entrypoint when executed directly (`node dist/web/server.js`)
const isDirectMain = typeof require !== 'undefined' && require.main === module;
if (isDirectMain) {
  let active: StartedWebServer | undefined;
  const shutdown = () => {
    void (active ? active.close() : Promise.resolve()).finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  void startWebServer().then(started => {
    active = started;
  }).catch(err => {
    console.error('Failed to start VAC Mobile Web Server:', err);
    process.exit(1);
  });
}
