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
