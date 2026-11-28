// Small transactional IndexedDB boundary double. Serializes transactions and
// rolls back failed writes. Browser behavior still needs independent validation.
export function fakeIndexedDB() {
  let records = new Map(), running = false, failPut = false;
  const transactions = [];
  function startNext() {
    if (running || !transactions.length) return;
    running = true;
    const run = transactions.shift();
    run(() => { running = false; queueMicrotask(startNext); });
  }
  const db = { close() {}, transaction(_name, mode) {
    let active = false, ended = false, working, finish;
    const pending = [];
    const tx = { abort() {
      if (ended) return;
      ended = true; queueMicrotask(() => { tx.onabort?.(); finish?.(); });
    }, objectStore() { return {
      get: key => request('get', key),
      add: (value, key) => request('add', key, value),
      put: (value, key) => request('put', key, value),
    }; } };
    function request(type, key, value) {
      if (ended) throw new Error('Transaction inactive');
      const req = {};
      pending.push(() => {
        if (type === 'put' && failPut) { failPut = false; req.error = { name: 'QuotaExceededError' }; }
        else if (type === 'add' && working.has(key)) req.error = { name: 'ConstraintError' };
        else if (type === 'get') req.result = structuredClone(working.get(key));
        else working.set(key, structuredClone(value));
        if (req.error) {
          let prevented = false;
          req.onerror?.({ preventDefault() { prevented = true; }, stopPropagation() {} });
          if (!prevented) tx.abort();
        } else req.onsuccess?.();
      });
      if (active) queueMicrotask(pump);
      return req;
    }
    function pump() {
      if (ended) return;
      if (pending.length) { pending.shift()(); queueMicrotask(pump); return; }
      ended = true;
      if (mode === 'readwrite') records = working;
      tx.oncomplete?.(); finish();
    }
    transactions.push(done => { finish = done; active = true; working = new Map(records); queueMicrotask(pump); });
    queueMicrotask(startNext);
    return tx;
  } };
  return {
    open() { const req = { result: db }; queueMicrotask(() => req.onsuccess?.()); return req; },
    failNextPut() { failPut = true; },
    records() { return structuredClone([...records]); },
  };
}
