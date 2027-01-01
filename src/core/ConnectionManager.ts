import * as vscode from 'vscode';

import { ElicitationHandler } from '../handlers/ElicitationHandler';
import type { ElicitationBridge } from '../handlers/ElicitationBridge';
import { FileSystemHandler } from '../handlers/FileSystemHandler';
import { PermissionHandler } from '../handlers/PermissionHandler';
import type { PermissionBridge } from '../handlers/PermissionBridge';
import type { SessionUpdateHandler } from '../handlers/SessionUpdateHandler';
import { TerminalHandler, newRetainedTerminalPool } from '../handlers/TerminalHandler';
import {
  CONNECTION_LOST_GRACE_MS,
  ConnectionCore,
  type AcpConnection,
  type ConnectionInfo as CoreConnectionInfo,
  type ConnectionLostListener,
} from './ConnectionCore';

export { CONNECTION_LOST_GRACE_MS, type AcpConnection, type ConnectionLostListener };
export type ConnectionInfo = CoreConnectionInfo<TerminalHandler>;

/** VS Code adapter around `ConnectionCore`: wires editor fs/terminal/permission/elicitation handlers. */
export class ConnectionManager extends ConnectionCore<TerminalHandler> {
  constructor(
    sessionUpdates: SessionUpdateHandler,
    permissionBridge?: PermissionBridge,
    elicitationBridge?: ElicitationBridge,
    options: { initializeTimeoutMs?: number } = {},
  ) {
    const retainedTerminals = newRetainedTerminalPool();
    super(sessionUpdates, {
      initializeTimeoutMs: options.initializeTimeoutMs,
      getInitializeTimeoutMs: () => vscode.workspace.getConfiguration('vac').get<number>('connectionTimeoutMs', 60_000),
      createHandlers: () => {
        const terminals = new TerminalHandler(retainedTerminals);
        return {
          terminals,
          handlers: {
            fs: new FileSystemHandler(),
            terminal: terminals,
            permission: new PermissionHandler(permissionBridge),
            sessionUpdate: sessionUpdates,
            elicitation: new ElicitationHandler(elicitationBridge),
          },
        };
      },
      onDispose: () => retainedTerminals.clear(),
    });
  }
}
