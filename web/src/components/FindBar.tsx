import { useEffect, useRef } from 'react';
import { IconArrowDown, IconArrowUp, IconClose } from './Icons';

interface FindBarProps {
  open: boolean;
  query: string;
  matchCount: number;
  activeIndex: number;
  onQueryChange: (q: string) => void;
  onStep: (delta: 1 | -1) => void;
  onClose: () => void;
}

export function FindBar({
  open,
  query,
  matchCount,
  activeIndex,
  onQueryChange,
  onStep,
  onClose,
}: FindBarProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [open]);

  if (!open) { return null; }

  return (
    <div className="find-bar">
      <input
        ref={inputRef}
        className="find-input"
        placeholder="在当前对话中搜索（Enter 下一条，Shift+Enter 上一条）…"
        value={query}
        onChange={e => onQueryChange(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          } else if (e.key === 'Enter') {
            e.preventDefault();
            onStep(e.shiftKey ? -1 : 1);
          }
        }}
      />
      <span className="find-count">
        {query.trim() ? (matchCount > 0 ? `${activeIndex + 1} / ${matchCount}` : '0 / 0') : ''}
      </span>
      <button type="button" className="icon-btn sm" disabled={matchCount === 0} title="上一条 (Shift+Enter)" onClick={() => onStep(-1)}>
        <IconArrowUp size={14} />
      </button>
      <button type="button" className="icon-btn sm" disabled={matchCount === 0} title="下一条 (Enter)" onClick={() => onStep(1)}>
        <IconArrowDown size={14} />
      </button>
      <button type="button" className="icon-btn sm" title="关闭 (Esc)" onClick={onClose}>
        <IconClose size={14} />
      </button>
    </div>
  );
}
