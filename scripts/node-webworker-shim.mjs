// TEST ONLY: runs the same published worker source in Node worker_threads.
// This is not a browser or a production browser polyfill.
import { Worker as NodeWorker } from 'node:worker_threads';
import { resolveObjectURL } from 'node:buffer';

const boot = `
import { parentPort, workerData } from 'node:worker_threads';
globalThis.onmessage = null;
globalThis.postMessage = message => parentPort.postMessage(message);
const waiting = []; let ready = false;
parentPort.on('message', data => ready ? globalThis.onmessage({data}) : waiting.push(data));
await import('data:text/javascript;base64,' + Buffer.from(workerData.source).toString('base64'));
ready = true;
for (const data of waiting) globalThis.onmessage({data});
`;

export class NodeWebWorker {
  #worker;
  #queue = [];
  #stopped = false;
  onmessage;
  onerror;
  onmessageerror;
  constructor(url) {
    resolveObjectURL(url).text().then(source => {
      if (this.#stopped) return;
      const worker = this.#worker = new NodeWorker(new URL('data:text/javascript;base64,' + Buffer.from(boot).toString('base64')),
        { workerData: { source }, stdout: true, stderr: true });
      worker.on('message', data => this.onmessage?.({ data }));
      worker.on('error', error => this.onerror?.(error));
      worker.on('messageerror', error => this.onmessageerror?.(error));
      // Never forward raw backend logs, which are not an application telemetry API.
      worker.stdout.resume(); worker.stderr.resume();
      for (const message of this.#queue) worker.postMessage(message);
      this.#queue = [];
    }).catch(error => this.onerror?.(error));
  }
  postMessage(message, transfer = []) {
    const copy = structuredClone(message, { transfer });
    if (this.#worker) this.#worker.postMessage(copy); else this.#queue.push(copy);
  }
  terminate() { this.#stopped = true; this.#queue = []; this.#worker?.terminate(); }
}
