import { useMemo, useRef, useState } from 'react';
import {
  flattenSelectOptions,
  type SessionConfigOption,
  type WebImageAttachment,
  type WebSessionMeta,
} from '../types';

interface ComposerProps {
  session: WebSessionMeta | null;
  mode: 'full' | 'readonly';
  draftText: string;
  onDraftTextChange: (text: string) => void;
  onSend: (text: string, images: WebImageAttachment[]) => void;
  onCancel: () => void;
  onSetConfig: (configId: string, value: string | boolean) => void;
  onSwitchProvider: (providerId?: string, modelId?: string) => void;
  onSetSubagentModel: (modelId: string | null) => void;
}

export function Composer({
  session,
  mode,
  draftText,
  onDraftTextChange,
  onSend,
  onCancel,
  onSetConfig,
  onSwitchProvider,
  onSetSubagentModel,
}: ComposerProps) {
  const [images, setImages] = useState<WebImageAttachment[]>([]);
  const [stopConfirm, setStopConfirm] = useState(false);
  const [activeOption, setActiveOption] = useState<SessionConfigOption | null>(null);
  const [providerSheet, setProviderSheet] = useState(false);
  const [subagentSheet, setSubagentSheet] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const slashSuggestions = useMemo(() => {
    if (!session || !draftText.startsWith('/') || draftText.includes(' ') || draftText.includes('\n')) {
      return [];
    }
    const q = draftText.slice(1).toLowerCase();
    return session.availableCommands.filter(cmd => cmd.name.toLowerCase().includes(q)).slice(0, 8);
  }, [session, draftText]);

  if (!session) { return null; }

  const lockedReadOnly = Boolean(session.readOnlyReason);
  const disabled = mode === 'readonly' || lockedReadOnly;
  const running = session.running;

  const handleSend = () => {
    if (disabled || running) { return; }
    if (!draftText.trim() && images.length === 0) { return; }
    onSend(draftText, images);
    onDraftTextChange('');
    setImages([]);
  };

  const handleFiles = (files: FileList | null) => {
    if (!files) { return; }
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) { continue; }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== 'string') { return; }
        setImages(prev => [
          ...prev,
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            name: file.name,
            mimeType: file.type,
            dataUrl: reader.result as string,
          },
        ]);
      };
      reader.readAsDataURL(file);
    }
  };

  return (
    <>
      <div className="composer-area">
        {slashSuggestions.length > 0 && (
          <div className="slash-popup">
            {slashSuggestions.map(cmd => (
              <button
                key={cmd.name}
                type="button"
                className="slash-item"
                onClick={() => onDraftTextChange(`/${cmd.name} `)}
              >
                <strong style={{ fontSize: 13 }}>/{cmd.name}</strong>
                {cmd.description && <span style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>{cmd.description}</span>}
              </button>
            ))}
          </div>
        )}

        {stopConfirm && running && (
          <div className="stop-confirm">
            <span>确认停止当前轮次？</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="btn sm danger"
                onClick={() => {
                  setStopConfirm(false);
                  onCancel();
                }}
              >
                停止
              </button>
              <button type="button" className="btn sm" onClick={() => setStopConfirm(false)}>取消</button>
            </div>
          </div>
        )}

        {images.length > 0 && (
          <div className="img-preview-row">
            {images.map(img => (
              <div key={img.id} className="img-thumb">
                <img src={img.dataUrl} alt={img.name} />
                <button type="button" onClick={() => setImages(prev => prev.filter(i => i.id !== img.id))}>×</button>
              </div>
            ))}
          </div>
        )}

        <div className="chip-bar">
          {!disabled && (
            <>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                style={{ display: 'none' }}
                onChange={e => {
                  handleFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <button type="button" className="chip" onClick={() => fileRef.current?.click()}>
                + 图片
              </button>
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
                  {opt.name}: {opt.currentValue ? '开' : '关'}
                </button>
              );
            }
            const items = flattenSelectOptions(opt.options);
            const currentLabel = items.find(i => i.value === opt.currentValue)?.name || opt.currentValue;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={disabled}
                className="chip"
                onClick={() => setActiveOption(opt)}
              >
                {opt.name}: {currentLabel}
              </button>
            );
          })}

          {session.liveProviderSwitch && session.modelProviders.length > 0 && (
            <button
              type="button"
              disabled={disabled}
              className={`chip ${session.providerId ? 'active' : ''}`}
              onClick={() => setProviderSheet(true)}
            >
              提供商: {session.providerName || '默认'}
            </button>
          )}

          {session.subagentModelsSupported && (
            <button
              type="button"
              disabled={disabled}
              className={`chip ${session.subagentModel ? 'active' : ''}`}
              onClick={() => setSubagentSheet(true)}
            >
              子代理: {session.subagentModel || '跟随主模型'}
            </button>
          )}
        </div>

        <div className="composer-row">
          <textarea
            className="composer-input"
            rows={1}
            disabled={disabled}
            placeholder={lockedReadOnly ? '该会话正被 PC 端占用（只读模式）' : disabled ? '只读模式（无法发送消息）' : '输入消息，或 / 调用命令…'}
            value={draftText}
            onChange={e => onDraftTextChange(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                handleSend();
              }
            }}
          />
          {running ? (
            <button type="button" className="send-btn stop" onClick={() => setStopConfirm(true)}>
              停止
            </button>
          ) : (
            <button
              type="button"
              className="send-btn"
              disabled={disabled || (!draftText.trim() && images.length === 0)}
              onClick={handleSend}
            >
              发送
            </button>
          )}
        </div>
      </div>

      {/* Config option selector sheet */}
      {activeOption && activeOption.type === 'select' && (
        <div className="sheet-backdrop" onClick={() => setActiveOption(null)}>
          <div className="sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-head">
              <h3>选择 {activeOption.name}</h3>
              <button type="button" className="btn sm" onClick={() => setActiveOption(null)}>关闭</button>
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

      {/* Provider switch sheet (Claude live switch) */}
      {providerSheet && (
        <div className="sheet-backdrop" onClick={() => setProviderSheet(false)}>
          <div className="sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-head">
              <h3>切换提供商 ({session.baseAgentName})</h3>
              <button type="button" className="btn sm" onClick={() => setProviderSheet(false)}>关闭</button>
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

      {/* Sub-agent model sheet (Claude) */}
      {subagentSheet && (
        <div className="sheet-backdrop" onClick={() => setSubagentSheet(false)}>
          <div className="sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-head">
              <h3>子代理模型</h3>
              <button type="button" className="btn sm" onClick={() => setSubagentSheet(false)}>关闭</button>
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
