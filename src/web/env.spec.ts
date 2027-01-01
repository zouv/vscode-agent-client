import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { DEFAULT_WEB_HOST, DEFAULT_WEB_PORT, loadWebEnv, parseDotEnv, resolveWebConfig } from './env';

describe('web env loader', () => {
  it('parses KEY=VALUE lines, comments, exports, and quotes', () => {
    const parsed = parseDotEnv([
      '# comment',
      'VAC_WEB_PORT=18619',
      'export VAC_WEB_HOST="0.0.0.0"',
      'VAC_WEB_TOKEN=\'secret-123\'',
      'VAC_WEB_MODE=readonly # inline comment',
      'INVALID LINE',
    ].join('\n'));
    expect(parsed).toEqual({
      VAC_WEB_PORT: '18619',
      VAC_WEB_HOST: '0.0.0.0',
      VAC_WEB_TOKEN: 'secret-123',
      VAC_WEB_MODE: 'readonly',
    });
  });

  it('defaults to port 18619, 127.0.0.1, full mode when unset or invalid', () => {
    expect(resolveWebConfig({})).toEqual({
      port: DEFAULT_WEB_PORT,
      host: DEFAULT_WEB_HOST,
      token: '',
      mode: 'full',
      vacHome: undefined,
    });
    expect(resolveWebConfig({ VAC_WEB_PORT: '99999', VAC_WEB_MODE: 'invalid' }).port).toBe(18619);
    expect(resolveWebConfig({ VAC_WEB_PORT: '99999', VAC_WEB_MODE: 'invalid' }).mode).toBe('full');
  });

  it('reads .env from cwd while letting explicit process env override it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vac-web-env-'));
    try {
      writeFileSync(join(dir, '.env'), 'VAC_WEB_PORT=19000\nVAC_WEB_HOST=0.0.0.0\n', 'utf8');
      const merged = loadWebEnv(dir, { VAC_WEB_PORT: '18619' });
      const cfg = resolveWebConfig(merged);
      expect(cfg.port).toBe(18619);
      expect(cfg.host).toBe('0.0.0.0');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
