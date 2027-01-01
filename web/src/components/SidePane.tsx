import type {
  DetailItem,
  TranscriptEntry,
  WebImageAttachment,
  WebSessionMeta,
  WebToolView,
} from '../types';
import { Composer } from './Composer';
import type { ContextMenuState } from './ContextMenu';
import { IconBack, IconClose, IconPlus } from './Icons';
import { MessageList } from './MessageList';

export interface SideTabSummary {
  sessionId: string;
  title: string;
  agentKind: WebSessionMeta['agentKind'];
  running: boolean;
  hasPending: boolean;
  parentTitle: string;
}

interface SidePaneProps {
  variant: 'split' | 'sheet';
  tabs: SideTabSummary[];
  activeSideId: string | null;
  session: WebSessionMeta | null;
  entries: TranscriptEntry[];
  tools: Record<string, WebToolView>;
  quote: string | null;
  draftText: string;
  draftImages: WebImageAttachment[];
  mode: 'full' | 'readonly';
  isDesktop: boolean;
  canCreateAnother: boolean;
  selectedDetailId?: string | null;
  onSelectSide: (sessionId: string) => void;
  onCreateAnother: () => void;
  onCloseSide: (sessionId: string) => void;
  onMinimizeMobile: () => void;
  onClearQuote: () => void;
  onDraftTextChange: (text: string) => void;
  onDraftImagesUpdate: (updater: (prev: WebImageAttachment[]) => WebImageAttachment[]) => void;
  onSend: (text: string, images: WebImageAttachment[]) => void;
  onCancel: () => void;
  onSetConfig: (configId: string, value: string | boolean) => void;
  onSetSubagentModel: (modelId: string | null) => void;
  onInspectDetail: (item: DetailItem) => void;
  onPreviewFile: (path: string) => void;
  onPreviewImage: (src: string, name?: string) => void;
  onAnswerPermission: (promptId: string, optionId?: string) => void;
  onSubmitElicitation: (promptId: string, action: 'accept' | 'decline' | 'cancel', content?: Record<string, unknown>) => void;
  onRewind: (entryId: string) => void;
  onOpenContextMenu?: (menu: ContextMenuState) => void;
  onNotify?: (msg: string) => void;
}

export function SidePane({
  variant,
  tabs,
  activeSideId,
  session,
  entries,
  tools,
  quote,
  draftText,
  draftImages,
  mode,
  isDesktop,
  canCreateAnother,
  selectedDetailId,
  onSelectSide,
  onCreateAnother,
  onCloseSide,
  onMinimizeMobile,
  onClearQuote,
  onDraftTextChange,
  onDraftImagesUpdate,
  onSend,
  onCancel,
  onSetConfig,
  onSetSubagentModel,
  onInspectDetail,
  onPreviewFile,
  onPreviewImage,
  onAnswerPermission,
  onSubmitElicitation,
  onRewind,
  onOpenContextMenu,
  onNotify,
}: SidePaneProps) {
  const handleSendWithQuote = (text: string, images: WebImageAttachment[]) => {
    const trimmedQuote = quote?.trim();
    const finalText = trimmedQuote
      ? `${trimmedQuote.split('\n').map(l => `> ${l}`).join('\n')}\n\n${text}`
      : text;
    if (trimmedQuote) { onClearQuote(); }
    onSend(finalText, images);
  };

  const inner = (
    <section className={variant === 'split' ? 'side-pane' : 'side-sheet-panel'} onClick={e => e.stopPropagation()}>
      {variant === 'split' ? (
        <div className="side-pane-head">
          <div className="tab-strip-scroll">
            {tabs.map((tab, idx) => {
              const active = tab.sessionId === activeSideId;
              return (
                <div
                  key={tab.sessionId}
                  className={`tab-pill ${active ? 'active' : ''}`}
                  title={`Side · ${tab.parentTitle}`}
                  onClick={() => onSelectSide(tab.sessionId)}
                  onAuxClick={e => {
                    if (e.button === 1) {
                      e.preventDefault();
                      onCloseSide(tab.sessionId);
                    }
                  }}
                >
                  <span className={`agent-dot ${tab.agentKind}`} />
                  <span className="tab-pill-title">Side {idx + 1}</span>
                  {tab.hasPending && <span className="tab-dot warn" />}
                  {!tab.hasPending && tab.running && <span className="tab-dot run" />}
                  <button
                    type="button"
                    className="tab-pill-close"
                    aria-label="关闭 Side"
                    onClick={e => {
                      e.stopPropagation();
                      onCloseSide(tab.sessionId);
                    }}
                  >
                    <IconClose size={12} />
                  </button>
                </div>
              );
            })}
            {canCreateAnother && mode === 'full' && (
              <button type="button" className="tab-add-btn" title="再开一个 Side 临时对话" onClick={onCreateAnother}>
                <IconPlus size={14} />
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="side-mobile-head">
          <button type="button" className="btn sm" onClick={onMinimizeMobile} style={{ gap: 4 }}>
            <IconBack size={14} />
            <span>主会话</span>
          </button>
          <div className="side-mobile-title">
            <span className="tag running">临时 Side</span>
            <span className="side-mobile-parent">{session?.sideOf?.parentTitle || session?.title || 'Side Chat'}</span>
          </div>
          <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
            {canCreateAnother && mode === 'full' && (
              <button type="button" className="icon-btn sm" title="再开一个 Side" onClick={onCreateAnother}>
                <IconPlus size={15} />
              </button>
            )}
            {activeSideId && (
              <button
                type="button"
                className="icon-btn sm"
                title="关闭并销毁此 Side 会话"
                onClick={() => onCloseSide(activeSideId)}
              >
                <IconClose size={15} />
              </button>
            )}
          </div>
        </div>
      )}

      {variant === 'sheet' && tabs.length > 1 && (
        <div className="side-mobile-tabs">
          {tabs.map((tab, idx) => (
            <button
              key={tab.sessionId}
              type="button"
              className={`chip ${tab.sessionId === activeSideId ? 'active' : ''}`}
              onClick={() => onSelectSide(tab.sessionId)}
            >
              <span className={`agent-dot ${tab.agentKind}`} />
              <span>Side {idx + 1}</span>
              {tab.running && <span className="tab-dot run" />}
            </button>
          ))}
        </div>
      )}

      {session?.sideOf && (
        <div className="side-origin-strip">
          <span className="tag">临时 · 不入历史</span>
          <span className="side-origin-text" title={session.sideOf.parentTitle}>
            Forked from: {session.sideOf.parentTitle}
          </span>
        </div>
      )}

      <MessageList
        session={session}
        entries={entries}
        tools={tools}
        loading={false}
        recentSessions={[]}
        mode={mode}
        isDesktop={isDesktop}
        sidebarVisible={true}
        isSideView
        selectedToolId={isDesktop ? selectedDetailId : null}
        onOpenSession={() => undefined}
        onNewSession={() => undefined}
        onInspectDetail={onInspectDetail}
        onPreviewFile={onPreviewFile}
        onPreviewImage={onPreviewImage}
        onAnswerPermission={onAnswerPermission}
        onSubmitElicitation={onSubmitElicitation}
        onRewind={onRewind}
        onOpenContextMenu={onOpenContextMenu}
        onNotify={onNotify}
      />

      {quote && (
        <div className="side-quote-bar">
          <div className="side-quote-body">
            <span className="side-quote-label">引用选区</span>
            <span className="side-quote-text">{quote}</span>
          </div>
          <button type="button" className="icon-btn xs" title="移除引用" onClick={onClearQuote}>
            <IconClose size={13} />
          </button>
        </div>
      )}

      <Composer
        session={session}
        mode={mode}
        isDesktop={isDesktop}
        draftText={draftText}
        draftImages={draftImages}
        onDraftTextChange={onDraftTextChange}
        onDraftImagesUpdate={onDraftImagesUpdate}
        onSend={handleSendWithQuote}
        onCancel={onCancel}
        onSetConfig={onSetConfig}
        onSwitchProvider={() => undefined}
        onSetSubagentModel={onSetSubagentModel}
      />
    </section>
  );

  if (variant === 'sheet') {
    return (
      <div className="sheet-backdrop" onClick={onMinimizeMobile}>
        {inner}
      </div>
    );
  }
  return inner;
}
