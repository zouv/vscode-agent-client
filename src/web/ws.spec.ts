import { describe, expect, it } from 'vitest';

import { computeAcceptKey, decodeFrame, encodeFrame } from './ws';

function maskClientFrame(opcode: number, payload: Buffer, fin = true): Buffer {
  const mask = Buffer.from([0x12, 0x34, 0x56, 0x78]);
  const masked = Buffer.allocUnsafe(payload.length);
  for (let i = 0; i < payload.length; i++) {
    masked[i] = payload[i] ^ mask[i & 3];
  }
  const b0 = (fin ? 0x80 : 0) | (opcode & 0x0f);
  if (payload.length < 126) {
    return Buffer.concat([Buffer.from([b0, 0x80 | payload.length]), mask, masked]);
  }
  const header = Buffer.allocUnsafe(4);
  header[0] = b0;
  header[1] = 0x80 | 126;
  header.writeUInt16BE(payload.length, 2);
  return Buffer.concat([header, mask, masked]);
}

describe('RFC 6455 WebSocket codec', () => {
  it('computes the standard RFC 6455 accept key', () => {
    expect(computeAcceptKey('dGhlIHNhbXBsZSBub25jZQ==')).toBe('s3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
  });

  it('encodes server frames and decodes masked client frames including medium payloads', () => {
    const serverBuf = encodeFrame(0x1, Buffer.from('hello', 'utf8'));
    const decodedServer = decodeFrame(serverBuf, false);
    expect(decodedServer?.payload.toString('utf8')).toBe('hello');
    expect(decodedServer?.opcode).toBe(0x1);

    const mediumText = 'a'.repeat(300);
    const clientBuf = maskClientFrame(0x1, Buffer.from(mediumText, 'utf8'));
    expect(decodeFrame(clientBuf.subarray(0, 10), true)).toBeNull();
    const decoded = decodeFrame(clientBuf, true);
    expect(decoded?.payload.toString('utf8')).toBe(mediumText);
    expect(decoded?.consumed).toBe(clientBuf.length);
  });

  it('rejects unmasked client frames', () => {
    const unmasked = encodeFrame(0x1, Buffer.from('hi', 'utf8'));
    expect(() => decodeFrame(unmasked, true)).toThrow(/masked/);
  });
});
