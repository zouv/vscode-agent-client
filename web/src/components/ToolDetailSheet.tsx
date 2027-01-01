import type { DetailItem } from '../types';
import { copyToClipboard } from '../utils/clipboard';
import { parentDir, shortDir } from '../utils/format';
import { IconClose, IconCopy } from './Icons';
import { ToolDetailContent } from './ToolDetailContent';

interface ToolDetailSheetProps {
  detail: DetailItem | null;
  filePreview: { path: string; content?: string; truncated?: boolean; error?: string; loading?: boolean } | null;
  onCloseDetail: () => void;
  onCloseFile: () => void;
  onPreviewFile: (path: string) => void;
  onNotify?: (msg: string) => void;
}

export function ToolDetailSheet({
  detail,
  filePreview,
  onCloseDetail,
  onCloseFile,
  onPreviewFile,
  onNotify,
}: ToolDetailSheetProps) {
  if (filePreview) {
    const fileName = shortDir(filePreview.path) || filePreview.path;
    const dirName = parentDir(filePreview.path) || '';
    return (
      <div className="sheet-backdrop top-layer" onClick={onCloseFile}>
        <div className="sheet full" onClick={e => e.stopPropagation()}>
          <div className="sheet-head">
            <div style={{ minWidth: 0, flex: 1 }}>
              <h3 title={filePreview.path}>{fileName}</h3>
              {dirName && (
                <div className="sheet-sub" title={filePreview.path}>{dirName}</div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
              <button
                type="button"
                className="icon-btn sm"
                title="复制路径"
                onClick={() => {
                  void copyToClipboard(filePreview.path).then(ok => {
                    if (ok) { onNotify?.('已复制文件路径'); }
                  });
                }}
              >
                <IconCopy size={15} />
              </button>
              <button type="button" className="icon-btn sm" title="关闭 (Esc)" onClick={onCloseFile}>
                <IconClose size={16} />
              </button>
            </div>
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

  if (!detail) { return null; }

  const title = detail.kind === 'tool' ? detail.tool.title : detail.title;

  return (
    <div className="sheet-backdrop" onClick={onCloseDetail}>
      <div className="sheet full" onClick={e => e.stopPropagation()}>
        <div className="sheet-head">
          <h3 title={title}>{title}</h3>
          <button type="button" className="icon-btn sm" title="关闭 (Esc)" onClick={onCloseDetail}>
            <IconClose size={16} />
          </button>
        </div>
        <div className="sheet-body">
          {detail.kind === 'tool' ? (
            <ToolDetailContent tool={detail.tool} onPreviewFile={onPreviewFile} />
          ) : (
            <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 13.5 }}>
              {detail.text}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
