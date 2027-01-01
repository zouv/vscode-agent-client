import type { WebToolView } from '../types';

export function shortDir(cwd: string): string {
  if (!cwd) { return ''; }
  const normalized = cwd.replace(/[\\/]+$/, '');
  const idx = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
  return idx >= 0 ? normalized.slice(idx + 1) || normalized : normalized;
}

export function relativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) { return ''; }
  const diff = Math.max(0, Date.now() - ts);
  const sec = Math.floor(diff / 1000);
  if (sec < 45) { return '刚刚'; }
  const min = Math.floor(sec / 60);
  if (min < 60) { return `${min}m`; }
  const hour = Math.floor(min / 60);
  if (hour < 24) { return `${hour}h`; }
  const day = Math.floor(hour / 24);
  if (day < 30) { return `${day}d`; }
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function formatClock(ms?: number): string {
  if (ms === undefined || !Number.isFinite(ms) || ms <= 0) { return ''; }
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) { return `${(n / 1_000_000).toFixed(1)}M`; }
  if (n >= 1_000) { return `${(n / 1_000).toFixed(1)}k`; }
  return String(n);
}

export function formatDuration(ms?: number): string {
  if (ms === undefined || !Number.isFinite(ms)) { return ''; }
  if (ms < 1000) { return `${Math.round(ms)}ms`; }
  return `${(ms / 1000).toFixed(1)}s`;
}

export function parentDir(path: string): string | null {
  const trimmed = path.replace(/[\\/]+$/, '');
  if (!trimmed || /^[a-zA-Z]:$/.test(trimmed) || trimmed === '/') { return null; }
  const idx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  if (idx < 0) { return null; }
  if (idx === 0) { return '/'; }
  const parent = trimmed.slice(0, idx);
  return /^[a-zA-Z]:$/.test(parent) ? `${parent}\\` : parent;
}

export interface ToolBadgeInfo {
  label: string;
  tone: 'run' | 'read' | 'edit' | 'search' | 'mcp' | 'other';
  cleanTitle: string;
}

export function classifyToolBadge(tool: WebToolView | undefined, fallbackId: string): ToolBadgeInfo {
  const rawTitle = tool?.title || fallbackId;
  const kind = (tool?.kind || '').toLowerCase();
  const stripped = (prefix: string) => rawTitle.slice(prefix.length).trim() || rawTitle;

  if (/^RUN\s+/i.test(rawTitle) || kind === 'execute' || /^(bash|shell|exec_command|shell_command|terminal)\b/i.test(rawTitle)) {
    return { label: 'RUN', tone: 'run', cleanTitle: /^RUN\s+/i.test(rawTitle) ? stripped('RUN') : rawTitle };
  }
  if (/^READ\s+/i.test(rawTitle) || kind === 'read' || /^(read|view_image|read_file|cat)\b/i.test(rawTitle)) {
    return { label: 'READ', tone: 'read', cleanTitle: /^READ\s+/i.test(rawTitle) ? stripped('READ') : rawTitle };
  }
  if (/^EDIT\s+/i.test(rawTitle) || kind === 'edit' || kind === 'delete' || kind === 'move' || /^(edit|write|apply_patch|multiedit|notebookedit)\b/i.test(rawTitle)) {
    return { label: 'EDIT', tone: 'edit', cleanTitle: /^EDIT\s+/i.test(rawTitle) ? stripped('EDIT') : rawTitle };
  }
  if (kind === 'search' || kind === 'fetch' || /^(grep|glob|search|websearch|webfetch|find)\b/i.test(rawTitle)) {
    return { label: 'SEARCH', tone: 'search', cleanTitle: rawTitle };
  }
  if (/^mcp[_:]/i.test(rawTitle)) {
    return { label: 'MCP', tone: 'mcp', cleanTitle: rawTitle };
  }
  return { label: 'TOOL', tone: 'other', cleanTitle: rawTitle };
}
