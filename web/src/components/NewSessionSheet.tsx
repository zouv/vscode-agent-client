import { useEffect, useMemo, useRef, useState } from 'react';
import {
  flattenSelectOptions,
  type WebAgentChoice,
  type WebDirectoryChoices,
  type WebDraftOptions,
  type WebFileTreeEntry,
} from '../types';
import { parentDir, shortDir } from '../utils/format';
import { IconChevronDown, IconClose, IconFolder, IconStar } from './Icons';

interface NewSessionSheetProps {
  open: boolean;
  isDesktop: boolean;
  agents: WebAgentChoice[];
  defaultAgent: string | null;
  draftOptions: WebDraftOptions | null;
  dirChoices: WebDirectoryChoices | null;
  pickedDir: { path: string | null; error?: string; seq: number } | null;
  pickingDir: boolean;
  browsePath: string;
  browseEntries: WebFileTreeEntry[];
  onClose: () => void;
  onQueryDraft: (agentName: string, providerId?: string) => void;
  onPickNativeDir: (initialDir?: string) => void;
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

function normKey(p: string): string {
  const t = p.trim().replace(/[\\/]+$/, '').replace(/\\/g, '/');
  return /^[a-zA-Z]:/.test(t) ? t.toLowerCase() : t;
}

function sortDirsByName(dirs: string[]): string[] {
  return [...dirs].sort((a, b) => {
    const byName = shortDir(a).localeCompare(shortDir(b), undefined, { sensitivity: 'base' });
    return byName !== 0 ? byName : a.localeCompare(b);
  });
}

export function NewSessionSheet({
  open,
  isDesktop,
  agents,
  defaultAgent,
  draftOptions,
  dirChoices,
  pickedDir,
  pickingDir,
  browsePath,
  browseEntries,
  onClose,
  onQueryDraft,
  onPickNativeDir,
  onBrowseDir,
  onToggleFavoriteDir,
  onCreate,
}: NewSessionSheetProps) {
  const [agentName, setAgentName] = useState(defaultAgent || agents[0]?.name || 'Claude Code');
  const [providerId, setProviderId] = useState('');
  const [cwd, setCwd] = useState('');
  const [dirMenuOpen, setDirMenuOpen] = useState(false);
  const [builtinPickerOpen, setBuiltinPickerOpen] = useState(false);
  const [configValues, setConfigValues] = useState<Record<string, string | boolean>>({});

  const wasOpenRef = useRef(false);
  const initializedCwdRef = useRef(false);
  const lastPickedSeqRef = useRef(0);
  const dirDropRef = useRef<HTMLDivElement | null>(null);
  const firstAgentName = agents[0]?.name ?? 'Claude Code';

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      const target = defaultAgent || firstAgentName;
      setAgentName(target);
      setProviderId('');
      setConfigValues({});
      setDirMenuOpen(false);
      setBuiltinPickerOpen(false);
      initializedCwdRef.current = false;
      if (dirChoices?.defaultCwd) {
        setCwd(dirChoices.defaultCwd);
        initializedCwdRef.current = true;
      } else {
        setCwd('');
      }
    }
    wasOpenRef.current = open;
  }, [open, defaultAgent, firstAgentName, dirChoices?.defaultCwd]);

  useEffect(() => {
    if (open && !initializedCwdRef.current && dirChoices?.defaultCwd) {
      setCwd(dirChoices.defaultCwd);
      initializedCwdRef.current = true;
    }
  }, [open, dirChoices?.defaultCwd]);

  useEffect(() => {
    if (!open || !agentName) { return; }
    onQueryDraft(agentName, providerId || undefined);
  }, [open, agentName, providerId, onQueryDraft]);

  // Receive result from OS native folder picker; fall back to built-in picker only on error
  useEffect(() => {
    if (!open || !pickedDir || pickedDir.seq === lastPickedSeqRef.current) { return; }
    lastPickedSeqRef.current = pickedDir.seq;
    if (pickedDir.path) {
      setCwd(pickedDir.path);
      setDirMenuOpen(false);
      setBuiltinPickerOpen(false);
    } else if (pickedDir.error) {
      setBuiltinPickerOpen(true);
      onBrowseDir(cwd.trim() || dirChoices?.defaultCwd || '');
    }
  }, [open, pickedDir, cwd, dirChoices?.defaultCwd, onBrowseDir]);

  // Close dropdown on outside click or Esc
  useEffect(() => {
    if (!dirMenuOpen) { return; }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setDirMenuOpen(false);
      }
    };
    const onDown = (e: MouseEvent) => {
      if (dirDropRef.current && !dirDropRef.current.contains(e.target as Node)) {
        setDirMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onDown);
    };
  }, [dirMenuOpen]);

  const favoriteSet = useMemo(() => {
    const s = new Set<string>();
    for (const d of dirChoices?.favorites ?? []) { s.add(normKey(d)); }
    return s;
  }, [dirChoices?.favorites]);

  const { favItems, recentItems } = useMemo(() => {
    const seen = new Set<string>();
    const favList: string[] = [];
    for (const d of sortDirsByName(dirChoices?.favorites ?? [])) {
      const k = normKey(d);
      if (!k || seen.has(k)) { continue; }
      seen.add(k);
      favList.push(d);
    }

    const recCandidates = [
      ...(cwd.trim() ? [cwd.trim()] : []),
      ...(dirChoices?.recent ?? []),
      ...(dirChoices?.defaultCwd ? [dirChoices.defaultCwd] : []),
    ];
    const recList: string[] = [];
    for (const d of sortDirsByName(recCandidates)) {
      const k = normKey(d);
      if (!k || seen.has(k)) { continue; }
      seen.add(k);
      recList.push(d);
    }
    return { favItems: favList, recentItems: recList };
  }, [dirChoices, cwd]);

  if (!open) { return null; }

  const providers = draftOptions?.modelProviders.filter(p => p.compatible) ?? [];
  const subDirs = browseEntries
    .filter(e => e.kind === 'directory')
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  const currentCwd = cwd.trim();
  const browseParent = parentDir(browsePath);

  const handleSubmit = () => {
    onCreate({
      agentName,
      providerId: providerId || undefined,
      cwd: currentCwd || dirChoices?.defaultCwd || '',
      configValues: Object.keys(configValues).length > 0 ? configValues : undefined,
    });
    onClose();
  };

  const openBuiltinPicker = (start?: string) => {
    const initial = start || currentCwd || dirChoices?.defaultCwd || '';
    setDirMenuOpen(false);
    setBuiltinPickerOpen(true);
    onBrowseDir(initial);
  };

  const handleBrowseClick = () => {
    if (isDesktop) {
      setDirMenuOpen(false);
      onPickNativeDir(currentCwd || dirChoices?.defaultCwd);
    } else {
      openBuiltinPicker();
    }
  };

  const renderDirRow = (dirPath: string) => {
    const isSelected = normKey(dirPath) === normKey(currentCwd);
    const isFav = favoriteSet.has(normKey(dirPath));
    return (
      <div key={dirPath} className={`dir-option-row ${isSelected ? 'selected' : ''}`}>
        <button
          type="button"
          className="dir-option-select"
          onClick={() => {
            setCwd(dirPath);
            setDirMenuOpen(false);
          }}
        >
          <span className="dir-option-name">{shortDir(dirPath) || dirPath}</span>
          <span className="dir-option-path" title={dirPath}>{dirPath}</span>
        </button>
        <button
          type="button"
          className={`icon-btn xs dir-star-btn ${isFav ? 'pinned-star' : ''}`}
          title={isFav ? '取消收藏' : '收藏此目录'}
          onClick={e => {
            e.stopPropagation();
            onToggleFavoriteDir(dirPath, !isFav);
          }}
        >
          <IconStar size={14} filled={isFav} />
        </button>
      </div>
    );
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={e => e.stopPropagation()}>
        <div className="sheet-head">
          <h3>新建对话</h3>
          <button type="button" className="icon-btn sm" title="关闭 (Esc)" onClick={onClose}>
            <IconClose size={16} />
          </button>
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
              <select
                className="select"
                value={providerId}
                onChange={e => {
                  setProviderId(e.target.value);
                  setConfigValues({});
                }}
              >
                <option value="">Agent 默认</option>
                {providers.map(p => (
                  <option key={p.id} value={p.id}>{p.name} ({p.apiType})</option>
                ))}
              </select>
            </div>
          )}

          <div className="field">
            <label>工作目录</label>
            <div className="cwd-picker-row">
              <div className="dir-dropdown" style={{ flex: 1, minWidth: 0 }} ref={dirDropRef}>
                <button
                  type="button"
                  className={`dir-trigger ${dirMenuOpen ? 'active' : ''}`}
                  onClick={() => setDirMenuOpen(v => !v)}
                >
                  <IconFolder size={15} style={{ flexShrink: 0, color: 'var(--accent)' }} />
                  <div className="dir-trigger-text">
                    <span className="dir-trigger-name">
                      {currentCwd ? (shortDir(currentCwd) || currentCwd) : '选择工作目录…'}
                    </span>
                    {currentCwd && (
                      <span className="dir-trigger-path" title={currentCwd}>{currentCwd}</span>
                    )}
                  </div>
                  <IconChevronDown
                    size={14}
                    style={{
                      flexShrink: 0,
                      color: 'var(--text-dim)',
                      transform: dirMenuOpen ? 'rotate(180deg)' : undefined,
                      transition: 'transform 0.15s',
                    }}
                  />
                </button>

                {dirMenuOpen && (
                  <div className="dir-menu new-session-dir-menu">
                    {favItems.length > 0 && (
                      <>
                        <div className="dir-group-label">收藏目录</div>
                        {favItems.map(renderDirRow)}
                      </>
                    )}

                    {recentItems.length > 0 && (
                      <>
                        <div className="dir-group-label">最近使用</div>
                        {recentItems.map(renderDirRow)}
                      </>
                    )}

                    {favItems.length === 0 && recentItems.length === 0 && (
                      <div className="notice-line" style={{ padding: '12px 6px' }}>暂无目录，可点击右侧“浏览”选择</div>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                className="btn cwd-browse-btn"
                disabled={pickingDir}
                title={isDesktop ? '打开系统资源管理器选择文件夹' : '打开目录浏览器选择文件夹'}
                onClick={handleBrowseClick}
              >
                {pickingDir ? '选择中…' : '浏览…'}
              </button>
            </div>
          </div>

          {builtinPickerOpen && (
            <div className="compact-card builtin-dir-picker">
              <div className="builtin-picker-head">
                <span className="builtin-picker-path" title={browsePath || currentCwd}>
                  <IconFolder size={14} style={{ flexShrink: 0, color: 'var(--accent)' }} />
                  <span>{browsePath || currentCwd || '目录'}</span>
                </span>
                <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                  {browseParent && (
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => {
                        setCwd(browseParent);
                        onBrowseDir(browseParent);
                      }}
                    >
                      上级
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn sm primary"
                    onClick={() => {
                      if (browsePath) { setCwd(browsePath); }
                      setBuiltinPickerOpen(false);
                    }}
                  >
                    选定此目录
                  </button>
                </div>
              </div>

              <div className="builtin-picker-list">
                {subDirs.length === 0 ? (
                  <div className="notice-line" style={{ padding: '14px 4px' }}>当前目录下无子文件夹</div>
                ) : (
                  subDirs.map(dir => {
                    const selected = normKey(dir.path) === normKey(currentCwd);
                    return (
                      <button
                        key={dir.path}
                        type="button"
                        className={`list-option ${selected ? 'selected' : ''}`}
                        style={{ padding: '8px 10px', fontSize: 13 }}
                        onClick={() => {
                          setCwd(dir.path);
                          onBrowseDir(dir.path);
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                          <IconFolder size={13} style={{ flexShrink: 0, color: 'var(--accent)' }} />
                          <span className="builtin-picker-dir-name">{dir.name}</span>
                        </span>
                        <span style={{ fontSize: 11, color: 'var(--text-dim)', flexShrink: 0 }}>进入 ▸</span>
                      </button>
                    );
                  })
                )}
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

          <button type="button" className="btn primary" onClick={handleSubmit}>
            创建会话
          </button>
        </div>
      </div>
    </div>
  );
}
