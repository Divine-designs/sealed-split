// One reliable ordered RTCDataChannel multiplexes the two backend streams.
export const CHUNK_BYTES = 16384;
export const MAX_BYTES = 64 * 1024 * 1024;
export function encodeFrames(channel, data, firstSequence) {
  if (!['a', 'b'].includes(channel) || !(data instanceof Uint8Array) || !data.length || data.length > MAX_BYTES ||
      !Number.isSafeInteger(firstSequence) || firstSequence < 0) throw new Error('Invalid protocol frame');
  const frames = [];
  for (let offset = 0; offset < data.length; offset += CHUNK_BYTES) {
    const payload = data.subarray(offset, offset + CHUNK_BYTES), frame = new Uint8Array(payload.length + 5);
    frame[0] = channel === 'a' ? 0 : 1;
    const seq = firstSequence + frames.length;
    if (seq > 0xffffffff) throw new Error('Sequence exhausted');
    new DataView(frame.buffer).setUint32(1, seq);
    frame.set(payload, 5); frames.push(frame);
  }
  return frames;
}
export function decodeFrame(buffer, expectedSequence) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 6 || buffer.byteLength > CHUNK_BYTES + 5) throw new Error('Invalid frame length');
  const frame = new Uint8Array(buffer);
  if (frame[0] > 1 || new DataView(buffer).getUint32(1) !== expectedSequence) throw new Error('Invalid frame sequence/channel');
  return { channel: frame[0] ? 'b' : 'a', data: frame.slice(5) };
}
export function stringifySignal(signal) { return JSON.stringify(signal, (_, v) => typeof v === 'bigint' ? String(v) : v); }
export function parseSignal(text) {
  if (typeof text !== 'string' || text.length > 100000) throw new Error('Invitation too large');
  const signal = JSON.parse(text);
  if (!signal || signal.version !== 1 || !['offer', 'answer'].includes(signal.kind) ||
      Object.keys(signal).sort().join(',') !== 'approval,description,kind,session,version' ||
      signal.description?.type !== signal.kind) throw new Error('Invalid invitation');
  return signal;
}
