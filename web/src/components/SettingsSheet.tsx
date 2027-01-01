import { useEffect, useState } from 'react';
import type { CustomModel, ModelProvider, WebSettingsPayload } from '../types';

export type ThemeChoice = 'system' | 'dark' | 'light';

interface SettingsSheetProps {
  open: boolean;
  settings: WebSettingsPayload | null;
  theme: ThemeChoice;
  onThemeChange: (theme: ThemeChoice) => void;
  onClose: () => void;
  onSave: (patch: Partial<Omit<WebSettingsPayload, 'mode' | 'configPath'>>) => void;
}

export function SettingsSheet({
  open,
  settings,
  theme,
  onThemeChange,
  onClose,
  onSave,
}: SettingsSheetProps) {
  const [defaultAgent, setDefaultAgent] = useState('');
  const [autoApprove, setAutoApprove] = useState<'ask' | 'allowAll'>('ask');
  const [defaultCwd, setDefaultCwd] = useState('');
  const [titleModel, setTitleModel] = useState('');
  const [titleChars, setTitleChars] = useState(4000);
  const [customModels, setCustomModels] = useState<CustomModel[]>([]);
  const [providers, setProviders] = useState<ModelProvider[]>([]);
  const [newModelId, setNewModelId] = useState('');
  const [newModelName, setNewModelName] = useState('');
  const [newProv, setNewProv] = useState({
    id: '',
    name: '',
    apiType: 'anthropic' as 'anthropic' | 'openai',
    baseUrl: '',
    apiKey: '',
    modelsText: '',
  });
  const [savedTip, setSavedTip] = useState(false);

  useEffect(() => {
    if (!open || !settings) { return; }
    setDefaultAgent(settings.defaultAgent || '');
    setAutoApprove(settings.autoApprovePermissions);
    setDefaultCwd(settings.defaultWorkingDirectory || '');
    setTitleModel(settings.sessionTitleModel || '');
    setTitleChars(settings.sessionTitleSourceMaxChars || 4000);
    setCustomModels(settings.customModels || []);
    setProviders(settings.modelProviders || []);
    setSavedTip(false);
  }, [open, settings]);

  if (!open || !settings) { return null; }

  const readonly = settings.mode === 'readonly';
  const agentNames = Object.keys(settings.agents);

  const handleSave = () => {
    onSave({
      defaultAgent,
      autoApprovePermissions: autoApprove,
      defaultWorkingDirectory: defaultCwd,
      sessionTitleModel: titleModel,
      sessionTitleSourceMaxChars: titleChars,
      customModels,
      modelProviders: providers,
    });
    setSavedTip(true);
    window.setTimeout(() => setSavedTip(false), 1800);
  };

  const addModel = () => {
    const id = newModelId.trim();
    if (!id) { return; }
    setCustomModels(prev => [...prev, { modelId: id, ...(newModelName.trim() ? { name: newModelName.trim() } : {}) }]);
    setNewModelId('');
    setNewModelName('');
  };

  const addProvider = () => {
    const id = newProv.id.trim();
    const baseUrl = newProv.baseUrl.trim();
    if (!id || !baseUrl) { return; }
    const models = newProv.modelsText
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .map(modelId => ({ modelId }));
    setProviders(prev => [
      ...prev,
      {
        id,
        name: newProv.name.trim() || id,
        apiType: newProv.apiType,
        baseUrl,
        ...(newProv.apiKey.trim() ? { apiKey: newProv.apiKey.trim() } : {}),
        models,
      },
    ]);
    setNewProv({ id: '', name: '', apiType: 'anthropic', baseUrl: '', apiKey: '', modelsText: '' });
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet full" onClick={e => e.stopPropagation()}>
        <div className="sheet-head">
          <h3>设置（复用 VAC 配置）</h3>
          <button type="button" className="btn sm" onClick={onClose}>关闭</button>
        </div>

        <div className="sheet-body">
          <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>
            配置文件：{settings.configPath} {readonly ? '（只读模式）' : ''}
          </div>

          <div className="field">
            <label>移动端主题</label>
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
            <select className="select" disabled={readonly} value={defaultAgent} onChange={e => setDefaultAgent(e.target.value)}>
              <option value="">自动（首项）</option>
              {agentNames.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          </div>

          <div className="field">
            <label>权限审批策略 (vac.autoApprovePermissions)</label>
            <select className="select" disabled={readonly} value={autoApprove} onChange={e => setAutoApprove(e.target.value === 'allowAll' ? 'allowAll' : 'ask')}>
              <option value="ask">每次询问 (ask)</option>
              <option value="allowAll">全部自动批准 (allowAll)</option>
            </select>
          </div>

          <div className="field">
            <label>默认工作目录 (vac.defaultWorkingDirectory)</label>
            <input className="input" disabled={readonly} value={defaultCwd} onChange={e => setDefaultCwd(e.target.value)} placeholder="留空则使用最近目录 / 用户主目录" />
          </div>

          <div className="field">
            <label>Codex 标题生成模型 (vac.sessionTitleModel)</label>
            <input className="input" disabled={readonly} value={titleModel} onChange={e => setTitleModel(e.target.value)} placeholder="留空 = 适配器默认" />
          </div>

          <div className="field">
            <label>Codex 标题输入字符上限 (vac.sessionTitleSourceMaxChars)</label>
            <input className="input" type="number" disabled={readonly} value={titleChars} onChange={e => setTitleChars(Number(e.target.value) || 4000)} />
          </div>

          <div className="field">
            <label>自定义模型 (vac.customModels)</label>
            {customModels.map((m, idx) => (
              <div key={`${m.modelId}-${idx}`} className="list-option">
                <div>
                  <div style={{ fontSize: 13 }}>{m.name || m.modelId}</div>
                  {m.name && <div style={{ fontSize: 11.5, color: 'var(--text-dim)' }}>{m.modelId}</div>}
                </div>
                {!readonly && (
                  <button type="button" className="btn sm danger" onClick={() => setCustomModels(prev => prev.filter((_, i) => i !== idx))}>删除</button>
                )}
              </div>
            ))}
            {!readonly && (
              <div style={{ display: 'flex', gap: 6 }}>
                <input className="input" placeholder="modelId" value={newModelId} onChange={e => setNewModelId(e.target.value)} />
                <input className="input" placeholder="显示名(可选)" value={newModelName} onChange={e => setNewModelName(e.target.value)} />
                <button type="button" className="btn sm" onClick={addModel}>添加</button>
              </div>
            )}
          </div>

          <div className="field">
            <label>模型提供商分组 (vac.modelProviders)</label>
            {providers.map((p, idx) => (
              <div key={`${p.id}-${p.apiType}-${idx}`} className="list-option">
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 500 }}>{p.name} ({p.apiType})</div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-dim)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {p.baseUrl} · {p.models.map(m => m.modelId).join(', ') || '无自定义模型'}
                  </div>
                </div>
                {!readonly && (
                  <button type="button" className="btn sm danger" onClick={() => setProviders(prev => prev.filter((_, i) => i !== idx))}>删除</button>
                )}
              </div>
            ))}
            {!readonly && (
              <div className="compact-card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 12, color: 'var(--text-dim)' }}>新增提供商</div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input className="input" placeholder="id (如 gateway)" value={newProv.id} onChange={e => setNewProv(p => ({ ...p, id: e.target.value }))} />
                  <select className="select" value={newProv.apiType} onChange={e => setNewProv(p => ({ ...p, apiType: e.target.value === 'openai' ? 'openai' : 'anthropic' }))}>
                    <option value="anthropic">anthropic (Claude)</option>
                    <option value="openai">openai (Codex)</option>
                  </select>
                </div>
                <input className="input" placeholder="名称" value={newProv.name} onChange={e => setNewProv(p => ({ ...p, name: e.target.value }))} />
                <input className="input" placeholder="Base URL (https://...)" value={newProv.baseUrl} onChange={e => setNewProv(p => ({ ...p, baseUrl: e.target.value }))} />
                <input className="input" type="password" placeholder="API Key (可选，存 0600 文件)" value={newProv.apiKey} onChange={e => setNewProv(p => ({ ...p, apiKey: e.target.value }))} />
                <input className="input" placeholder="模型 ID（逗号分隔）" value={newProv.modelsText} onChange={e => setNewProv(p => ({ ...p, modelsText: e.target.value }))} />
                <button type="button" className="btn sm" onClick={addProvider}>添加提供商</button>
              </div>
            )}
          </div>

          {!readonly && (
            <button type="button" className="btn primary" onClick={handleSave}>
              {savedTip ? '已保存到 ~/.vac/config.json ✓' : '保存设置'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
