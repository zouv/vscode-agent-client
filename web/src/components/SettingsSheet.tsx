import { useEffect, useState } from 'react';
import type { CustomModel, ModelProvider, WebSettingsPayload } from '../types';
import { IconArrowDown, IconArrowUp, IconClose } from './Icons';

export type ThemeChoice = 'system' | 'dark' | 'light';
type SettingsTab = 'general' | 'models' | 'providers' | 'codex';

interface SettingsSheetProps {
  open: boolean;
  settings: WebSettingsPayload | null;
  theme: ThemeChoice;
  onThemeChange: (theme: ThemeChoice) => void;
  onClose: () => void;
  onSave: (patch: Partial<Omit<WebSettingsPayload, 'mode' | 'configPath'>>) => void;
}

interface ProviderDraft {
  id: string;
  name: string;
  apiType: 'anthropic' | 'openai';
  baseUrl: string;
  apiKey: string;
  modelsText: string;
}

const EMPTY_PROVIDER: ProviderDraft = {
  id: '',
  name: '',
  apiType: 'anthropic',
  baseUrl: '',
  apiKey: '',
  modelsText: '',
};

export function SettingsSheet({
  open,
  settings,
  theme,
  onThemeChange,
  onClose,
  onSave,
}: SettingsSheetProps) {
  const [tab, setTab] = useState<SettingsTab>('general');
  const [defaultAgent, setDefaultAgent] = useState('');
  const [autoApprove, setAutoApprove] = useState<'ask' | 'allowAll'>('ask');
  const [defaultCwd, setDefaultCwd] = useState('');
  const [titleModel, setTitleModel] = useState('');
  const [titleCharsText, setTitleCharsText] = useState('4000');
  const [customModels, setCustomModels] = useState<CustomModel[]>([]);
  const [providers, setProviders] = useState<ModelProvider[]>([]);
  const [newModelId, setNewModelId] = useState('');
  const [newModelName, setNewModelName] = useState('');
  const [provDraft, setProvDraft] = useState<ProviderDraft>(EMPTY_PROVIDER);
  const [provError, setProvError] = useState('');
  const [editingProvIdx, setEditingProvIdx] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const [closeConfirm, setCloseConfirm] = useState(false);
  const [savedTip, setSavedTip] = useState(false);

  useEffect(() => {
    if (!open || !settings) { return; }
    setDefaultAgent(settings.defaultAgent || '');
    setAutoApprove(settings.autoApprovePermissions);
    setDefaultCwd(settings.defaultWorkingDirectory || '');
    setTitleModel(settings.sessionTitleModel || '');
    setTitleCharsText(String(settings.sessionTitleSourceMaxChars || 4000));
    setCustomModels(settings.customModels || []);
    setProviders(settings.modelProviders || []);
    setProvDraft(EMPTY_PROVIDER);
    setProvError('');
    setEditingProvIdx(null);
    setDirty(false);
    setCloseConfirm(false);
    setSavedTip(false);
  }, [open, settings]);

  if (!open) { return null; }

  if (!settings) {
    return (
      <div className="sheet-backdrop" onClick={onClose}>
        <div className="sheet" onClick={e => e.stopPropagation()}>
          <div className="sheet-head">
            <h3>设置</h3>
            <button type="button" className="icon-btn sm" onClick={onClose}><IconClose size={16} /></button>
          </div>
          <div className="sheet-body">
            <div className="notice-line" style={{ padding: '24px 0' }}>正在加载 ~/.vac/config.json…</div>
          </div>
        </div>
      </div>
    );
  }

  const readonly = settings.mode === 'readonly';
  const agentNames = Object.keys(settings.agents);

  const requestClose = () => {
    if (dirty && !readonly && !closeConfirm) {
      setCloseConfirm(true);
      return;
    }
    onClose();
  };

  const handleSave = () => {
    const parsedChars = Number.parseInt(titleCharsText.trim(), 10);
    const safeChars = Number.isFinite(parsedChars) ? Math.max(100, Math.min(20_000, parsedChars)) : 4000;
    setTitleCharsText(String(safeChars));
    onSave({
      defaultAgent,
      autoApprovePermissions: autoApprove,
      defaultWorkingDirectory: defaultCwd,
      sessionTitleModel: titleModel,
      sessionTitleSourceMaxChars: safeChars,
      customModels,
      modelProviders: providers,
    });
    setDirty(false);
    setCloseConfirm(false);
    setSavedTip(true);
    window.setTimeout(() => setSavedTip(false), 1800);
  };

  const addModel = () => {
    const id = newModelId.trim();
    if (!id) { return; }
    setCustomModels(prev => [...prev, { modelId: id, ...(newModelName.trim() ? { name: newModelName.trim() } : {}) }]);
    setNewModelId('');
    setNewModelName('');
    setDirty(true);
  };

  const moveModel = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= customModels.length) { return; }
    setCustomModels(prev => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
    setDirty(true);
  };

  const startEditProvider = (idx: number) => {
    const p = providers[idx];
    if (!p) { return; }
    setEditingProvIdx(idx);
    setProvError('');
    setProvDraft({
      id: p.id,
      name: p.name,
      apiType: p.apiType,
      baseUrl: p.baseUrl,
      apiKey: p.apiKey || '',
      modelsText: p.models.map(m => m.modelId).join(', '),
    });
  };

  const deleteProvider = (idx: number) => {
    if (editingProvIdx === idx) {
      setEditingProvIdx(null);
      setProvDraft(EMPTY_PROVIDER);
      setProvError('');
    } else if (editingProvIdx !== null && editingProvIdx > idx) {
      setEditingProvIdx(editingProvIdx - 1);
    }
    setProviders(prev => prev.filter((_, i) => i !== idx));
    setDirty(true);
  };

  const commitProvider = () => {
    const id = provDraft.id.trim();
    const baseUrl = provDraft.baseUrl.trim();
    if (!id) { setProvError('请填写提供商 ID'); return; }
    if (!baseUrl) { setProvError('请填写 Base URL'); return; }
    setProvError('');
    const models = provDraft.modelsText
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .map(modelId => ({ modelId }));
    const item: ModelProvider = {
      id,
      name: provDraft.name.trim() || id,
      apiType: provDraft.apiType,
      baseUrl,
      ...(provDraft.apiKey.trim() ? { apiKey: provDraft.apiKey.trim() } : {}),
      models,
    };
    setProviders(prev => {
      if (editingProvIdx !== null && editingProvIdx >= 0 && editingProvIdx < prev.length) {
        return prev.map((p, i) => (i === editingProvIdx ? item : p));
      }
      return [...prev, item];
    });
    setProvDraft(EMPTY_PROVIDER);
    setEditingProvIdx(null);
    setDirty(true);
  };

  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: 'general', label: '常规与主题' },
    { id: 'models', label: `自定义模型 (${customModels.length})` },
    { id: 'providers', label: `提供商 (${providers.length})` },
    { id: 'codex', label: 'Codex 标题' },
  ];

  return (
    <div className="sheet-backdrop" onClick={requestClose}>
      <div className="sheet full settings-modal" onClick={e => e.stopPropagation()}>
        <div className="sheet-head">
          <div style={{ minWidth: 0 }}>
            <h3>设置（复用 VAC 配置）</h3>
            <div className="sheet-sub" title={settings.configPath}>
              {settings.configPath} {readonly ? '（只读模式）' : ''}
            </div>
          </div>
          <button type="button" className="icon-btn sm" title="关闭 (Esc)" onClick={requestClose}>
            <IconClose size={16} />
          </button>
        </div>

        {closeConfirm && (
          <div className="status-banner warn">
            <span>有未保存的设置更改，是否放弃并关闭？</span>
            <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
              <button type="button" className="btn sm primary" onClick={handleSave}>先保存</button>
              <button type="button" className="btn sm danger" onClick={onClose}>放弃更改</button>
            </div>
          </div>
        )}

        <div className="settings-layout">
          <nav className="settings-nav">
            {tabs.map(item => (
              <button
                key={item.id}
                type="button"
                className={`settings-nav-btn ${tab === item.id ? 'active' : ''}`}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="sheet-body settings-content">
            {tab === 'general' && (
              <>
                <div className="field">
                  <label>界面主题</label>
                  <div className="seg-row">
                    {(['system', 'dark', 'light'] as ThemeChoice[]).map(t => (
                      <button
                        key={t}
                        type="button"
                        className={`seg-btn ${theme === t ? 'active' : ''}`}
                        onClick={() => onThemeChange(t)}
                      >
                        {t === 'system' ? '跟随系统' : t === 'dark' ? '深色' : '浅色'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="field">
                  <label>默认 Agent (vac.defaultAgent)</label>
                  <select className="select" disabled={readonly} value={defaultAgent} onChange={e => { setDefaultAgent(e.target.value); setDirty(true); }}>
                    <option value="">自动（首项）</option>
                    {agentNames.map(name => <option key={name} value={name}>{name}</option>)}
                  </select>
                </div>

                <div className="field">
                  <label>权限审批策略 (vac.autoApprovePermissions)</label>
                  <select className="select" disabled={readonly} value={autoApprove} onChange={e => { setAutoApprove(e.target.value === 'allowAll' ? 'allowAll' : 'ask'); setDirty(true); }}>
                    <option value="ask">每次询问 (ask)</option>
                    <option value="allowAll">全部自动批准 (allowAll)</option>
                  </select>
                </div>

                <div className="field">
                  <label>默认工作目录 (vac.defaultWorkingDirectory)</label>
                  <input className="input" disabled={readonly} value={defaultCwd} onChange={e => { setDefaultCwd(e.target.value); setDirty(true); }} placeholder="留空则使用最近目录 / 用户主目录" />
                </div>
              </>
            )}

            {tab === 'models' && (
              <div className="field">
                <label>自定义模型列表 (vac.customModels) — 支持调序</label>
                {customModels.length === 0 && (
                  <div className="notice-line" style={{ padding: '12px 0' }}>尚未配置自定义模型</div>
                )}
                {customModels.map((m, idx) => (
                  <div key={`${m.modelId}-${idx}`} className="list-option">
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 500 }}>{m.name || m.modelId}</div>
                      {m.name && <div style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>{m.modelId}</div>}
                    </div>
                    {!readonly && (
                      <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                        <button type="button" className="icon-btn xs" disabled={idx === 0} title="上移" onClick={() => moveModel(idx, -1)}>
                          <IconArrowUp size={13} />
                        </button>
                        <button type="button" className="icon-btn xs" disabled={idx === customModels.length - 1} title="下移" onClick={() => moveModel(idx, 1)}>
                          <IconArrowDown size={13} />
                        </button>
                        <button type="button" className="btn sm danger" onClick={() => { setCustomModels(prev => prev.filter((_, i) => i !== idx)); setDirty(true); }}>
                          删除
                        </button>
                      </div>
                    )}
                  </div>
                ))}
                {!readonly && (
                  <div className="add-model-form">
                    <input className="input" placeholder="modelId（必填）" value={newModelId} onChange={e => setNewModelId(e.target.value)} />
                    <input className="input" placeholder="显示名（可选）" value={newModelName} onChange={e => setNewModelName(e.target.value)} />
                    <button type="button" className="btn sm primary" disabled={!newModelId.trim()} onClick={addModel}>添加模型</button>
                  </div>
                )}
              </div>
            )}

            {tab === 'providers' && (
              <div className="field">
                <label>模型提供商分组 (vac.modelProviders)</label>
                {providers.map((p, idx) => (
                  <div key={`${p.id}-${p.apiType}-${idx}`} className={`list-option ${editingProvIdx === idx ? 'selected' : ''}`}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 500 }}>{p.name} ({p.apiType})</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-dim)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {p.baseUrl} · {p.models.map(m => m.modelId).join(', ') || '无自定义模型'}
                      </div>
                    </div>
                    {!readonly && (
                      <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                        <button type="button" className="btn sm" onClick={() => startEditProvider(idx)}>编辑</button>
                        <button type="button" className="btn sm danger" onClick={() => deleteProvider(idx)}>删除</button>
                      </div>
                    )}
                  </div>
                ))}
                {!readonly && (
                  <div className="compact-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5 }}>
                      <strong>{editingProvIdx !== null ? '编辑提供商' : '新增提供商'}</strong>
                      {editingProvIdx !== null && (
                        <button type="button" className="mini-link" onClick={() => { setEditingProvIdx(null); setProvDraft(EMPTY_PROVIDER); setProvError(''); }}>
                          取消编辑
                        </button>
                      )}
                    </div>
                    <div className="prov-row-2">
                      <input className="input" placeholder="id（如 gateway）" value={provDraft.id} onChange={e => setProvDraft(p => ({ ...p, id: e.target.value }))} />
                      <select className="select" value={provDraft.apiType} onChange={e => setProvDraft(p => ({ ...p, apiType: e.target.value === 'openai' ? 'openai' : 'anthropic' }))}>
                        <option value="anthropic">anthropic (Claude)</option>
                        <option value="openai">openai (Codex)</option>
                      </select>
                    </div>
                    <input className="input" placeholder="名称" value={provDraft.name} onChange={e => setProvDraft(p => ({ ...p, name: e.target.value }))} />
                    <input className="input" placeholder="Base URL（https://...）" value={provDraft.baseUrl} onChange={e => setProvDraft(p => ({ ...p, baseUrl: e.target.value }))} />
                    <input className="input" type="password" placeholder="API Key（可选，存 0600 文件）" value={provDraft.apiKey} onChange={e => setProvDraft(p => ({ ...p, apiKey: e.target.value }))} />
                    <input className="input" placeholder="模型 ID（逗号分隔）" value={provDraft.modelsText} onChange={e => setProvDraft(p => ({ ...p, modelsText: e.target.value }))} />
                    {provError && <div className="notice-line error">{provError}</div>}
                    <button type="button" className="btn sm primary" onClick={commitProvider}>
                      {editingProvIdx !== null ? '更新提供商' : '添加提供商'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {tab === 'codex' && (
              <>
                <div className="field">
                  <label>Codex 标题生成模型 (vac.sessionTitleModel)</label>
                  <input className="input" disabled={readonly} value={titleModel} onChange={e => { setTitleModel(e.target.value); setDirty(true); }} placeholder="留空 = 适配器默认" />
                </div>

                <div className="field">
                  <label>Codex 标题输入字符上限 (vac.sessionTitleSourceMaxChars, 100–20000)</label>
                  <input
                    className="input"
                    type="number"
                    disabled={readonly}
                    value={titleCharsText}
                    onChange={e => { setTitleCharsText(e.target.value); setDirty(true); }}
                    onBlur={() => {
                      const n = Number.parseInt(titleCharsText.trim(), 10);
                      setTitleCharsText(String(Number.isFinite(n) ? Math.max(100, Math.min(20_000, n)) : 4000));
                    }}
                  />
                </div>

                <div className="notice-line" style={{ textAlign: 'left', padding: 0 }}>
                  注：该项仅对 Codex 适配器生效；Claude Code CLI 由适配器自身生成标题。
                </div>
              </>
            )}
          </div>
        </div>

        {!readonly && (
          <div className="settings-foot">
            <button type="button" className="btn primary" onClick={handleSave}>
              {savedTip ? '已保存到 ~/.vac/config.json ✓' : dirty ? '保存全部设置 *' : '保存全部设置'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
