// Public identifiers only. Never store masks, coin bits, input labels or signatures.
export function jobAttemptScope(session) {
  if (!/^0x[0-9a-fA-F]{40}$/.test(session.escrow)) throw new Error('Invalid escrow identity');
  const chain = BigInt(session.chainId), job = BigInt(session.jobId);
  if (chain <= 0n || job < 0n) throw new Error('Invalid job identity');
  return `${chain}:${session.escrow.toLowerCase()}:${job}`;
}
export class BrowserAttemptStore {
  #db;
  #participant;
  #jobKey;
  #expectedCount;
  constructor(participant, indexedDB = globalThis.indexedDB, jobScope) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(participant) || !indexedDB) throw new Error('Persistent attempt storage unavailable');
    this.#participant = participant.toLowerCase();
    if (jobScope !== undefined) {
      if (!/^[1-9][0-9]*:0x[0-9a-f]{40}:[0-9]+$/.test(jobScope)) throw new Error('Invalid job scope');
      this.#jobKey = 'job:' + this.#participant + ':' + jobScope;
    }
    this.#db = new Promise((resolve, reject) => {
      let abandoned = false;
      const request = indexedDB.open('private-tapeout-attempts-v1', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('attempts');
      request.onsuccess = () => { const db = request.result; if (abandoned) { db.close(); return; } db.onversionchange = () => db.close(); resolve(db); };
      request.onerror = () => { abandoned = true; reject(new Error('Cannot open attempt storage')); };
      request.onblocked = () => { abandoned = true; reject(new Error('Attempt storage blocked')); };
    });
    this.#db.catch(() => {}); // Errors still reject claim; avoid an unhandled opening rejection.
  }
  async count() {
    if (!this.#jobKey) throw new Error('Job history requires a job scope');
    const db = await this.#db;
    return new Promise((resolve, reject) => {
      const tx = db.transaction('attempts', 'readonly');
      const req = tx.objectStore('attempts').get(this.#jobKey);
      tx.oncomplete = () => {
        const count = req.result?.count ?? 0;
        if (!Number.isSafeInteger(count) || count < 0) reject(new Error('Invalid local attempt history'));
        else resolve(count);
      };
      tx.onerror = tx.onabort = () => reject(new Error('Cannot read local attempt history'));
    });
  }
  acknowledgePriorAttempts(count) {
    if (!Number.isSafeInteger(count) || count < 0 || count >= Number.MAX_SAFE_INTEGER) throw new Error('Invalid local attempt count');
    this.#expectedCount = count;
  }
  async claim(sessionHash) {
    if (!/^0x[0-9a-f]{64}$/.test(sessionHash)) throw new Error('Invalid attempt identity');
    const db = await this.#db;
    return new Promise((resolve, reject) => {
      const tx = db.transaction('attempts', 'readwrite');
      const records = tx.objectStore('attempts');
      let inserted = false, failure;
      const add = count => {
        const req = records.add({ attemptedAt: Date.now() }, this.#participant + ':' + sessionHash);
        req.onsuccess = () => {
          inserted = true;
          if (this.#jobKey) records.put({ count: count + 1 }, this.#jobKey);
        };
        req.onerror = event => {
          if (req.error?.name === 'ConstraintError') { event.preventDefault(); event.stopPropagation(); }
        };
      };
      if (this.#jobKey) {
        const req = records.get(this.#jobKey);
        req.onsuccess = () => {
          const count = req.result?.count ?? 0;
          if (!Number.isSafeInteger(count) || count < 0 || count !== this.#expectedCount) {
            failure = new Error('Local attempt history changed. Disconnect, review the retry warning and create a fresh session.');
            failure.code = 'ATTEMPT_HISTORY_CHANGED';
            tx.abort(); return;
          }
          add(count);
        };
      } else add();
      tx.oncomplete = () => resolve(inserted);
      tx.onerror = tx.onabort = () => reject(failure ?? new Error('Cannot persist attempt')); // Fail closed.
    });
  }
  async close() { (await this.#db).close(); }
}
