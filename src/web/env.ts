import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type WebAccessMode = 'full' | 'readonly';

export interface WebServerConfig {
  port: number;
  host: string;
  token: string;
  mode: WebAccessMode;
  vacHome?: string;
}

export const DEFAULT_WEB_PORT = 18619;
export const DEFAULT_WEB_HOST = '127.0.0.1';

/** Parse standard KEY=VALUE lines from a `.env` file without mutating process.env. */
export function parseDotEnv(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) { continue; }
    const normalized = line.startsWith('export ') ? line.slice(7).trim() : line;
    const eq = normalized.indexOf('=');
    if (eq <= 0) { continue; }
    const key = normalized.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) { continue; }
    let value = normalized.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith('\'') && value.endsWith('\''))) {
      const quote = value[0];
      value = value.slice(1, -1);
      if (quote === '"') {
        value = value
          .replace(/\\n/g, '\n')
          .replace(/\\r/g, '\r')
          .replace(/\\t/g, '\t')
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, '\\');
      }
    } else {
      const hash = value.indexOf(' #');
      if (hash >= 0) { value = value.slice(0, hash).trim(); }
    }
    result[key] = value;
  }
  return result;
}

/** Load `.env` from `cwd` (if present) and merge with `baseEnv` (explicit env wins). */
export function loadWebEnv(
  cwd: string = process.cwd(),
  baseEnv: NodeJS.ProcessEnv = process.env,
): Record<string, string | undefined> {
  const envPath = join(cwd, '.env');
  const fromFile = existsSync(envPath) ? parseDotEnv(readFileSync(envPath, 'utf8')) : {};
  const merged: Record<string, string | undefined> = { ...fromFile };
  for (const [key, value] of Object.entries(baseEnv)) {
    if (value !== undefined) { merged[key] = value; }
  }
  return merged;
}

export function resolveWebConfig(env: Record<string, string | undefined>): WebServerConfig {
  const rawPort = (env.VAC_WEB_PORT ?? '').trim();
  const parsedPort = rawPort ? Number.parseInt(rawPort, 10) : DEFAULT_WEB_PORT;
  const port = Number.isInteger(parsedPort) && parsedPort >= 0 && parsedPort <= 65535
    ? parsedPort
    : DEFAULT_WEB_PORT;
  const host = (env.VAC_WEB_HOST ?? '').trim() || DEFAULT_WEB_HOST;
  const token = (env.VAC_WEB_TOKEN ?? '').trim();
  const rawMode = (env.VAC_WEB_MODE ?? '').trim().toLowerCase();
  const mode: WebAccessMode = rawMode === 'readonly' ? 'readonly' : 'full';
  const vacHome = (env.VAC_HOME ?? '').trim() || undefined;
  return { port, host, token, mode, vacHome };
}
