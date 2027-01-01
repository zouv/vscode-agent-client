import { useEffect, useState } from 'react';
import {
  flattenSelectOptions,
  type WebAgentChoice,
  type WebDirectoryChoices,
  type WebDraftOptions,
  type WebFileTreeEntry,
} from '../types';
import { parentDir } from '../utils/format';

interface NewSessionSheetProps {
  open: boolean;
  agents: WebAgentChoice[];
  defaultAgent: string | null;
  draftOptions: WebDraftOptions | null;
  dirChoices: WebDirectoryChoices | null;
  browsePath: string;
  browseEntries: WebFileTreeEntry[];
  onClose: () => void;
  onQueryDraft: (agentName: string, providerId?: string) => void;
  onBrowseDir: (path: string) => void;
  onToggleFavoriteDir: (path: string, favorite: boolean) => void;
  onCreate: (params: {
    agentName: string;
    providerId?: string;
    cwd: string;
    text?: string;
    configValues?: Record<string, string | boolean>;
  }) => void;
}

export function NewSessionSheet({
  open,
  agents,
  defaultAgent,
  draftOptions,
  dirChoices,
  browsePath,
  browseEntries,
  onClose,
  onQueryDraft,
  onBrowseDir,
  onToggleFavoriteDir,
  onCreate,
}: NewSessionSheetProps) {
  const [agentName, setAgentName] = useState(defaultAgent || agents[0]?.name || 'Claude Code');
  const [providerId, setProviderId] = useState('');
  const [cwd, setCwd] = useState('');
  const [firstPrompt, setFirstPrompt] = useState('');
  const [configValues, setConfigValues] = useState<Record<string, string | boolean>>({});
  const [browsing, setBrowsing] = useState(false);

  useEffect(() => {
    if (!open) { return; }
    const target = agentName || defaultAgent || agents[0]?.name || 'Claude Code';
    setAgentName(target);
    onQueryDraft(target, providerId || undefined);
  }, [open, agentName, providerId, defaultAgent, agents, onQueryDraft]);

  useEffect(() => {
    if (open && !cwd && dirChoices?.defaultCwd) {
      setCwd(dirChoices.defaultCwd);
    }
  }, [open, cwd, dirChoices]);

  if (!open) { return null; }

  const isFav = !!cwd && (dirChoices?.favorites.includes(cwd) ?? false);
  const providers = draftOptions?.modelProviders.filter(p => p.compatible) ?? [];

  const handleSubmit = () => {
    onCreate({
      agentName,
      providerId: providerId || undefined,
      cwd: cwd.trim() || dirChoices?.defaultCwd || '',
      text: firstPrompt.trim() || undefined,
      configValues: Object.keys(configValues).length > 0 ? configValues : undefined,
    });
    setFirstPrompt('');
    onClose();
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet full" onClick={e => e.stopPropagation()}>
        <div className="sheet-head">
          <h3>新建对话</h3>
          <button type="button" className="btn sm" onClick={onClose}>关闭</button>
        </div>

        <div className="sheet-body">
          <div className="field">
            <label>选择 Agent</label>
            <div className="seg-row">
              {agents.map(a => (
                <button
                  key={a.name}
                  type="button"
                  className={`seg-btn ${agentName === a.name ? 'active' : ''}`}
                  onClick={() => {
                    setAgentName(a.name);
                    setProviderId('');
                    setConfigValues({});
                  }}
                >
                  <span className={`agent-dot ${a.kind}`} style={{ marginRight: 6 }} />
                  {a.label}
                </button>
              ))}
            </div>
          </div>

          {providers.length > 0 && (
            <div className="field">
              <label>提供商（复用 ~/.vac/config.json）</label>
              <select className="select" value={providerId} onChange={e => setProviderId(e.target.value)}>
                <option value="">Agent 默认</option>
                {providers.map(p => (
                  <option key={p.id} value={p.id}>{p.name} ({p.apiType})</option>
                ))}
              </select>
            </div>
          )}

          <div className="field">
            <label>工作目录</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="input"
                value={cwd}
                onChange={e => setCwd(e.target.value)}
                placeholder="输入绝对路径或从下方选择…"
              />
              <button
                type="button"
                className="btn sm"
                title="收藏目录"
                onClick={() => cwd.trim() && onToggleFavoriteDir(cwd.trim(), !isFav)}
              >
                {isFav ? '★' : '☆'}
              </button>
              <button
                type="button"
                className="btn sm"
                onClick={() => {
                  const next = !browsing;
                  setBrowsing(next);
                  if (next) { onBrowseDir(cwd || dirChoices?.defaultCwd || ''); }
                }}
              >
                浏览
              </button>
            </div>
          </div>

          {browsing && (
            <div className="compact-card" style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                <span style={{ color: 'var(--text-dim)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{browsePath}</span>
                {parentDir(browsePath) && (
                  <button type="button" className="btn sm" onClick={() => onBrowseDir(parentDir(browsePath)!)}>上级</button>
                )}
              </div>
              <div style={{ maxHeight: 160, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                {browseEntries.filter(e => e.kind === 'directory').map(dir => (
                  <button
                    key={dir.path}
                    type="button"
                    className="list-option"
                    style={{ padding: '7px 10px', fontSize: 13 }}
                    onClick={() => {
                      setCwd(dir.path);
                      onBrowseDir(dir.path);
                    }}
                  >
                    <span>📁 {dir.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {dirChoices && dirChoices.favorites.length > 0 && (
            <div className="field">
              <label>收藏目录</label>
              <div className="chip-bar">
                {dirChoices.favorites.map(d => (
                  <button key={d} type="button" className={`chip ${cwd === d ? 'active' : ''}`} onClick={() => setCwd(d)}>
                    ★ {d}
                  </button>
                ))}
              </div>
            </div>
          )}

          {dirChoices && dirChoices.recent.length > 0 && (
            <div className="field">
              <label>最近使用目录</label>
              <div className="chip-bar">
                {dirChoices.recent.map(d => (
                  <button key={d} type="button" className={`chip ${cwd === d ? 'active' : ''}`} onClick={() => setCwd(d)}>
                    {d}
                  </button>
                ))}
              </div>
            </div>
          )}

          {draftOptions && draftOptions.configOptions.length > 0 && (
            <div className="field">
              <label>初始对话配置</label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {draftOptions.configOptions.map(opt => {
                  if (opt.type === 'boolean') {
                    const checked = typeof configValues[opt.id] === 'boolean'
                      ? (configValues[opt.id] as boolean)
                      : opt.currentValue;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className={`list-option ${checked ? 'selected' : ''}`}
                        onClick={() => setConfigValues(prev => ({ ...prev, [opt.id]: !checked }))}
                      >
                        <span>{opt.name}</span>
                        <span>{checked ? '开' : '关'}</span>
                      </button>
                    );
                  }
                  const val = typeof configValues[opt.id] === 'string'
                    ? (configValues[opt.id] as string)
                    : opt.currentValue;
                  return (
                    <div key={opt.id} className="field">
                      <label>{opt.name}</label>
                      <select
                        className="select"
                        value={val}
                        onChange={e => setConfigValues(prev => ({ ...prev, [opt.id]: e.target.value }))}
                      >
                        {flattenSelectOptions(opt.options).map(item => (
                          <option key={item.value} value={item.value}>{item.name}</option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="field">
            <label>首条消息（可选，留空只创建空会话）</label>
            <textarea
              className="input"
              rows={3}
              placeholder="输入想让 Agent 处理的任务…"
              value={firstPrompt}
              onChange={e => setFirstPrompt(e.target.value)}
            />
          </div>

          <button type="button" className="btn primary" onClick={handleSubmit}>
            {firstPrompt.trim() ? '创建并发送' : '创建会话'}
          </button>
        </div>
      </div>
    </div>
  );
}
