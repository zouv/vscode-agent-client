import * as vscode from 'vscode';
import {
  flushLogs,
  log,
  logError,
  logFilePath,
  logTraffic,
  setLogSink,
} from './LogCore';

const OUTPUT_NAME = 'VAC';
const TRAFFIC_NAME = 'VAC Traffic';

let outputChannel: vscode.OutputChannel | undefined;
let trafficChannel: vscode.OutputChannel | undefined;
let configListener: vscode.Disposable | undefined;
let trafficEnabled: boolean | undefined;

export function getOutputChannel(): vscode.OutputChannel {
  return outputChannel ??= vscode.window.createOutputChannel(OUTPUT_NAME);
}

export function getTrafficChannel(): vscode.OutputChannel {
  return trafficChannel ??= vscode.window.createOutputChannel(TRAFFIC_NAME);
}

function isTrafficEnabled(): boolean {
  if (trafficEnabled === undefined) {
    trafficEnabled = vscode.workspace.getConfiguration('vac').get<boolean>('logTraffic', false);
    configListener ??= vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('vac.logTraffic')) { trafficEnabled = undefined; }
    });
  }
  return trafficEnabled;
}

setLogSink({
  write: line => getOutputChannel().appendLine(line),
  writeTraffic: text => getTrafficChannel().appendLine(text),
  isTrafficEnabled,
  fileName: 'vac.log',
});

export { flushLogs, log, logError, logFilePath, logTraffic };

export async function disposeChannels(): Promise<void> {
  await flushLogs();
  configListener?.dispose();
  configListener = undefined;
  trafficEnabled = undefined;
  outputChannel?.dispose();
  trafficChannel?.dispose();
  outputChannel = undefined;
  trafficChannel = undefined;
}
