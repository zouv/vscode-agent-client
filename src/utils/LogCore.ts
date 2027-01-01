import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { FileLog } from './FileLog';
import { redactTraffic } from './LogPrivacy';

const FLUSH_INTERVAL_MS = 250;

export interface LogSink {
  write(line: string): void;
  writeTraffic?(text: string): void;
  isTrafficEnabled?(): boolean;
  fileName?: string;
}

let activeSink: LogSink | undefined;
let logFile: string | null | undefined;
let fileLog: FileLog | undefined;
let flushTimer: NodeJS.Timeout | undefined;

export function setLogSink(sink: LogSink | undefined): void {
  const prevFile = activeSink?.fileName ?? 'vac.log';
  const nextFile = sink?.fileName ?? 'vac.log';
  activeSink = sink;
  if (prevFile !== nextFile) {
    logFile = undefined;
    fileLog = undefined;
  }
}

export function logFilePath(): string | null {
  if (logFile !== undefined) { return logFile; }
  logFile = null;
  try {
    const dir = join(process.env.VAC_HOME || join(homedir(), '.vac'));
    mkdirSync(dir, { recursive: true });
    const file = join(dir, activeSink?.fileName ?? 'vac.log');
    logFile = file;
    fileLog = new FileLog(file, undefined, undefined, error => {
      activeSink?.write('VAC log write failed: ' + String(error));
    });
  } catch { /* no writable home: sink only */ }
  return logFile;
}

function enqueue(text: string): void {
  if (!logFilePath()) { return; }
  fileLog?.enqueue(text);
  if (!flushTimer) {
    flushTimer = setTimeout(() => { void flushLogs(); }, FLUSH_INTERVAL_MS);
    flushTimer.unref?.();
  }
}

export async function flushLogs(): Promise<void> {
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = undefined; }
  await fileLog?.flush();
}

export function log(message: string, ...args: unknown[]): void {
  const stamp = new Date().toISOString();
  const line = args.length > 0
    ? `[${stamp}] ${message} ${args.map(a => JSON.stringify(a)).join(' ')}`
    : `[${stamp}] ${message}`;
  activeSink?.write(line);
  enqueue(line);
}

export function logError(message: string, error?: unknown): void {
  const stamp = new Date().toISOString();
  const detail = error instanceof Error ? error.message : String(error ?? '');
  const line = `[${stamp}] ERROR: ${message} ${detail}`;
  activeSink?.write(line);
  enqueue(line);
  if (error instanceof Error && error.stack) {
    activeSink?.write(error.stack);
    enqueue(error.stack);
  }
}

export function logTraffic(direction: 'send' | 'recv', data: unknown): void {
  if (!activeSink?.isTrafficEnabled?.()) { return; }
  const arrow = direction === 'send' ? '>>> CLIENT → AGENT' : '<<< AGENT → CLIENT';
  const msg = data as Record<string, unknown> | null;
  let label = '';
  if (msg && typeof msg === 'object') {
    if ('method' in msg && 'id' in msg) {
      label = ` [REQUEST] ${msg.method}`;
    } else if ('method' in msg) {
      label = ` [NOTIFICATION] ${msg.method}`;
    } else if ('result' in msg || 'error' in msg) {
      label = ` [RESPONSE] id=${msg.id}`;
    }
  }
  const text = `[${new Date().toISOString()}] ${arrow}${label}\n${JSON.stringify(data, redactTraffic, 2)}\n`;
  activeSink.writeTraffic?.(text);
  enqueue(text);
}
