import { useEffect, useMemo, useRef, useState } from 'react';
import {
  flattenSelectOptions,
  type SessionConfigOption,
  type WebImageAttachment,
  type WebSessionMeta,
} from '../types';
import { formatTokens } from '../utils/format';
import { IconClose, IconImage, IconSend, IconStop } from './Icons';

interface ComposerProps {
  session: WebSessionMeta | null;
  mode: 'full' | 'readonly';
  isDesktop: boolean;
  draftText: string;
  draftImages: WebImageAttachment[];
  onDraftTextChange: (text: string) => void;
  onDraftImagesUpdate: (updater: (prev: WebImageAttachment[]) => WebImageAttachment[]) => void;
  onSend: (text: string, images: WebImageAttachment[]) => void;
  onCancel: () => void;
  onSetConfig: (configId: string, value: string | boolean) => void;
  onSwitchProvider: (providerId?: string, modelId?: string) => void;
  onSetSubagentModel: (modelId: string | null) => void;
  onOpenUsageInfo?: () => void;
  onOpenSide?: () => void;
}

function ContextRing({ used, size, costAmount, onClick }: { used: number; size: number; costAmount?: number; onClick?: () => void }) {
  const pct = size > 0 ? Math.min(100, Math.round((used / size) * 100)) : 0;
  const r = 9;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - pct / 100);
  const stroke = pct >= 85 ? 'var(--danger)' : pct >= 65 ? 'var(--warn)' : 'var(--accent)';
  const tip = `上下文 ${formatTokens(used)} / ${formatTokens(size)} (${pct}%)${costAmount !== undefined ? ` · $${costAmount.toFixed(4)}` : ''} — 点击查看会话详情`;
  return (
    <button type="button" className="ctx-ring-btn" title={tip} onClick={onClick}>
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r={r} fill="none" stroke="var(--border)" strokeWidth="2.4" />
        <circle
          cx="12"
          cy="12"
          r={r}
          fill="none"
          stroke={stroke}
          strokeWidth="2.4"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          strokeLinecap="round"
          transform="rotate(-90 12 12)"
        />
      </svg>
      <span>{pct}%</span>
    </button>
  );
}

function shortOptionPrefix(opt: SessionConfigOption): string {
  const cat = (opt.category || opt.id || '').toLowerCase();
  if (cat.includes('model')) { return ''; }
  if (cat.includes('mode')) { return '模式'; }
  if (cat.includes('effort') || cat.includes('reason') || cat.includes('think')) { return '思考'; }
  return opt.name.length <= 6 ? opt.name : '';
}

export function Composer({
  session,
  mode,
  isDesktop,
  draftText,
  draftImages,
  onDraftTextChange,
  onDraftImagesUpdate,
  onSend,
  onCancel,
  onSetConfig,
  onSwitchProvider,
  onSetSubagentModel,
  onOpenUsageInfo,
  onOpenSide,
}: ComposerProps) {
  const [stopConfirm, setStopConfirm] = useState(false);
  const [slashForceOpen, setSlashForceOpen] = useState(false);
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [slashActiveIdx, setSlashActiveIdx] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  const [activeOption, setActiveOption] = useState<SessionConfigOption | null>(null);
  const [providerSheet, setProviderSheet] = useState(false);
  const [subagentSheet, setSubagentSheet] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const slashRef = useRef<HTMLDivElement | null>(null);
  const chipBarRef = useRef<HTMLDivElement | null>(null);

  const sessionId = session?.sessionId ?? null;

  useEffect(() => {
    setStopConfirm(false);
    setSlashForceOpen(false);
    setSlashDismissed(false);
    setSlashActiveIdx(0);
    setActiveOption(null);
    setProviderSheet(false);
    setSubagentSheet(false);
  }, [sessionId]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) { return; }
    el.style.height = 'auto';
    el.style.height = `${Math.min(180, Math.max(40, el.scrollHeight))}px`;
  }, [draftText, sessionId]);

  // Capture Escape for Composer's own sub-sheets & stop confirm so global Escape never leaks underneath
  useEffect(() => {
    const hasSubOverlay = Boolean(activeOption || providerSheet || subagentSheet || stopConfirm);
    if (!hasSubOverlay) { return; }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') { return; }
      e.stopPropagation();
      if (activeOption) { setActiveOption(null); return; }
      if (providerSheet) { setProviderSheet(false); return; }
      if (subagentSheet) { setSubagentSheet(false); return; }
      if (stopConfirm) { setStopConfirm(false); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [activeOption, providerSheet, subagentSheet, stopConfirm]);

  const commands = useMemo(() => {
    if (!session) { return []; }
    const agentCmds = session.availableCommands.filter(c => c.name.toLowerCase() !== 'side');
    if (onOpenSide && !session.ephemeral && !session.sideOf) {
      return [
        { name: 'side', description: '打开临时 Side 对话（不落盘、不入历史）' },
        ...agentCmds,
      ];
    }
    return agentCmds;
  }, [session, onOpenSide]);

  const slashSuggestions = useMemo(() => {
    if (!session || commands.length === 0) { return []; }
    if (slashForceOpen) {
      return commands.slice(0, 12);
    }
    if (slashDismissed || !draftText.startsWith('/') || draftText.includes(' ') || draftText.includes('\n')) {
      return [];
    }
    const q = draftText.slice(1).toLowerCase();
    return commands.filter(cmd => cmd.name.toLowerCase().includes(q)).slice(0, 10);
  }, [session, commands, draftText, slashForceOpen, slashDismissed]);

  useEffect(() => {
    setSlashActiveIdx(0);
  }, [slashSuggestions.length, draftText]);

  // Close slash popup when clicking outside
  useEffect(() => {
    if (slashSuggestions.length === 0) { return; }
    const onClickOutside = (e: MouseEvent) => {
      if (slashRef.current && !slashRef.current.contains(e.target as Node)) {
        setSlashForceOpen(false);
        setSlashDismissed(true);
      }
    };
    window.addEventListener('mousedown', onClickOutside);
    return () => window.removeEventListener('mousedown', onClickOutside);
  }, [slashSuggestions.length]);

  if (!session) { return null; }

  const lockedReadOnly = Boolean(session.readOnlyReason);
  const disabled = mode === 'readonly' || lockedReadOnly;
  const running = session.running;

  const closeSlashMenu = () => {
    setSlashForceOpen(false);
    setSlashDismissed(true);
  };

  const stripLeadingSlashToken = (text: string): string => {
    if (!text.startsWith('/')) { return text; }
    const nl = text.indexOf('\n');
    const firstLine = nl === -1 ? text : text.slice(0, nl);
    const rest = nl === -1 ? '' : text.slice(nl);
    const match = /^\/\S*/.exec(firstLine);
    let tail = match ? firstLine.slice(match[0].length) : firstLine;
    if (tail.startsWith(' ') || tail.startsWith('\t')) { tail = tail.slice(1); }
    return tail + rest;
  };

  const applySlashCommand = (name: string) => {
    if (name === 'side' && onOpenSide) {
      if (!slashForceOpen) {
        onDraftTextChange(stripLeadingSlashToken(draftText));
      }
      setSlashForceOpen(false);
      setSlashDismissed(true);
      onOpenSide();
      textareaRef.current?.focus();
      return;
    }
    onDraftTextChange(`/${name} `);
    setSlashForceOpen(false);
    setSlashDismissed(true);
    textareaRef.current?.focus();
  };

  const appendImageFiles = (files: Iterable<File>) => {
    if (disabled) { return; }
    const imageFiles = Array.from(files).filter(f => f.type.startsWith('image/'));
    for (const file of imageFiles) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== 'string') { return; }
        const dataUrl = reader.result;
        const nextImg: WebImageAttachment = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name || 'pasted-image.png',
          mimeType: file.type,
          dataUrl,
        };
        onDraftImagesUpdate(prev => [...prev, nextImg]);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSend = () => {
    if (disabled || running) { return; }
    if (!draftText.trim() && draftImages.length === 0) { return; }
    setSlashForceOpen(false);
    setSlashDismissed(false);
    onSend(draftText, draftImages);
    onDraftTextChange('');
    onDraftImagesUpdate(() => []);
  };

  return (
    <>
      <div className="composer-area">
        {slashSuggestions.length > 0 && (
          <div className="slash-popup" ref={slashRef}>
            <div className="slash-popup-head">
              <span>斜杠命令（↑↓ 选择，Enter 填入，Esc 关闭）</span>
              <button type="button" className="mini-link" onClick={closeSlashMenu}>关闭</button>
            </div>
            {slashSuggestions.map((cmd, idx) => (
              <button
                key={cmd.name}
                type="button"
                className={`slash-item ${idx === slashActiveIdx ? 'active' : ''}`}
                onMouseEnter={() => setSlashActiveIdx(idx)}
                onClick={() => applySlashCommand(cmd.name)}
              >
                <strong style={{ fontSize: 13 }}>/{cmd.name}</strong>
                {cmd.description && <span style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>{cmd.description}</span>}
              </button>
            ))}
          </div>
        )}

        {stopConfirm && running && (
          <div className="stop-confirm">
            <span>确认停止当前轮次？（停止后不可撤销）</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="btn sm danger"
                onClick={() => {
                  setStopConfirm(false);
                  onCancel();
                }}
              >
                确认停止
              </button>
              <button type="button" className="btn sm" onClick={() => setStopConfirm(false)}>取消</button>
            </div>
          </div>
        )}

        <div
          className={`composer-card ${dragOver ? 'drag-over' : ''} ${disabled ? 'disabled' : ''}`}
          onDragOver={e => {
            if (disabled) { return; }
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={e => {
            e.preventDefault();
            setDragOver(false);
            if (!disabled && e.dataTransfer?.files) {
              appendImageFiles(e.dataTransfer.files);
            }
          }}
        >
          {draftImages.length > 0 && (
            <div className="img-preview-row">
              {draftImages.map(img => (
                <div key={img.id} className="img-thumb">
                  <img src={img.dataUrl} alt={img.name} />
                  <button
                    type="button"
                    aria-label="移除图片"
                    onClick={() => onDraftImagesUpdate(prev => prev.filter(i => i.id !== img.id))}
                  >
                    <IconClose size={11} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <textarea
            ref={textareaRef}
            className="composer-card-input"
            rows={1}
            disabled={disabled}
            placeholder={
              lockedReadOnly
                ? '该会话正被 PC 端占用（只读模式）'
                : disabled
                  ? '只读模式（无法发送消息）'
                  : isDesktop
                    ? '输入消息、/ 调用命令（Enter 发送，Shift+Enter 换行，支持 Ctrl+V 贴图）…'
                    : '输入消息或 / 命令…'
            }
            value={draftText}
            onChange={e => {
              setSlashForceOpen(false);
              setSlashDismissed(false);
              onDraftTextChange(e.target.value);
            }}
            onPaste={e => {
              if (disabled || !e.clipboardData) { return; }
              const pastedFiles: File[] = [];
              for (const item of Array.from(e.clipboardData.items)) {
                if (item.kind === 'file' && item.type.startsWith('image/')) {
                  const file = item.getAsFile();
                  if (file) { pastedFiles.push(file); }
                }
              }
              if (pastedFiles.length > 0) {
                e.preventDefault();
                appendImageFiles(pastedFiles);
              }
            }}
            onKeyDown={e => {
              if (slashSuggestions.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setSlashActiveIdx(i => (i + 1) % slashSuggestions.length);
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSlashActiveIdx(i => (i - 1 + slashSuggestions.length) % slashSuggestions.length);
                  return;
                }
                if ((e.key === 'Enter' || e.key === 'Tab') && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  const chosen = slashSuggestions[slashActiveIdx] ?? slashSuggestions[0];
                  if (chosen) { applySlashCommand(chosen.name); }
                  return;
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  closeSlashMenu();
                  return;
                }
              }
              if (e.key === 'Escape' && running) {
                e.preventDefault();
                setStopConfirm(v => !v);
                return;
              }
              // Desktop: Enter sends, Shift+Enter newline; Mobile: Enter inserts newline, tap Send button to send
              if (isDesktop && e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                handleSend();
              }
            }}
          />

          <div className="composer-card-foot">
            <div
              className="chip-bar"
              ref={chipBarRef}
              onWheel={e => {
                if (!chipBarRef.current || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) { return; }
                if (chipBarRef.current.scrollWidth > chipBarRef.current.clientWidth) {
                  chipBarRef.current.scrollLeft += e.deltaY;
                }
              }}
            >
              {!disabled && (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    multiple
                    style={{ display: 'none' }}
                    onChange={e => {
                      if (e.target.files) { appendImageFiles(e.target.files); }
                      e.target.value = '';
                    }}
                  />
                  <button type="button" className="chip icon-chip" title="添加图片" onClick={() => fileRef.current?.click()}>
                    <IconImage size={14} />
                  </button>
                  {commands.length > 0 && (
                    <button
                      type="button"
                      className={`chip icon-chip ${slashForceOpen ? 'active' : ''}`}
                      title="斜杠命令"
                      onClick={() => {
                        setSlashDismissed(false);
                        setSlashForceOpen(v => !v);
                      }}
                    >
                      /
                    </button>
                  )}
                </>
              )}

              {session.configOptions.map(opt => {
                if (opt.type === 'boolean') {
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={disabled}
                      className={`chip ${opt.currentValue ? 'active' : ''}`}
                      onClick={() => onSetConfig(opt.id, !opt.currentValue)}
                    >
                      <span className="chip-prefix">{opt.name}</span>
                      <span>{opt.currentValue ? '开' : '关'}</span>
                    </button>
                  );
                }
                const items = flattenSelectOptions(opt.options);
                const currentLabel = items.find(i => i.value === opt.currentValue)?.name || opt.currentValue;
                const prefix = shortOptionPrefix(opt);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={disabled}
                    className="chip"
                    title={`${opt.name}: ${currentLabel}`}
                    onClick={() => setActiveOption(opt)}
                  >
                    {prefix && <span className="chip-prefix">{prefix}</span>}
                    <span>{currentLabel}</span>
                  </button>
                );
              })}

              {session.liveProviderSwitch && session.modelProviders.length > 0 && (
                <button
                  type="button"
                  disabled={disabled}
                  className={`chip ${session.providerId ? 'active' : ''}`}
                  title="切换提供商"
                  onClick={() => setProviderSheet(true)}
                >
                  <span className="chip-prefix">源</span>
                  <span>{session.providerName || '默认'}</span>
                </button>
              )}

              {session.subagentModelsSupported && (
                <button
                  type="button"
                  disabled={disabled}
                  className={`chip ${session.subagentModel ? 'active' : ''}`}
                  title="子代理模型"
                  onClick={() => setSubagentSheet(true)}
                >
                  <span className="chip-prefix">Sub</span>
                  <span>{session.subagentModel || '跟随'}</span>
                </button>
              )}
            </div>

            <div className="composer-right-actions">
              {session.usage && session.usage.size > 0 && (
                <ContextRing
                  used={session.usage.used}
                  size={session.usage.size}
                  costAmount={session.usage.costAmount}
                  onClick={onOpenUsageInfo}
                />
              )}

              {running ? (
                <button type="button" className="send-btn stop" title="停止当前轮次 (Esc)" onClick={() => setStopConfirm(true)}>
                  <IconStop size={14} />
                  <span>停止</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="send-btn"
                  disabled={disabled || (!draftText.trim() && draftImages.length === 0)}
                  onClick={handleSend}
                >
                  <IconSend size={14} />
                  <span>发送</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {activeOption && activeOption.type === 'select' && (
        <div className="sheet-backdrop" onClick={() => setActiveOption(null)}>
          <div className="sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-head">
              <h3>选择 {activeOption.name}</h3>
              <button type="button" className="icon-btn sm" onClick={() => setActiveOption(null)}><IconClose size={16} /></button>
            </div>
            <div className="sheet-body">
              {flattenSelectOptions(activeOption.options).map(item => (
                <button
                  key={item.value}
                  type="button"
                  className={`list-option ${item.value === activeOption.currentValue ? 'selected' : ''}`}
                  onClick={() => {
                    onSetConfig(activeOption.id, item.value);
                    setActiveOption(null);
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 500 }}>{item.name}</div>
                    {item.description && <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>{item.description}</div>}
                  </div>
                  <span>{item.value === activeOption.currentValue ? '✓' : ''}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {providerSheet && (
        <div className="sheet-backdrop" onClick={() => setProviderSheet(false)}>
          <div className="sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-head">
              <h3>切换提供商 ({session.baseAgentName})</h3>
              <button type="button" className="icon-btn sm" onClick={() => setProviderSheet(false)}><IconClose size={16} /></button>
            </div>
            <div className="sheet-body">
              <button
                type="button"
                className={`list-option ${!session.providerId ? 'selected' : ''}`}
                onClick={() => {
                  onSwitchProvider(undefined, undefined);
                  setProviderSheet(false);
                }}
              >
                <span>Agent 默认</span>
                <span>{!session.providerId ? '✓' : ''}</span>
              </button>
              {session.modelProviders.filter(p => p.compatible).map(p => (
                <button
                  key={p.id}
                  type="button"
                  className={`list-option ${session.providerId === p.id ? 'selected' : ''}`}
                  onClick={() => {
                    onSwitchProvider(p.id, p.models[0]?.modelId);
                    setProviderSheet(false);
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 500 }}>{p.name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>{p.models.map(m => m.modelId).join(', ') || p.apiType}</div>
                  </div>
                  <span>{session.providerId === p.id ? '✓' : ''}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {subagentSheet && (
        <div className="sheet-backdrop" onClick={() => setSubagentSheet(false)}>
          <div className="sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-head">
              <h3>子代理模型</h3>
              <button type="button" className="icon-btn sm" onClick={() => setSubagentSheet(false)}><IconClose size={16} /></button>
            </div>
            <div className="sheet-body">
              <button
                type="button"
                className={`list-option ${!session.subagentModel ? 'selected' : ''}`}
                onClick={() => {
                  onSetSubagentModel(null);
                  setSubagentSheet(false);
                }}
              >
                <span>跟随主模型</span>
                <span>{!session.subagentModel ? '✓' : ''}</span>
              </button>
              {(() => {
                const modelOpt = session.configOptions.find(o => o.type === 'select' && (o.category === 'model' || o.id === 'model'));
                const fromOpt = modelOpt && modelOpt.type === 'select'
                  ? flattenSelectOptions(modelOpt.options).map(o => ({ id: o.value, label: o.name }))
                  : [];
                const fromCustom = session.customModels.map(m => ({ id: m.modelId, label: m.name || m.modelId }));
                const seen = new Set<string>();
                const combined = [...fromOpt, ...fromCustom].filter(item => {
                  if (seen.has(item.id)) { return false; }
                  seen.add(item.id);
                  return true;
                });
                return combined.map(m => (
                  <button
                    key={m.id}
                    type="button"
                    className={`list-option ${session.subagentModel === m.id ? 'selected' : ''}`}
                    onClick={() => {
                      onSetSubagentModel(m.id);
                      setSubagentSheet(false);
                    }}
                  >
                    <span>{m.label}</span>
                    <span>{session.subagentModel === m.id ? '✓' : ''}</span>
                  </button>
                ));
              })()}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
