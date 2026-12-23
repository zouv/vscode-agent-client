import { describe, expect, it } from 'vitest';
import { adapterPinForSpec, ADAPTER_PINS, pinnedInstallSpec } from './AdapterPins';

describe('adapter pins', () => {
  it('maps the default fork specs to their pinned commits', () => {
    const claude = adapterPinForSpec('github:zouv/claude-agent-acp#main');
    expect(claude?.version).toBe('0.119.2');
    expect(pinnedInstallSpec('github:zouv/claude-agent-acp#main'))
      .toBe(`github:zouv/claude-agent-acp#${claude!.commit}`);
    const codex = adapterPinForSpec('github:zouv/codex-acp');
    expect(codex?.version).toBe('2.17.0');
    expect(pinnedInstallSpec('github:zouv/codex-acp#HEAD'))
      .toBe(`github:zouv/codex-acp#${codex!.commit}`);
  });

  it('leaves explicit commits, other refs and other repos untouched', () => {
    expect(adapterPinForSpec('github:zouv/codex-acp#0123456789abcdef0123456789abcdef01234567')).toBeUndefined();
    expect(pinnedInstallSpec('github:zouv/codex-acp#v2.17.0')).toBe('github:zouv/codex-acp#v2.17.0');
    expect(adapterPinForSpec('github:someone/else#main')).toBeUndefined();
    expect(adapterPinForSpec('@agentclientprotocol/codex-acp@2.17.0')).toBeUndefined();
  });

  it('pins every configured fork commit as a full 40-hex sha', () => {
    expect(ADAPTER_PINS.length).toBeGreaterThan(0);
    for (const pin of ADAPTER_PINS) {
      expect(pin.commit).toMatch(/^[0-9a-f]{40}$/);
      expect(pin.version).toMatch(/^\d+\.\d+\.\d+/);
    }
  });
});
