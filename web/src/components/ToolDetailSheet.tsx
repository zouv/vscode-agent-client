import type { WebToolView } from '../types';
import { formatDuration } from '../utils/format';

interface ToolDetailSheetProps {
  tool: WebToolView | null;
  filePreview: { path: string; content?: string; truncated?: boolean; error?: string; loading?: boolean } | null;
  onCloseTool: () => void;
  onCloseFile: () => void;
  onPreviewFile: (path: string) => void;
}

function safeJson(val: unknown): string {
  if (typeof val === 'string') { return val; }
  try { return JSON.stringify(val, null, 2); } catch { return String(val); }
}

export function ToolDetailSheet({
  tool,
  filePreview,
  onCloseTool,
  onCloseFile,
  onPreviewFile,
}: ToolDetailSheetProps) {
  if (filePreview) {
    return (
      <div className="sheet-backdrop" onClick={onCloseFile}>
        <div className="sheet full" onClick={e => e.stopPropagation()}>
          <div className="sheet-head">
            <h3>{filePreview.path}</h3>
            <button type="button" className="btn sm" onClick={onCloseFile}>关闭</button>
          </div>
          <div className="sheet-body" style={{ display: 'flex', flexDirection: 'column' }}>
            {filePreview.loading && <div className="notice-line">正在读取文件…</div>}
            {filePreview.error && <div className="notice-line error">{filePreview.error}</div>}
            {filePreview.truncated && (
              <div className="notice-line">文件较大，已仅展示前 256 KB</div>
            )}
            {filePreview.content !== undefined && (
              <pre className="code-viewer">{filePreview.content}</pre>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!tool) { return null; }

  return (
    <div className="sheet-backdrop" onClick={onCloseTool}>
      <div className="sheet full" onClick={e => e.stopPropagation()}>
        <div className="sheet-head">
          <h3>{tool.title}</h3>
          <button type="button" className="btn sm" onClick={onCloseTool}>关闭</button>
        </div>
        <div className="sheet-body">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 12, color: 'var(--text-dim)' }}>
            {tool.status && <span className="tag">状态: {tool.status}</span>}
            {tool.kind && <span className="tag">类型: {tool.kind}</span>}
            {tool.elapsedMs !== undefined && <span className="tag">耗时: {formatDuration(tool.elapsedMs)}</span>}
          </div>

          {tool.description && (
            <div style={{ fontSize: 13, color: 'var(--text-dim)' }}>{tool.description}</div>
          )}

          {tool.locations.length > 0 && (
            <div className="field">
              <label>关联文件（点击只读预览）</label>
              {tool.locations.map((loc, idx) => (
                <button
                  key={idx}
                  type="button"
                  className="list-option"
                  onClick={() => onPreviewFile(loc.path)}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 13 }}>
                    {loc.path}{loc.line ? `:${loc.line}` : ''}
                  </span>
                  <span>▸</span>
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
                      <pre className="code-viewer" style={{ maxHeight: 280 }}>
                        {typeof item.oldText === 'string' ? `--- old\n${item.oldText}\n` : ''}
                        {typeof item.newText === 'string' ? `+++ new\n${item.newText}` : ''}
                      </pre>
                    </div>
                  );
                }
                const inner = item.content as { text?: string } | undefined;
                const text = typeof inner?.text === 'string' ? inner.text : safeJson(item);
                return (
                  <pre key={idx} className="code-viewer" style={{ maxHeight: 280 }}>
                    {text}
                  </pre>
                );
              })}
            </div>
          )}

          {tool.rawInput !== undefined && (
            <div className="field">
              <label>输入参数</label>
              <pre className="code-viewer" style={{ maxHeight: 200 }}>{safeJson(tool.rawInput)}</pre>
            </div>
          )}

          {tool.rawOutput !== undefined && (
            <div className="field">
              <label>原始输出</label>
              <pre className="code-viewer" style={{ maxHeight: 240 }}>{safeJson(tool.rawOutput)}</pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
