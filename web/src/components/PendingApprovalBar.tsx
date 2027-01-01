import type { ElicitationState, PermissionState } from '../types';

export interface PendingApprovalItem {
  kind: 'permission' | 'elicitation';
  sessionId: string;
  sessionTitle: string;
  entryId: string;
  permission?: PermissionState;
  elicitation?: ElicitationState;
}

interface PendingApprovalBarProps {
  items: PendingApprovalItem[];
  activeSessionId: string | null;
  readonly: boolean;
  onJumpToEntry: (entryId: string) => void;
  onSwitchSession: (sessionId: string) => void;
  onAnswerPermission: (sessionId: string, promptId: string, optionId?: string) => void;
}

export function PendingApprovalBar({
  items,
  activeSessionId,
  readonly,
  onJumpToEntry,
  onSwitchSession,
  onAnswerPermission,
}: PendingApprovalBarProps) {
  if (items.length === 0) { return null; }

  // Prioritize a pending item in the active session, else show the first background pending item
  const current = items.find(i => i.sessionId === activeSessionId) ?? items[0];
  const isCurrentSession = current.sessionId === activeSessionId;
  const allowOnce = current.permission?.options.find(o => o.kind === 'allow_once')
    ?? current.permission?.options.find(o => o.kind.startsWith('allow'));

  return (
    <div className="pending-bar">
      <div className="pending-bar-info">
        <span className="pending-pulse" />
        <div className="pending-bar-text">
          <strong>
            {current.kind === 'permission' ? '待批准权限' : '待回答表单'}
            {items.length > 1 ? ` (+${items.length - 1})` : ''}
          </strong>
          <span>
            {!isCurrentSession ? `[${current.sessionTitle}] ` : ''}
            {current.kind === 'permission'
              ? current.permission?.title
              : (current.elicitation?.message || '需要用户输入')}
          </span>
        </div>
      </div>

      <div className="pending-bar-actions">
        {isCurrentSession ? (
          <>
            {current.kind === 'permission' && allowOnce && !readonly && (
              <button
                type="button"
                className="btn sm primary"
                onClick={() => onAnswerPermission(current.sessionId, current.permission!.promptId, allowOnce.optionId)}
              >
                {allowOnce.name}
              </button>
            )}
            <button
              type="button"
              className="btn sm"
              onClick={() => onJumpToEntry(current.entryId)}
            >
              定位处理
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn sm primary"
            onClick={() => onSwitchSession(current.sessionId)}
          >
            前往处理
          </button>
        )}
      </div>
    </div>
  );
}
