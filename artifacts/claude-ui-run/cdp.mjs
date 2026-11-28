// Minimal Chrome DevTools Protocol client (Node 22 global WebSocket, no packages).
export async function connect(port) {
  const info = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
  let id = 0; const pending = new Map(); const listeners = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const { ok, bad } = pending.get(d.id); pending.delete(d.id); d.error ? bad(new Error(JSON.stringify(d.error))) : ok(d.result); }
    else listeners.forEach((l) => l(d));
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, bad) => { const i = ++id; pending.set(i, { ok, bad }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
  async function page(url, init) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const logs = [];
    listeners.push((d) => {
      if (d.sessionId !== sessionId) return;
      if (d.method === 'Runtime.consoleAPICalled') logs.push(d.params.type + ': ' + d.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
      if (d.method === 'Runtime.exceptionThrown') logs.push('EXCEPTION: ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text));
    });
    const thrown = []; const hooks = {};
    listeners.push((d) => {
      if (d.sessionId !== sessionId || d.method !== 'Debugger.paused') return;
      const f = d.params.callFrames?.[0];
      thrown.push({ what: (d.params.data?.description || d.params.data?.value || d.params.reason || '').split('\n')[0].slice(0, 220),
        where: f ? `${f.functionName || '(anonymous)'} @ line ${f.location.lineNumber}:${f.location.columnNumber}` : '' });
      Promise.resolve(hooks.onPaused?.(d.params, (expression) => send('Debugger.evaluateOnCallFrame', { callFrameId: d.params.callFrames[0].callFrameId, expression, returnByValue: true }, sessionId))).catch(() => {}).finally(() => send('Debugger.resume', {}, sessionId).catch(() => {}));
    });
    const catchThrows = async () => { await send('Debugger.enable', {}, sessionId); await send('Debugger.setPauseOnExceptions', { state: 'all' }, sessionId); };
    await send('Runtime.enable', {}, sessionId); await send('Page.enable', {}, sessionId);
    if (init) await send('Page.addScriptToEvaluateOnNewDocument', { source: init }, sessionId);
    await send('Page.navigate', { url }, sessionId);
    const ev = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
      if (r.exceptionDetails) throw new Error('page error: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
      return r.result.value;
    };
    const waitFor = async (expression, ms = 60000, every = 250) => {
      const t0 = Date.now();
      for (;;) { const v = await ev(expression).catch(() => undefined); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout waiting for: ' + expression); await new Promise((r) => setTimeout(r, every)); }
    };
    return { ev, waitFor, logs, sessionId, targetId, thrown, catchThrows, hooks };
  }
  return { send, page, version: info.Browser, close: () => ws.close() };
}
