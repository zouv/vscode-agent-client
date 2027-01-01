import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME_BYTES = 16 * 1024 * 1024; // 16 MiB (allows pasted mobile images)

export interface WsConnection {
  readonly id: string;
  readonly open: boolean;
  send(payload: unknown): void;
  ping(): void;
  close(code?: number, reason?: string): void;
  onMessage(listener: (text: string) => void): void;
  onClose(listener: () => void): void;
}

export function computeAcceptKey(secKey: string): string {
  return createHash('sha1').update(secKey.trim() + WS_GUID).digest('base64');
}

export function encodeFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len <= 0xffff) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

export interface ParsedFrame {
  fin: boolean;
  opcode: number;
  payload: Buffer;
  consumed: number;
}

/** Decode one RFC 6455 frame from `buf`, or return null if incomplete. Throws on protocol violation. */
export function decodeFrame(buf: Buffer, requireMask = true): ParsedFrame | null {
  if (buf.length < 2) { return null; }
  const b0 = buf[0];
  const b1 = buf[1];
  const fin = (b0 & 0x80) !== 0;
  const opcode = b0 & 0x0f;
  const masked = (b1 & 0x80) !== 0;
  if (requireMask && !masked) {
    throw new Error('Client WebSocket frame must be masked');
  }
  let offset = 2;
  let length = b1 & 0x7f;
  if (length === 126) {
    if (buf.length < offset + 2) { return null; }
    length = buf.readUInt16BE(offset);
    offset += 2;
  } else if (length === 127) {
    if (buf.length < offset + 8) { return null; }
    const big = buf.readBigUInt64BE(offset);
    if (big > BigInt(MAX_FRAME_BYTES)) {
      throw new Error('WebSocket frame exceeds size limit');
    }
    length = Number(big);
    offset += 8;
  }
  if (length > MAX_FRAME_BYTES) {
    throw new Error('WebSocket frame exceeds size limit');
  }
  const maskLen = masked ? 4 : 0;
  if (buf.length < offset + maskLen + length) { return null; }
  const payload = Buffer.allocUnsafe(length);
  if (masked) {
    const mask = buf.subarray(offset, offset + 4);
    offset += 4;
    for (let i = 0; i < length; i++) {
      payload[i] = buf[offset + i] ^ mask[i & 3];
    }
  } else {
    buf.copy(payload, 0, offset, offset + length);
  }
  return { fin, opcode, payload, consumed: offset + length };
}

let connSeq = 0;

export function upgradeToWebSocket(req: IncomingMessage, socket: Duplex, head: Buffer): WsConnection | null {
  const key = req.headers['sec-websocket-key'];
  const upgrade = (req.headers.upgrade ?? '').toLowerCase();
  if (upgrade !== 'websocket' || typeof key !== 'string' || !key.trim()) {
    socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return null;
  }
  const accept = computeAcceptKey(key);
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n'
    + 'Upgrade: websocket\r\n'
    + 'Connection: Upgrade\r\n'
    + `Sec-WebSocket-Accept: ${accept}\r\n`
    + '\r\n',
  );

  const id = `ws-${++connSeq}`;
  let open = true;
  let buffer: Buffer = head.length > 0 ? Buffer.from(head) : Buffer.alloc(0);
  let fragOpcode: number | null = null;
  let fragChunks: Buffer[] = [];
  let fragBytes = 0;
  const messageListeners = new Set<(text: string) => void>();
  const closeListeners = new Set<() => void>();

  const finishClose = () => {
    if (!open) { return; }
    open = false;
    for (const listener of closeListeners) {
      try { listener(); } catch { /* ignore */ }
    }
    closeListeners.clear();
    messageListeners.clear();
  };

  const sendRaw = (opcode: number, data: Buffer) => {
    if (!open || socket.destroyed) { return; }
    try { socket.write(encodeFrame(opcode, data)); } catch { finishClose(); }
  };

  const close = (code = 1000, reason = '') => {
    if (!open) { return; }
    const reasonBuf = Buffer.from(reason, 'utf8');
    const body = Buffer.allocUnsafe(2 + reasonBuf.length);
    body.writeUInt16BE(code, 0);
    reasonBuf.copy(body, 2);
    sendRaw(0x8, body);
    socket.end();
    finishClose();
  };

  const processBuffer = () => {
    while (open && buffer.length > 0) {
      let frame: ParsedFrame | null;
      try {
        frame = decodeFrame(buffer, true);
      } catch {
        close(1002, 'Protocol error');
        return;
      }
      if (!frame) { return; }
      buffer = buffer.subarray(frame.consumed);

      if (frame.opcode === 0x8) {
        close(1000);
        return;
      }
      if (frame.opcode === 0x9) {
        sendRaw(0xa, frame.payload);
        continue;
      }
      if (frame.opcode === 0xa) {
        continue;
      }
      if (frame.opcode === 0x1 || frame.opcode === 0x2) {
        if (frame.fin) {
          if (frame.opcode === 0x1) {
            const text = frame.payload.toString('utf8');
            for (const listener of messageListeners) {
              try { listener(text); } catch { /* ignore */ }
            }
          }
        } else {
          fragOpcode = frame.opcode;
          fragChunks = [frame.payload];
          fragBytes = frame.payload.length;
        }
        continue;
      }
      if (frame.opcode === 0x0 && fragOpcode !== null) {
        fragBytes += frame.payload.length;
        if (fragBytes > MAX_FRAME_BYTES) {
          close(1009, 'Message too big');
          return;
        }
        fragChunks.push(frame.payload);
        if (frame.fin) {
          const full = Buffer.concat(fragChunks);
          const op = fragOpcode;
          fragOpcode = null;
          fragChunks = [];
          fragBytes = 0;
          if (op === 0x1) {
            const text = full.toString('utf8');
            for (const listener of messageListeners) {
              try { listener(text); } catch { /* ignore */ }
            }
          }
        }
      }
    }
  };

  socket.on('data', (chunk: Buffer) => {
    buffer = buffer.length > 0 ? Buffer.concat([buffer, chunk]) : chunk;
    processBuffer();
  });
  socket.on('close', finishClose);
  socket.on('end', finishClose);
  socket.on('error', finishClose);

  if (buffer.length > 0) { processBuffer(); }

  return {
    id,
    get open() { return open; },
    send(payload: unknown) {
      const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
      sendRaw(0x1, Buffer.from(text, 'utf8'));
    },
    ping() {
      sendRaw(0x9, Buffer.alloc(0));
    },
    close,
    onMessage(listener) { messageListeners.add(listener); },
    onClose(listener) { closeListeners.add(listener); },
  };
}
