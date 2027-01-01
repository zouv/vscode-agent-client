import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { WebConfigStore } from './configStore';
import { DiskSessionWatcher, inspectClaudeSessionFile, inspectCodexSessionFile, readDiskTranscript } from './sessionWatcher';
import { NodeFileSystemHandler, NodeTerminalHandler } from './nodeHandlers';
import { isSessionInUseError } from './webRuntime';

describe('WebConfigStore', () => {
  it('reuses VAC config.json schema and persists web state separately', () => {
    const home = mkdtempSync(join(tmpdir(), 'vac-web-home-'));
    try {
      const store = new WebConfigStore({ VAC_HOME: home });
      const defaults = store.readSettings();
      expect(Object.keys(defaults.agents)).toEqual(['Claude Code', 'Codex CLI']);
      expect(defaults.autoApprovePermissions).toBe('ask');

      const updated = store.updateSettings({
        autoApprovePermissions: 'allowAll',
        sessionTitleModel: 'gpt-5-mini',
        customModels: [{ modelId: 'claude-custom-1', name: 'Custom 1' }],
        modelProviders: [{
          id: 'my-gw',
          name: 'My Gateway',
          apiType: 'anthropic',
          baseUrl: 'https://example.invalid/v1',
          apiKey: 'sk-test',
          models: [{ modelId: 'my-sonnet' }],
        }],
      });
      expect(updated.autoApprovePermissions).toBe('allowAll');
      expect(updated.customModels).toHaveLength(1);
      expect(updated.modelProviders).toHaveLength(1);

      store.setFavoriteDir('/work/app', true);
      store.recordRecentDir('/work/app');
      store.setSessionConfigValue('sess-1', 'model', 'claude-custom-1');

      const reloaded = new WebConfigStore({ VAC_HOME: home });
      expect(reloaded.readSettings().sessionTitleModel).toBe('gpt-5-mini');
      expect(reloaded.getFavoriteDirs()).toEqual(['/work/app']);
      expect(reloaded.getSessionConfigValues('sess-1')).toEqual({ model: 'claude-custom-1' });
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});

describe('DiskSessionWatcher', () => {
  it('discovers both Claude Code and Codex CLI sessions from disk JSONL', async () => {
    const root = mkdtempSync(join(tmpdir(), 'vac-web-watch-'));
    try {
      const claudeDir = join(root, 'claude-projects', 'work-demo');
      const codexDir = join(root, 'codex-sessions', '2027', '01', '01');
      mkdirSync(claudeDir, { recursive: true });
      mkdirSync(codexDir, { recursive: true });

      const claudeFile = join(claudeDir, 'claude-sess-1.jsonl');
      writeFileSync(claudeFile, [
        JSON.stringify({ type: 'user', sessionId: 'claude-sess-1', cwd: '/work/demo', message: { content: 'Fix mobile layout' } }),
      ].join('\n') + '\n', 'utf8');

      const codexFile = join(codexDir, 'rollout-2027-01-01T00-00-00-01950000-0000-7000-8000-000000000001.jsonl');
      writeFileSync(codexFile, [
        JSON.stringify({ type: 'session_meta', payload: { id: '01950000-0000-7000-8000-000000000001', cwd: '/work/codex' } }),
        JSON.stringify({ type: 'event_msg', payload: { type: 'user_message', message: 'Refactor API handler' } }),
      ].join('\n') + '\n', 'utf8');

      const claudeRow = await inspectClaudeSessionFile(claudeFile);
      expect(claudeRow?.title).toBe('Fix mobile layout');
      expect(claudeRow?.agentKind).toBe('claude');

      const codexRow = await inspectCodexSessionFile(codexFile);
      expect(codexRow?.title).toBe('Refactor API handler');
      expect(codexRow?.agentKind).toBe('codex');

      const watcher = new DiskSessionWatcher({
        claudeProjectsDir: join(root, 'claude-projects'),
        codexSessionsDir: join(root, 'codex-sessions'),
        pollIntervalMs: 0,
      });
      const discovered = await watcher.scan(false);
      watcher.dispose();
      expect(discovered.map(d => d.agentKind).sort()).toEqual(['claude', 'codex']);
      expect(discovered[0].filePath).toBeTruthy();

      const codexReplay = await readDiskTranscript(codexFile, '01950000-0000-7000-8000-000000000001', 'codex');
      expect(codexReplay.entries).toHaveLength(1);
      expect(codexReplay.entries[0].kind).toBe('user');

      const claudeReplay = await readDiskTranscript(claudeFile, 'claude-sess-1', 'claude');
      expect(claudeReplay.entries).toHaveLength(1);
      expect(claudeReplay.entries[0].kind).toBe('user');

      expect(isSessionInUseError(new Error('Invalid request: This Codex session is in use by another Codex client'))).toBe(true);
      expect(isSessionInUseError(new Error('Some other error'))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('NodeFileSystemHandler & NodeTerminalHandler', () => {
  it('reads/writes files with line slicing and runs a short command', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vac-web-node-'));
    const fsHandler = new NodeFileSystemHandler();
    const termHandler = new NodeTerminalHandler();
    try {
      const target = join(dir, 'sub', 'sample.txt');
      await fsHandler.writeTextFile({ sessionId: 's1', path: target, content: 'line1\nline2\nline3\n' });
      const read = await fsHandler.readTextFile({ sessionId: 's1', path: target, line: 2, limit: 1 });
      expect(read.content).toBe('line2');

      const created = await termHandler.createTerminal({
        sessionId: 's1',
        command: process.execPath,
        args: ['-e', 'process.stdout.write("ok-web")'],
        cwd: dir,
      });
      const exit = await termHandler.waitForTerminalExit({ sessionId: 's1', terminalId: created.terminalId });
      expect(exit.exitCode).toBe(0);
      const out = await termHandler.terminalOutput({ sessionId: 's1', terminalId: created.terminalId });
      expect(out.output).toBe('ok-web');
      await termHandler.releaseTerminal({ sessionId: 's1', terminalId: created.terminalId });
    } finally {
      termHandler.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
