// "Check a deal" page: two people check whether every term of a deal fits, without showing each
// other any number. The terms become one NAND circuit in TapeOut's format; the two browsers run it
// with the same private engine the settlement app uses. No wallet, no chain writes, no money.
// "By link" joins two browsers directly. "Both sides here" shows the engine, not privacy.
import { startParty } from './engine.mjs';
import { compileCircuit } from '../src/bristol.mjs';
import { templates, checkQuestion, questionCircuit, answerBits, readQuestion, NUMBER_MAX, MAX_TERMS } from '../src/circuits.mjs';
import { encodeFrames, decodeFrame } from './peer-wire.mjs';
import { parseInviteLink, openInviteChannel, checkInviteService } from './invite-channel.mjs';
import { PUBLIC_STUN } from './connection-config.mjs';
import { loadSiteDeployment } from './site-config.mjs';
import { circuitHash, termsHash, receiptHash, receiptTypedData, recordCall, lookupCall, readLookup, makeProof, checkProofShape } from '../src/deal-record.mjs';

const $ = id => document.getElementById(id);
const XLAYER_RPC = 'https://rpc.xlayer.tech';
const make = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text !== undefined) n.textContent = text; return n; };
const say = text => { $('status').textContent = text; };
const stage = name => { document.body.dataset.stage = name; window.scrollTo(0, 0); };
const picked = name => document.querySelector(`input[name="${name}"]:checked`)?.value;
let chosen, role = 0, channel, peer, running = false;

// ---- circuits read from X Layer ---------------------------------------------------------------
const word = n => BigInt(n).toString(16).padStart(64, '0');
async function ethCall(to, data) {
  const response = await fetch(XLAYER_RPC, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to, data }, 'latest'] }),
    cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000) });
  const answer = await response.json();
  if (answer.error || typeof answer.result !== 'string' || !/^0x[0-9a-f]*$/i.test(answer.result)) throw new Error('X Layer could not read that circuit. Check the address and the number.');
  return answer.result.slice(2);
}
// circuitInfo(uint256) and netlist(uint256) on the circuit's processor.
export async function loadChainCircuit(processor, circuitId) {
  if (!/^0x[0-9a-fA-F]{40}$/.test(processor) || !/^(0|[1-9][0-9]{0,8})$/.test(String(circuitId))) throw new Error('Enter a processor address and a circuit number.');
  const info = await ethCall(processor, '0x084d60f1' + word(circuitId));
  if (info.length < 256) throw new Error('That processor has no circuit with this number.');
  const [nIn, nOut, nState, gates] = [0, 1, 2, 3].map(i => Number(BigInt('0x' + info.slice(i * 64, i * 64 + 64))));
  if (nState !== 0) throw new Error('This circuit has memory (latches). Only pure-logic circuits can be run privately today.');
  if (nIn < 2 || nIn > 64 || nOut < 1 || nOut > 64 || gates < 1 || gates > 5000) throw new Error('This page handles circuits with 2 to 64 inputs, up to 64 outputs and up to 5,000 gates.');
  const raw = await ethCall(processor, '0x3fc4be56' + word(circuitId));
  const length = Number(BigInt('0x' + raw.slice(64, 128)));
  if (length !== gates * 7 || raw.length < 128 + length * 2) throw new Error('The circuit data on chain does not match its description.');
  const netlist = Uint8Array.from(raw.slice(128, 128 + length * 2).match(/../g), x => parseInt(x, 16));
  for (let o = 0; o < netlist.length; o += 7) if (netlist[o] !== 0) throw new Error('This circuit uses a gate type other than NAND (a reference or a latch). Only NAND circuits can be run privately today.');
  return { nIn, nOut, netlist, gates };
}

// ---- what is being asked ----------------------------------------------------------------------
// One shape for both kinds: fields[person] lists what that person types; read(output) words the result.
function describe(what, chainCircuit) {
  if (what.kind === 'question') {
    const q = checkQuestion(what.question), circuit = questionCircuit(q);
    return { what: { kind: 'question', question: q }, circuit, split: circuit.split, title: q.title, people: q.people, question: q,
      about: q.terms.length === 1 ? 'One term.' : `${q.terms.length} terms, checked together.`,
      fields: [0, 1].map(person => q.terms.map(t => ({ label: t.label, prompt: t.asks[person], type: t.type }))),
      bits: (person, values) => Uint8Array.from(answerBits(q, values)),
      read: output => readQuestion(q, output) };
  }
  const split = what.split, circuit = chainCircuit, count = [split, circuit.nIn - split];
  return { what, circuit, split, title: `Circuit ${what.circuitId} on X Layer`, people: ['First person', 'Second person'],
    about: `${circuit.gates} gates, ${circuit.nIn} inputs, ${circuit.nOut} outputs, read from processor ${what.processor.slice(0, 6)}…${what.processor.slice(-4)}. The first ${split} inputs belong to the first person.`,
    fields: [0, 1].map(person => Array.from({ length: count[person] }, (_, i) => ({ label: `Input ${(person ? split : 0) + i + 1}`, prompt: '', type: 'bit' }))),
    bits: (person, values) => Uint8Array.from(values),
    read: output => ({ fits: null, headline: 'Output bits, in the circuit’s order: ' + output.join(' '), terms: null }) };
}
async function resolve(what) {
  if (what?.kind === 'question') return describe(what);
  if (what?.kind !== 'chain' || !Number.isInteger(what.split)) throw new Error('This link asks for something this page does not understand.');
  const circuit = await loadChainCircuit(what.processor, what.circuitId);
  if (what.split < 1 || what.split >= circuit.nIn) throw new Error('The split must leave each person at least one input.');
  return describe(what, circuit);
}

// ---- answers ----------------------------------------------------------------------------------
function inputFields(target, d, person) {
  target.replaceChildren();
  const bits = make('div', 'bits');
  d.fields[person].forEach((f, i) => {
    if (f.type === 'number') {
      const label = make('label', 'field'), input = make('input');
      input.type = 'text'; input.inputMode = 'numeric'; input.autocomplete = 'off'; input.dataset.i = String(i);
      label.append(make('span', '', f.label), make('small', '', f.prompt), input); target.append(label);
    } else if (f.type === 'yes') {
      target.append(make('p', 'fieldname', f.prompt));
      for (const [value, text] of [['1', 'Yes'], ['0', 'No']]) {
        const row = make('label', 'opt'), radio = make('input'); radio.type = 'radio'; radio.name = `${target.id}-${i}`; radio.value = value; radio.dataset.i = String(i);
        row.append(radio, make('span', 'dot'), make('span', '', text)); target.append(row);
      }
    } else {
      const row = make('label', 'tick'), box = make('input'); box.type = 'checkbox'; box.dataset.i = String(i);
      row.append(box, make('span', 'box'), make('span', '', f.label)); bits.append(row);
    }
  });
  if (bits.children.length) target.append(bits);
}
function readAnswers(target, d, person) {
  const values = d.fields[person].map((f, i) => {
    if (f.type === 'number') {
      const typed = target.querySelector(`input[data-i="${i}"]`).value.replace(/[,\s]/g, '');
      if (!/^[0-9]{1,7}$/.test(typed) || Number(typed) > NUMBER_MAX) throw new Error(`“${f.label}” needs a whole number from 0 to ${NUMBER_MAX.toLocaleString('en-US')}.`);
      return Number(typed);
    }
    if (f.type === 'yes') {
      const choice = target.querySelector(`input[data-i="${i}"]:checked`);
      if (!choice) throw new Error('Choose yes or no.');
      return Number(choice.value);
    }
    return Number(target.querySelector(`input[data-i="${i}"]`).checked);
  });
  return d.bits(person, values);
}

// ---- running ----------------------------------------------------------------------------------
async function fingerprint(circuit) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', circuit.netlist));
  return Array.from(digest.slice(0, 8), b => b.toString(16).padStart(2, '0')).join('');
}
async function showResult(d, output, stats, mode) {
  const result = d.read(output);
  $('result-title').textContent = result.headline;
  $('outcome').classList.toggle('plain', result.fits === false);
  $('result-kept').textContent = mode === 'solo'
    ? 'Both sets of answers were typed into this browser, so this run shows the engine working, not privacy between two people. Use a link with someone else for that.'
    : 'Their answers never reached this browser in readable form, and yours never reached theirs.';
  const terms = $('result-terms'); terms.replaceChildren(); terms.hidden = !result.terms;
  for (const t of result.terms ?? []) { const row = make('li', t.fits ? 'ok' : ''); row.append(make('span', '', t.label), make('span', 'm', t.fits ? 'Fits' : 'Does not fit')); terms.append(row); }
  $('result-facts').replaceChildren(...[['The check', d.title], ['As a TapeOut circuit', `${d.circuit.gates} NAND gates, ${d.circuit.nIn} inputs, ${d.circuit.nOut} ${d.circuit.nOut === 1 ? 'output' : 'outputs'}`],
    ['Circuit fingerprint', await fingerprint(d.circuit)], ['Time', stats.elapsedMs < 1000 ? 'under a second' : Math.round(stats.elapsedMs / 1000) + ' seconds'],
    ['Scrambled data exchanged', Math.round((stats.sentBytes + stats.receivedBytes) / 1024).toLocaleString('en-US') + ' KiB']].map(([k, v]) => { const row = make('div'); row.append(make('dt', '', k), make('dd', '', v)); return row; }));
  $('to-escrow').hidden = result.fits !== true; $('keep').hidden = true;
  say(''); stage('result');
}
function runOver(link, party, compiled, ownBits) {
  let sent = 0, received = 0;
  const p = startParty({ party, compiled, ownBits, timeoutMs: 120000, outputCheck: 'none',
    send(name, data) { const frames = encodeFrames(name, data, sent); sent += frames.length; for (const frame of frames) link.dc.send(frame); } });
  link.onFrame = data => { try { const frame = decodeFrame(data, received++); p.receive(frame.channel, frame.data); } catch { p.cancel(); } };
  link.dc.onclose = () => p.cancel();
  return p.result;
}
async function connection() {
  if (!globalThis.RTCPeerConnection) throw new Error('This browser cannot open a direct connection. Try a current Chrome, Edge, Brave, Firefox or Safari.');
  const pc = new RTCPeerConnection({ iceServers: [{ urls: PUBLIC_STUN }] });
  const dc = pc.createDataChannel('sealed-try-v1', { negotiated: true, id: 0, ordered: true });
  dc.binaryType = 'arraybuffer';
  const opened = new Promise((ok, bad) => { dc.onopen = ok; setTimeout(() => bad(new Error('The two browsers could not connect directly. Some networks block this. Try another network.')), 90000); });
  const describeLocal = async kind => {
    await pc.setLocalDescription(await (kind === 'offer' ? pc.createOffer() : pc.createAnswer()));
    if (pc.iceGatheringState !== 'complete') await new Promise(done => { const timer = setTimeout(done, 4000);
      pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(timer); done(); } }); });
    return { type: pc.localDescription.type, sdp: pc.localDescription.sdp };
  };
  // Binary messages are the private computation. Short text messages come after it, for the optional record.
  const link = { pc, dc, opened, describeLocal, onFrame: null, notes: [], onNote: null, close() { try { dc.close(); pc.close(); } catch {} },
    tell(note) { if (dc.readyState === 'open') dc.send(JSON.stringify(note)); } };
  dc.onmessage = event => {
    if (typeof event.data !== 'string') { link.onFrame?.(event.data); return; }
    if (event.data.length > 4000) return;
    try { const note = JSON.parse(event.data); if (note && typeof note.t === 'string') { link.notes.push(note); link.onNote?.(); } } catch {}
  };
  return link;
}
async function guarded(fn) {
  if (running) return; running = true; document.body.setAttribute('aria-busy', 'true');
  try { await fn(); } catch (error) { say(String(error?.message ?? error).slice(0, 300)); if (document.body.dataset.stage === 'run') stage(role === 0 ? 'input' : 'join'); }
  finally { running = false; document.body.setAttribute('aria-busy', 'false'); }
}
async function hostByLink(d) {
  const mine = readAnswers($('input-a'), d, 0);
  const compiled = compileCircuit(d.circuit, { split: d.split });
  await checkInviteService(location.href);
  peer?.close(); peer = await connection();
  channel = await openInviteChannel({ pageUrl: location.href });
  await channel.send('offer', { v: 1, what: d.what, description: await peer.describeLocal('offer') });
  $('share-link').value = channel.link.replace('/app.html#', '/try.html#');
  $('share-circuit').textContent = `Your terms are now one circuit of ${d.circuit.gates} NAND gates, fingerprint ${await fingerprint(d.circuit)}. The other person’s browser builds the same circuit from the same terms.`;
  say('Your answers are locked in this browser. Send the link.'); stage('share');
  const active = peer;
  (async () => {
    const answer = await channel.waitFor('answer', Date.now() + 25 * 60 * 1000);
    if (answer?.v !== 1 || answer.description?.type !== 'answer') throw new Error('The reply to this link was not valid.');
    await active.pc.setRemoteDescription(answer.description);
    say('The other person has answered. Connecting.'); await active.opened; stage('run'); say('Running the circuit on both sets of answers.');
    const { output, ...stats } = await runOver(active, 0, compiled, mine);
    await showResult(d, output, stats, 'link'); keepRecord(active, d, output, 0);
  })().catch(error => { if (peer === active) { say(String(error?.message ?? error).slice(0, 300)); if (document.body.dataset.stage === 'run') stage('share'); } });
}
async function guestRun(d, offer) {
  const mine = readAnswers($('input-b'), d, 1);
  const compiled = compileCircuit(d.circuit, { split: d.split });
  peer?.close(); peer = await connection();
  await peer.pc.setRemoteDescription(offer.description);
  await channel.send('answer', { v: 1, description: await peer.describeLocal('answer') });
  stage('run'); say('Connecting to the other person.'); await peer.opened; say('Running the circuit on both sets of answers.');
  const { output, ...stats } = await runOver(peer, 1, compiled, mine);
  await showResult(d, output, stats, 'link'); keepRecord(peer, d, output, 1);
}
async function solo(d) {
  const a = readAnswers($('input-a'), d, 0), b = readAnswers($('input-b'), d, 1);
  const compiled = compileCircuit(d.circuit, { split: d.split }), parties = [];
  stage('run'); say('Running the circuit on both sets of answers.');
  for (let party = 0; party < 2; party++) parties.push(startParty({ party, compiled, ownBits: party ? b : a, timeoutMs: 60000, outputCheck: 'none',
    send(name, data) { const copy = Uint8Array.from(data); queueMicrotask(() => parties[1 - party].receive(name, copy)); } }));
  try { const [{ output, ...stats }] = await Promise.all(parties.map(p => p.result)); await showResult(d, output, stats, 'solo'); }
  finally { parties.forEach(p => p.cancel()); }
}

// ---- a permanent record -----------------------------------------------------------------------
// After a check by link, both people may sign the result. One fingerprint goes on chain. It shows
// that two wallets signed the same result and when, not the terms, the answer or any number.
const hex32 = () => '0x' + Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
const isAddress = a => typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a);
const short = a => a.slice(0, 6) + '…' + a.slice(-4);
async function chainRead(config, method, params) {
  const response = await fetch(config.rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000) });
  const answer = await response.json();
  if (answer.error) throw new Error(String(answer.error.message ?? 'The network refused the request').slice(0, 200));
  return answer.result;
}
const lookup = async (config, receipt) => readLookup(await chainRead(config, 'eth_call', [{ to: config.record, data: lookupCall(receipt) }, 'latest']));
async function siteConfig() { try { const c = await loadSiteDeployment(location.href); return c.record ? c : null; } catch { return null; } }
function setRow(id, done, text) { const row = $(id); row.classList.toggle('ok', done); row.children[1].textContent = text; }
function showProof(proof) {
  const text = JSON.stringify(proof, null, 1); $('proof-text').value = text;
  $('proof-download').href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); $('keep-proof').hidden = false;
}
async function keepRecord(link, d, output, party) {
  const config = await siteConfig(); if (!config || peer !== link) return;
  const chainName = config.chainId === 196n ? 'X Layer' : 'the test chain';
  const state = { salt: null, mine: null, theirs: null, mySig: null, theirSig: null, tx: null, done: false };
  const wallet = () => { const w = window.ethereum ?? window.okxwallet; if (!w?.request) throw new Error('No wallet was found in this browser. Install OKX Wallet or MetaMask to sign the record.'); return w; };
  const pair = () => party === 0 ? [state.mine, state.theirs] : [state.theirs, state.mine];
  const receipt = () => receiptHash({ circuit: circuitHash(d.circuit), terms: termsHash(d.what), output, salt: state.salt });
  const proof = () => { const [first, second] = pair(); return makeProof({ chainId: config.chainId, contract: config.record, what: d.what, circuit: d.circuit, output, salt: state.salt, first, second, transaction: state.tx }); };
  const paint = () => {
    const both = state.mine && state.theirs && state.salt, ready = state.mySig && state.theirSig;
    setRow('keep-mine', !!state.mySig, state.mySig ? 'Signed' : state.mine ? 'Wallet connected' : 'Not yet');
    setRow('keep-theirs', !!state.theirSig, state.theirSig ? 'Signed' : state.theirs ? 'Wallet connected' : 'Not yet');
    setRow('keep-chain', state.done, state.done ? 'Recorded' : state.tx ? 'Sent, waiting' : 'Not yet');
    $('keep-sign').hidden = !!state.mySig; $('keep-sign').disabled = !!state.mine && !both;
    $('keep-sign').textContent = !state.mine ? 'Connect my wallet' : both ? 'Sign the result' : 'Waiting for their wallet';
    $('keep-send').hidden = !ready || state.done;
    if (state.done) $('keep-note').textContent = `Recorded on ${chainName}. Keep the record below: it is the only way to show later what the fingerprint stands for.`;
    else if (ready) $('keep-note').textContent = 'Both signatures are in. Either of you can now put the fingerprint on ' + chainName + '. It costs a small network fee.';
    else if (state.mySig) $('keep-note').textContent = 'Your signature is in. Waiting for theirs.';
  };
  const finished = async () => { const found = await lookup(config, receipt()); if (!found) return false; state.done = true; paint(); showProof(proof()); return true; };
  link.onNote = () => {
    while (link.notes.length) {
      const n = link.notes.shift();
      if (n.t === 'salt' && party === 1 && !state.salt && /^0x[0-9a-f]{64}$/.test(n.salt)) state.salt = n.salt;
      else if (n.t === 'address' && !state.theirs && isAddress(n.address)) state.theirs = n.address;
      else if (n.t === 'sig' && !state.theirSig && typeof n.signature === 'string' && /^0x[0-9a-fA-F]{2,2000}$/.test(n.signature)) state.theirSig = n.signature;
      else if (n.t === 'tx' && typeof n.hash === 'string' && /^0x[0-9a-f]{64}$/.test(n.hash)) { state.tx = n.hash; guarded(async () => { for (let i = 0; i < 40 && !(await finished()); i++) await new Promise(r => setTimeout(r, 1500)); }); }
    }
    paint();
  };
  if (party === 0) { state.salt = hex32(); link.tell({ t: 'salt', salt: state.salt }); }
  $('keep-sign').onclick = () => guarded(async () => {
    const w = wallet();
    if (!state.mine) {
      const accounts = await w.request({ method: 'eth_requestAccounts' });
      if (!isAddress(accounts?.[0])) throw new Error('No wallet account was selected.');
      if (BigInt(await w.request({ method: 'eth_chainId' })) !== config.chainId) throw new Error(`Switch your wallet to ${chainName} and try again.`);
      state.mine = accounts[0]; link.tell({ t: 'address', address: state.mine }); say('Wallet connected. Nothing has been signed yet.'); paint(); return;
    }
    const [first, second] = pair();
    if (first.toLowerCase() === second.toLowerCase()) throw new Error('The two of you must use different wallets.');
    const typed = receiptTypedData({ chainId: config.chainId, contract: config.record, receipt: receipt(), first, second });
    say('Check the request in your wallet. It signs a fingerprint only. It cannot move money.');
    state.mySig = await w.request({ method: 'eth_signTypedData_v4', params: [state.mine, JSON.stringify(typed)] });
    link.tell({ t: 'sig', signature: state.mySig }); say('Signed.'); paint();
  });
  $('keep-send').onclick = () => guarded(async () => {
    if (await finished()) return;
    const w = wallet(), [first, second] = pair(), [firstSignature, secondSignature] = party === 0 ? [state.mySig, state.theirSig] : [state.theirSig, state.mySig];
    const tx = { from: state.mine, to: config.record, data: recordCall({ receipt: receipt(), first, second, firstSignature, secondSignature }) };
    try { await chainRead(config, 'eth_call', [tx, 'latest']); } catch { throw new Error('The chain would refuse this record. One of the signatures does not match this result.'); }
    say('Confirm the transaction in your wallet. It stores one fingerprint and moves no money.');
    state.tx = await w.request({ method: 'eth_sendTransaction', params: [tx] }); link.tell({ t: 'tx', hash: state.tx }); paint(); say('Sent. Waiting for ' + chainName + ' to confirm.');
    for (let i = 0; i < 40; i++) { if (await finished()) { say('Recorded.'); return; } await new Promise(r => setTimeout(r, 1500)); }
    throw new Error('The transaction has not confirmed yet. Keep this page open and check again in a moment.');
  });
  $('keep-proof').hidden = true; $('keep').hidden = false; link.onNote(); paint();
}
// Anyone holding a record file can check it: rebuild the circuit from the terms, recompute the
// fingerprint, and look it up on chain.
async function checkRecord() {
  let proof; try { proof = checkProofShape(JSON.parse($('verify-text').value)); } catch { throw new Error('That is not a Sealed Split record. Paste the whole file.'); }
  const config = await siteConfig();
  if (!config) throw new Error('This site has no record contract configured.');
  if (String(config.chainId) !== proof.chainId || config.record !== proof.contract) throw new Error('This record was made with a different contract or network than this site uses.');
  const d = await resolve(proof.what);
  if (circuitHash(d.circuit) !== proof.circuit) throw new Error('The terms in this file do not produce the circuit it names. The file was altered.');
  const receipt = receiptHash({ circuit: proof.circuit, terms: termsHash(d.what), output: proof.output, salt: proof.salt });
  const found = await lookup(config, receipt), box = $('verify-result'); box.replaceChildren(); box.hidden = false;
  if (!found) { box.append(make('strong', '', 'No such record on chain.'), make('p', '', 'Either it was never recorded, or something in this file was changed after it was signed.')); box.classList.add('plain'); return; }
  const same = found.first === proof.first && found.second === proof.second, result = d.read(proof.output);
  box.classList.toggle('plain', !same);
  box.append(make('strong', '', same ? 'This record is on chain and matches.' : 'The fingerprint is on chain, but under different wallets than this file names.'),
    make('p', '', `Signed by ${short(found.first)} and ${short(found.second)} on ${new Date(found.at * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}. The check was “${d.title}”. The result both signed: ${result.headline}`));
  if (result.terms) box.append(make('p', '', result.terms.map(t => `${t.label}: ${t.fits ? 'fits' : 'does not fit'}`).join('. ') + '.'));
}

// ---- writing your own terms -------------------------------------------------------------------
const kinds = [['first', 'A number. The first person’s must be at least the second’s.'], ['second', 'A number. The second person’s must be at least the first’s.'], ['yes', 'Yes or no. Both must say yes.']];
function addTerm(label = '', kind = 'first') {
  const list = $('terms'); if (list.children.length >= MAX_TERMS) return;
  const row = make('div', 'term'), name = make('input'), select = make('select'), remove = make('button', 'linkish', 'Remove');
  name.placeholder = 'For example: Price (USDT)'; name.maxLength = 60; name.value = label; name.setAttribute('aria-label', 'Term');
  for (const [value, text] of kinds) { const option = make('option', '', text); option.value = value; option.selected = value === kind; select.append(option); }
  select.setAttribute('aria-label', 'How this term is checked'); remove.type = 'button';
  remove.onclick = () => { if (list.children.length > 1) row.remove(); $('add-term').hidden = false; };
  row.append(name, select, remove); list.append(row); $('add-term').hidden = list.children.length >= MAX_TERMS;
}
function ownQuestion() {
  const people = [$('own-a').value.trim() || 'First person', $('own-b').value.trim() || 'Second person'];
  const terms = [...$('terms').children].map(row => {
    const label = row.querySelector('input').value.trim(), kind = row.querySelector('select').value;
    if (!label) throw new Error('Give every term a name, or remove the empty one.');
    return kind === 'yes' ? { label, type: 'yes', asks: [`${label}: yes or no?`, `${label}: yes or no?`] }
      : { label, type: 'number', atLeast: kind, asks: kind === 'first' ? ['The most you would go to', 'The least you would take'] : ['The least you would take', 'The most you would go to'] };
  });
  return { v: 1, title: $('own-title').value.trim() || 'Does this deal fit?', people, terms, show: 'all' };
}

// ---- page -------------------------------------------------------------------------------------
function showChosen(d, mode) {
  chosen = d;
  $('q-title').textContent = d.title; $('q-about').textContent = d.about;
  inputFields($('input-a'), d, 0);
  $('who-a').textContent = mode === 'solo' ? d.people[0] : 'You are the ' + d.people[0].toLowerCase();
  $('side-b').hidden = mode !== 'solo';
  if (mode === 'solo') { inputFields($('input-b'), d, 1); $('who-b').textContent = d.people[1]; }
  $('go').textContent = mode === 'solo' ? 'Run the check' : 'Lock my answers and create the link';
  $('input-note').textContent = mode === 'solo' ? 'Both sets of answers are typed here, so this only shows the engine working.' : 'Your answers stay in this browser. The link carries the terms, never your numbers.';
}
function start() {
  const list = $('examples');
  [...templates.map(t => [t.id, t.question.title, t.about]), ['own', 'Something else', 'Write your own terms: up to six numbers or yes-or-no points.'],
    ['chain', 'A circuit already on X Layer', 'For builders. Run any pure-logic TapeOut circuit on two private inputs, by processor address and number.']].forEach(([id, title, about], i) => {
    const row = make('label', 'opt'), radio = make('input'), text = make('span'); radio.type = 'radio'; radio.name = 'example'; radio.value = id; radio.checked = i === 0;
    text.append(make('b', '', title), make('small', '', about)); row.append(radio, make('span', 'dot'), text); list.append(row);
  });
  addTerm('Price (USDT)', 'first'); addTerm('Days to deliver', 'first');
  $('add-term').onclick = () => addTerm();
  const sync = () => { const id = picked('example'); $('chain-fields').hidden = id !== 'chain'; $('own-fields').hidden = id !== 'own'; $('show-choice').hidden = id === 'chain'; };
  document.addEventListener('change', sync); sync();
  $('next').onclick = () => guarded(async () => {
    say(''); const id = picked('example'), mode = picked('mode');
    if (id === 'chain') {
      say('Reading the circuit from X Layer.');
      const processor = $('processor').value.trim(), circuitId = Number($('circuit-id').value.trim());
      const circuit = await loadChainCircuit(processor, circuitId);
      const asked = $('split').value.trim(), split = asked ? Number(asked) : Math.floor(circuit.nIn / 2);
      if (!Number.isInteger(split) || split < 1 || split >= circuit.nIn) throw new Error(`This circuit has ${circuit.nIn} inputs. Give the first person between 1 and ${circuit.nIn - 1} of them.`);
      showChosen(describe({ kind: 'chain', processor, circuitId, split }, circuit), mode);
    } else {
      const base = id === 'own' ? ownQuestion() : templates.find(t => t.id === id).question;
      showChosen(describe({ kind: 'question', question: { ...base, show: picked('show') } }), mode);
    }
    say(''); stage('input');
  });
  $('go').onclick = () => guarded(() => picked('mode') === 'solo' ? solo(chosen) : hostByLink(chosen));
  $('back').onclick = () => { say(''); stage('pick'); };
  $('copy').onclick = async () => { try { await navigator.clipboard.writeText($('share-link').value); say('Link copied.'); } catch { $('share-link').select(); say('Select the link and copy it.'); } };
  $('again').onclick = () => { peer?.close(); location.href = location.pathname; };
  $('to-verify').onclick = () => { say(''); $('verify-result').hidden = true; stage('verify'); };
  $('verify-back').onclick = () => { say(''); stage('pick'); };
  $('verify-go').onclick = () => guarded(async () => { say('Checking the record against the chain.'); await checkRecord(); say(''); });
  $('proof-copy').onclick = async () => { try { await navigator.clipboard.writeText($('proof-text').value); say('Record copied.'); } catch { $('proof-text').select(); say('Select the record and copy it.'); } };
  window.addEventListener('pagehide', () => peer?.close());

  if (location.hash) guarded(async () => {   // opened from someone's link
    role = 1; stage('join'); say('Opening the invitation.');
    channel = await openInviteChannel({ pageUrl: location.href, invite: parseInviteLink(location.href) });
    const offer = await channel.receive('offer');
    if (!offer || offer.v !== 1 || offer.description?.type !== 'offer') throw new Error('This link has expired. Ask for a new one.');
    if (await channel.receive('answer') !== null) throw new Error('This link was already used. Each link works once. Ask for a new one.');
    const d = await resolve(offer.what);
    chosen = d; $('j-title').textContent = d.title;
    $('j-about').textContent = d.question ? `${d.people[0]} has locked their answers and sent you these terms. ${d.question.show === 'terms' ? 'You will both see which terms fit and which do not.' : 'You will both see only whether every term fits.'}` : d.about;
    $('who-j').textContent = 'You are the ' + d.people[1].toLowerCase(); inputFields($('input-b'), d, 1);
    $('side-j').append($('input-b')); $('join-go').hidden = false; say('');
    $('join-go').onclick = () => guarded(() => guestRun(d, offer));
  }); else stage('pick');
}
if (globalThis.document) start();
