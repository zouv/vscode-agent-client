import type { WebToolView } from '../types';
import { formatDuration, shortDir } from '../utils/format';
import { IconFile } from './Icons';

interface ToolDetailContentProps {
  tool: WebToolView;
  compact?: boolean;
  onPreviewFile: (path: string) => void;
}

function safeJson(val: unknown): string {
  if (typeof val === 'string') { return val; }
  try { return JSON.stringify(val, null, 2); } catch { return String(val); }
}

/** Shared body for both desktop RightPane Details cards and mobile ToolDetailSheet. */
export function ToolDetailContent({ tool, compact, onPreviewFile }: ToolDetailContentProps) {
  const preClass = compact ? 'code-viewer detail-pre' : 'code-viewer';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 9 : 12 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, fontSize: 11.5 }}>
        {tool.status && <span className="tag">{tool.status}</span>}
        {tool.kind && <span className="tag">{tool.kind}</span>}
        {tool.elapsedMs !== undefined && <span className="tag">{formatDuration(tool.elapsedMs)}</span>}
      </div>

      {tool.description && (
        <div style={{ fontSize: 12.5, color: 'var(--text-dim)' }}>{tool.description}</div>
      )}

      {tool.locations.length > 0 && (
        <div className="field">
          <label>关联文件（点击只读预览）</label>
          {tool.locations.map((loc, idx) => (
            <button
              key={idx}
              type="button"
              className="file-link-row"
              onClick={() => onPreviewFile(loc.path)}
              title={loc.path}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 500 }}>
                <IconFile size={13} />
                <span>{shortDir(loc.path)}{loc.line ? `:${loc.line}` : ''}</span>
              </span>
              <span className="file-link-sub">{loc.path}</span>
            </button>
          ))}
        </div>
      )}

      {tool.content.length > 0 && (
        <div className="field">
          <label>输出内容</label>
          {tool.content.map((item, idx) => {
            if (item.type === 'diff') {
              return (
                <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {typeof item.path === 'string' && (
                    <button type="button" className="mini-link" onClick={() => onPreviewFile(String(item.path))}>
                      {String(item.path)}
                    </button>
                  )}
                  <pre className={preClass} style={compact ? undefined : { maxHeight: 280 }}>
                    {typeof item.oldText === 'string' ? `--- old\n${item.oldText}\n` : ''}
                    {typeof item.newText === 'string' ? `+++ new\n${item.newText}` : ''}
                  </pre>
                </div>
              );
            }
            const inner = item.content as { text?: string } | undefined;
            const text = typeof inner?.text === 'string' ? inner.text : safeJson(item);
            return (
              <pre key={idx} className={preClass} style={compact ? undefined : { maxHeight: 280 }}>
                {text}
              </pre>
            );
          })}
        </div>
      )}

      {tool.rawInput !== undefined && (
        <div className="field">
          <label>输入参数</label>
          <pre className={preClass} style={compact ? undefined : { maxHeight: 220 }}>{safeJson(tool.rawInput)}</pre>
        </div>
      )}

      {tool.rawOutput !== undefined && (
        <div className="field">
          <label>原始输出</label>
          <pre className={preClass} style={compact ? undefined : { maxHeight: 260 }}>{safeJson(tool.rawOutput)}</pre>
        </div>
      )}
    </div>
  );
}
