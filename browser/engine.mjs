import workerCode from '../.research/browser-deps/node_modules/emp-wasm/dist/src/ts/workerCode.js';

// Backend computation is unmodified emp-wasm 0.3.2, pinned by published integrity.
// Only transport/lifecycle validation lives here. No remote authentication yet.
let workerURL;
const MAX_CHANNEL_BYTES = 16 * 1024 * 1024;
const MAX_TOTAL_BYTES = 64 * 1024 * 1024;

// outputCheck 'posted-price' enforces the settlement circuit's one-hot result; 'none' is for other circuits.
export function startParty({ party, compiled, ownBits, send, timeoutMs = 30000, workerSource = workerCode, outputCheck = 'posted-price' }) {
  if (outputCheck !== 'posted-price' && outputCheck !== 'none') throw new Error('Invalid output check');
  if (party !== 0 && party !== 1) throw new Error('Invalid party');
  if (!(ownBits instanceof Uint8Array) || ownBits.length !== compiled.inputBitsPerParty[party] ||
      ownBits.some(x => x !== 0 && x !== 1)) throw new Error('Invalid private input');
  const customURL = workerSource === workerCode ? null : URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
  workerURL ??= URL.createObjectURL(new Blob([workerCode], { type: 'text/javascript' }));
  const worker = new Worker(customURL ?? workerURL, { type: 'module', name: `private-party-${party}` });
  const queues = { a: [], b: [] }, sizes = { a: 0, b: 0 }, pending = { a: [], b: [] };
  let stopped = false, sentBytes = 0, receivedBytes = 0, resolve, reject;
  const result = new Promise((a, b) => { resolve = a; reject = b; });
  const started = performance.now();
  const cleanup = () => {
    stopped = true; clearTimeout(timer); worker.terminate();
    if (customURL) URL.revokeObjectURL(customURL);
    for (const channel of ['a', 'b']) { queues[channel] = []; pending[channel] = []; sizes[channel] = 0; }
  };
  const fail = error => { if (!stopped) { cleanup(); reject(error instanceof Error ? error : new Error(String(error))); } };
  const timer = setTimeout(() => fail(new Error('Private execution timed out')), timeoutMs);
  const checkChannel = channel => { if (channel !== 'a' && channel !== 'b') throw new Error('Invalid protocol channel'); };
  const pump = channel => {
    while (!stopped && pending[channel].length && sizes[channel] >= pending[channel][0].min_len) {
      const request = pending[channel].shift();
      const count = Math.min(sizes[channel], request.max_len);
      const data = new Uint8Array(count);
      let offset = 0;
      while (offset < count) {
        const head = queues[channel][0], n = Math.min(head.length, count - offset);
        data.set(head.subarray(0, n), offset); offset += n;
        if (n === head.length) queues[channel].shift(); else queues[channel][0] = head.subarray(n);
      }
      sizes[channel] -= count;
      worker.postMessage({ type: 'io_recv_response', id: request.id, data }, [data.buffer]);
    }
  };
  worker.onerror = () => fail(new Error('Private worker failed'));
  worker.onmessageerror = () => fail(new Error('Invalid worker message'));
  worker.onmessage = event => {
    if (stopped) return;
    try {
      const m = event.data;
      if (m.type === 'io_send') {
        checkChannel(m.channel);
        if (m.toParty !== 1 - party || !(m.data instanceof Uint8Array)) throw new Error('Invalid recipient/payload');
        sentBytes += m.data.length;
        if (sentBytes > MAX_TOTAL_BYTES) throw new Error('Protocol send limit exceeded');
        send(m.channel, m.data);
      } else if (m.type === 'io_recv') {
        checkChannel(m.channel);
        if (m.fromParty !== 1 - party || !Number.isInteger(m.id) ||
            !Number.isInteger(m.min_len) || !Number.isInteger(m.max_len) || m.min_len < 0 ||
            m.max_len < m.min_len || m.max_len > MAX_CHANNEL_BYTES || pending[m.channel].length > 1024) {
          throw new Error('Invalid receive request');
        }
        pending[m.channel].push(m); pump(m.channel);
      } else if (m.type === 'result') {
        const output = m.result;
        if (!(output instanceof Uint8Array) || output.length !== compiled.outputCount || output.some(x => x > 1)) {
          throw new Error('Invalid circuit output');
        }
        if (outputCheck === 'posted-price') for (let i = 0; i < output.length; i += 5) {
          if (output.slice(i + 1, i + 5).reduce((sum, b) => sum + b, 0) !== output[i]) throw new Error('Invalid one-hot result');
        }
        const stats = { elapsedMs: performance.now() - started, sentBytes, receivedBytes };
        cleanup(); resolve({ output: Array.from(output), ...stats });
      } else if (m.type === 'error') {
        // Backend diagnostics may contain internal details: don't expose raw logs/input dumps.
        throw new Error('Private backend rejected the computation');
      } else if (m.type !== 'log') throw new Error('Unexpected worker message');
    } catch (error) { fail(error); }
  };
  const input = Uint8Array.from(ownBits);
  worker.postMessage({ type: 'start', party, size: 2, circuitBinary: compiled.binary,
    inputBits: input, inputBitsPerParty: compiled.inputBitsPerParty, mode: 'mpc' }, [input.buffer]);
  return { result, cancel: () => fail(new Error('Private execution cancelled')), receive(channel, data) {
    if (stopped) return;
    try {
      checkChannel(channel);
      if (!(data instanceof Uint8Array)) throw new Error('Invalid transport data');
      receivedBytes += data.length;
      if (receivedBytes > MAX_TOTAL_BYTES || sizes[channel] + data.length > MAX_CHANNEL_BYTES) throw new Error('Protocol receive limit exceeded');
      if (data.length) { queues[channel].push(Uint8Array.from(data)); sizes[channel] += data.length; }
      pump(channel);
    } catch (error) { fail(error); }
  } };
}
