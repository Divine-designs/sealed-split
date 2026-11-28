// "Check a deal" page: two people check whether every term of a deal fits, without showing each
// other any number. The terms become one NAND circuit in TapeOut's format; the two browsers run it
// with the same private engine the settlement app uses. The check needs no wallet and moves no money.
// Afterwards the two people may sign the result with wallets and record a fingerprint of it on chain.
// "By link" joins two browsers directly. "Both sides here" shows the engine, not privacy.
import { startParty } from './engine.mjs';
import { compileCircuit } from '../src/bristol.mjs';
import { templates, checkQuestion, questionCircuit, answerBits, readQuestion, termRule, NUMBER_MAX, MAX_TERMS } from '../src/circuits.mjs';
import { encodeFrames, decodeFrame } from './peer-wire.mjs';
import { parseInviteLink, openInviteChannel, checkInviteService } from './invite-channel.mjs';
import { PUBLIC_STUN } from './connection-config.mjs';
import { loadSiteDeployment } from './site-config.mjs';
import { watchWallets, wallets, walletById, rememberWallet, rememberedWallet } from './wallet-pick.mjs';
import { circuitHash, termsHash, receiptHash, receiptTypedData, signedBy, recordCall, lookupCall, readLookup, makeProof, checkProofShape } from '../src/deal-record.mjs';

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
      fields: [0, 1].map(person => q.terms.map((t, i) => ({ label: t.label, prompt: t.asks[person], other: t.asks[1 - person], rule: termRule(q, i), type: t.type }))),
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
// showOther: also print what the other person was asked, for someone who did not write the terms.
function inputFields(target, d, person, showOther = false) {
  target.replaceChildren();
  const bits = make('div', 'bits');
  d.fields[person].forEach((f, i) => {
    if (f.type === 'number') {
      const label = make('label', 'field'), input = make('input');
      input.type = 'text'; input.inputMode = 'numeric'; input.autocomplete = 'off'; input.dataset.i = String(i);
      label.append(make('span', '', f.label), make('small', '', f.prompt), input, make('small', 'rule', f.rule + (showOther ? ` They were asked: “${f.other}”.` : ''))); target.append(label);
    } else if (f.type === 'yes') {
      target.append(make('p', 'fieldname', f.prompt));
      for (const [value, text] of [['1', 'Yes'], ['0', 'No']]) {
        const row = make('label', 'opt'), radio = make('input'); radio.type = 'radio'; radio.name = `${target.id}-${i}`; radio.value = value; radio.dataset.i = String(i);
        row.append(radio, make('span', 'dot'), make('span', '', text)); target.append(row);
      }
      target.append(make('p', 'rule', f.rule + ' If you say yes and they say no, they never learn you said yes.' + (showOther ? ` They were asked: “${f.other}”.` : '')));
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
      const typed = target.querySelector(`input[data-i="${i}"]`).value.trim();
      // digits, or digits grouped in threes with commas. "1,5" and "10.50" are refused, never guessed.
      if (!/^([0-9]{1,7}|[0-9]{1,3}(,[0-9]{3})+)$/.test(typed) || Number(typed.replaceAll(',', '')) > NUMBER_MAX)
        throw new Error(`“${f.label}” needs a whole number from 0 to ${NUMBER_MAX.toLocaleString('en-US')}, with no decimals.`);
      return Number(typed.replaceAll(',', ''));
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
  const p = startParty({ party, compiled, ownBits, timeoutMs: 180000, outputCheck: 'none',
    send(name, data) { const frames = encodeFrames(name, data, sent); sent += frames.length; for (const frame of frames) link.dc.send(frame); } });
  link.onFrame = data => { try { const frame = decodeFrame(data, received++); p.receive(frame.channel, frame.data); } catch { p.cancel(); } };
  link.onClose = () => p.cancel();
  return p.result.catch(() => { throw new Error('The connection dropped before the check finished. Nothing was learned. Start again with a new link.'); });
}
async function connection() {
  if (!globalThis.RTCPeerConnection) throw new Error('This browser cannot open a direct connection. Try a current Chrome, Edge, Brave, Firefox or Safari.');
  const pc = new RTCPeerConnection({ iceServers: [{ urls: PUBLIC_STUN }] });
  const dc = pc.createDataChannel('sealed-try-v2', { negotiated: true, id: 0, ordered: true });
  dc.binaryType = 'arraybuffer';
  // Binary messages are the private computation. Short text messages come after it, for the optional record.
  const link = { pc, dc, onFrame: null, onClose: null, notes: [], onNote: null, closed: false, close() { try { dc.close(); pc.close(); } catch {} },
    tell(note) { if (dc.readyState === 'open') dc.send(JSON.stringify(note)); },
    // The clock starts when this is called, which is only once both descriptions are set.
    waitOpen(ms = 60000) { return dc.readyState === 'open' ? Promise.resolve() : new Promise((ok, bad) => {
      const timer = setTimeout(() => bad(new Error('The two browsers could not connect directly. Some networks block this. Try another network.')), ms);
      dc.addEventListener('open', () => { clearTimeout(timer); ok(); }, { once: true }); }); },
    async describeLocal(kind) {
      await pc.setLocalDescription(await (kind === 'offer' ? pc.createOffer() : pc.createAnswer()));
      if (pc.iceGatheringState !== 'complete') await new Promise(done => { const timer = setTimeout(done, 5000);
        pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(timer); done(); } }); });
      return { type: pc.localDescription.type, sdp: pc.localDescription.sdp };
    } };
  dc.onmessage = event => {
    if (typeof event.data !== 'string') { link.onFrame?.(event.data); return; }
    if (event.data.length > 4000 || link.notes.length >= 16) return;
    try { const note = JSON.parse(event.data); if (note && typeof note.t === 'string') { link.notes.push(note); link.onNote?.(); } } catch {}
  };
  dc.onclose = () => { link.closed = true; link.onClose?.(); };
  return link;
}
// Browsers slow the timers of a tab that is not in front, to as little as one a minute. Someone who
// sends the link and switches to a chat app must still notice the reply quickly, so waiting is timed
// by a worker, which is not slowed that way.
let ticker;
function pause(ms) {
  return new Promise(done => {
    try {
      ticker ??= new Worker(URL.createObjectURL(new Blob(['onmessage = e => setTimeout(() => postMessage(0), e.data)'], { type: 'text/javascript' })));
      ticker.addEventListener('message', done, { once: true }); ticker.postMessage(ms);
    } catch { setTimeout(done, ms); }
  });
}
async function waitForSlot(room, slot, ms, every = 2000) {
  for (const until = Date.now() + ms; Date.now() < until; await pause(every)) { const value = await room.receive(slot); if (value !== null) return value; }
  return null;
}
async function guarded(fn) {
  if (running) return; running = true; document.body.setAttribute('aria-busy', 'true');
  try { await fn(); } catch (error) { failed(error); }
  finally { running = false; document.body.setAttribute('aria-busy', 'false'); }
}
// A failure during the run cannot be retried on the same link: each link carries one check.
function failed(error) {
  say(String(error?.message ?? error).slice(0, 300));
  if (document.body.dataset.stage !== 'run') return;
  peer?.close();
  if (role === 0) stage('pick'); else { $('join-go').hidden = true; stage('join'); }
}
// The link carries only the terms. The connection details are exchanged when the second person is
// ready, so both are seconds old however long the link sat unread:
//   first person  -> "offer" slot:          the terms
//   second person -> "answer" slot:         their connection offer, made when they click
//   first person  -> "buyer-payment" slot:  the connection answer
async function hostByLink(d) {
  const mine = readAnswers($('input-a'), d, 0);
  const compiled = compileCircuit(d.circuit, { split: d.split });
  await checkInviteService(location.href);
  peer?.close(); peer = null;
  const room = channel = await openInviteChannel({ pageUrl: location.href });
  await room.send('offer', { v: 2, what: d.what });
  $('share-link').value = room.link.replace('/app.html#', '/try.html#');
  $('share-circuit').textContent = `Your terms are now one circuit of ${d.circuit.gates} NAND gates, fingerprint ${await fingerprint(d.circuit)}. The other person’s browser builds the same circuit from the same terms.`;
  say('Your answers are locked in this browser. Send the link.'); stage('share');
  (async () => {
    const hello = await waitForSlot(room, 'answer', 25 * 60 * 1000);
    if (channel !== room) return;
    if (hello === null) throw new Error('Nobody opened the link in time. Start again to make a new one.');
    if (hello.v !== 2 || hello.description?.type !== 'offer') throw new Error('The reply to this link was not valid.');
    say('The other person has answered. Connecting.');
    const link = peer = await connection();
    await link.pc.setRemoteDescription(hello.description);
    await room.send('buyer-payment', { v: 2, description: await link.describeLocal('answer') });
    await link.waitOpen(); stage('run'); say('Running the circuit on both sets of answers.');
    const { output, ...stats } = await runOver(link, 0, compiled, mine);
    await showResult(d, output, stats, 'link'); keepRecord(link, d, output, 0);
  })().catch(error => { if (channel === room) { if (document.body.dataset.stage === 'share') stage('run'); failed(error); } });
}
async function guestRun(d) {
  const mine = readAnswers($('input-b'), d, 1);
  const compiled = compileCircuit(d.circuit, { split: d.split }), room = channel;
  peer?.close(); const link = peer = await connection();
  stage('run'); say('Connecting to the other person.');
  try { await room.send('answer', { v: 2, description: await link.describeLocal('offer') }); }
  catch { throw new Error('This link was already used. Each link works once. Ask for a new one.'); }
  const reply = await waitForSlot(room, 'buyer-payment', 75000, 1500);
  if (reply === null) throw new Error('The other person’s page did not respond. They need to keep it open. Ask them for a new link.');
  if (reply.v !== 2 || reply.description?.type !== 'answer') throw new Error('The other page sent something this page does not understand.');
  await link.pc.setRemoteDescription(reply.description);
  await link.waitOpen(); say('Running the circuit on both sets of answers.');
  const { output, ...stats } = await runOver(link, 1, compiled, mine);
  await showResult(d, output, stats, 'link'); keepRecord(link, d, output, 1);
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
// After a check by link, both people may sign the result. The chain then holds a time against the
// fingerprint and their two wallets. It shows that the two wallets signed the same result and when,
// not the terms, the answer or any number.
const hex32 = () => '0x' + Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
const isAddress = a => typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a);
const short = a => a.slice(0, 6) + '…' + a.slice(-4);
const XLAYER = { chainId: '0xc4', chainName: 'X Layer Mainnet', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: [XLAYER_RPC], blockExplorerUrls: ['https://www.oklink.com/xlayer'] };
async function chainRead(config, method, params) {
  let answer;
  try { answer = await (await fetch(config.rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000) })).json(); }
  catch { throw Object.assign(new Error('The network could not be reached. Check your connection and try again.'), { network: true }); }
  if (answer.error) throw new Error(String(answer.error.message ?? 'The network refused the request').slice(0, 200));
  return answer.result;
}
const lookup = async (config, receipt, first, second) => readLookup(await chainRead(config, 'eth_call', [{ to: config.record, data: lookupCall(receipt, first, second) }, 'latest']));
async function siteConfig() { try { const c = await loadSiteDeployment(location.href); return c.record ? c : null; } catch { return null; } }
function setRow(id, done, text) { const row = $(id); row.classList.toggle('ok', done); row.children[1].textContent = text; }
function showProof(proof, recorded) {
  const text = JSON.stringify(proof, null, 1);
  if ($('proof-text').value !== text) { $('proof-text').value = text; $('proof-download').href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); }
  $('proof-when').textContent = recorded ? 'Keep this. Anyone you give it to can check it against the chain. It contains the terms and the answer, not your numbers.'
    : 'Save this now, before the fingerprint is on chain. If the other person records it later, this file is the only way you can show what your signature stood for.';
  $('keep-proof').hidden = false;
}
// Ask the wallet to be on this site's chain, adding X Layer to it if the wallet does not know it.
async function ensureChain(w, config, chainName) {
  const on = async () => BigInt(await w.request({ method: 'eth_chainId' })) === config.chainId;
  if (await on()) return;
  const chainId = '0x' + config.chainId.toString(16);
  try { await w.request({ method: 'wallet_switchEthereumChain', params: [{ chainId }] }); }
  catch (error) { if (error?.code === 4902 && config.chainId === 196n) await w.request({ method: 'wallet_addEthereumChain', params: [XLAYER] }).catch(() => {}); }
  if (!(await on())) throw new Error(`Switch your wallet to ${chainName} and try again.`);
}
async function keepRecord(link, d, output, party) {
  const config = await siteConfig(); if (!config || peer !== link) return;
  const chainName = config.chainId === 196n ? 'X Layer' : 'the test chain';
  const state = { salt: null, deadline: null, mine: null, theirs: null, mySig: null, theirSig: null, badSig: false, sent: false, done: false, polling: false };
  const listed = () => { const list = wallets(window), box = $('keep-wallet'), keep = box.value;
    box.replaceChildren(...list.map(w => { const option = make('option', '', w.name); option.value = w.id; return option; }));
    const want = keep || rememberedWallet(); if (list.some(w => w.id === want)) box.value = want; $('keep-wallet-row').hidden = list.length < 2 || !!state.mine; return list; };
  const wallet = () => { listed(); const w = walletById($('keep-wallet').value, window); if (!w) throw new Error('No wallet was found in this browser. Install OKX Wallet or MetaMask to sign the record.'); return w.provider; };
  const pair = () => party === 0 ? [state.mine, state.theirs] : [state.theirs, state.mine];
  const receipt = () => receiptHash({ circuit: circuitHash(d.circuit), terms: termsHash(d.what), output, salt: state.salt });
  const typed = () => { const [first, second] = pair(); return receiptTypedData({ chainId: config.chainId, contract: config.record, receipt: receipt(), first, second, deadline: state.deadline }); };
  const proof = () => { const [first, second] = pair(); return makeProof({ chainId: config.chainId, contract: config.record, what: d.what, circuit: d.circuit, output, salt: state.salt, first, second }); };
  const paint = () => {
    const both = !!(state.mine && state.theirs && state.salt), ready = !!(state.mySig && state.theirSig);
    setRow('keep-mine', !!state.mySig, state.mySig ? 'Signed' : state.mine ? `Wallet ${short(state.mine)} connected` : 'Not yet');
    setRow('keep-theirs', !!state.theirSig, state.theirSig ? `Signed by ${short(state.theirs)}, checked` : state.theirs ? `Wallet ${short(state.theirs)} connected` : 'Not yet');
    setRow('keep-chain', state.done, state.done ? 'Recorded' : state.sent ? 'Sent, waiting' : 'Not yet');
    $('keep-sign').hidden = !!state.mySig; $('keep-sign').disabled = !!state.mine && !both;
    $('keep-sign').textContent = !state.mine ? 'Connect my wallet' : both ? 'Sign the result' : 'Waiting for their wallet';
    $('keep-send').hidden = !ready || state.done;
    const left = link.closed && !ready ? ' The other person has left this page, so this record cannot be completed.' : '';
    $('keep-note').textContent = state.done ? `Recorded on ${chainName} under your two wallets.`
      : ready ? `Both signatures are in. Either of you can now put the fingerprint on ${chainName}. It costs a small network fee. The signatures stop working ${new Date(state.deadline * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
      : state.badSig ? 'Their signature does not match this result. Ask them to sign again.' + left
      : state.mySig ? 'Your signature is in. Waiting for theirs.' + left
      : both ? `You are about to sign with ${short(state.mine)}, together with ${short(state.theirs)}. Check that is the wallet you expect.` + left : left.trim();
    if (state.mySig) showProof(proof(), state.done);
  };
  const finished = async () => { const [first, second] = pair(); if (!(await lookup(config, receipt(), first, second))) return false; state.done = true; paint(); return true; };
  const pollDone = async () => { if (state.polling || state.done) return; state.polling = true;
    try { for (let i = 0; i < 40 && !state.done; i++) { if (await finished().catch(() => false)) break; await new Promise(r => setTimeout(r, 1500)); } } finally { state.polling = false; } };
  const now = () => Math.floor(Date.now() / 1000);
  link.onClose = paint;
  link.onNote = () => { (async () => {
    while (link.notes.length) {
      const n = link.notes.shift();
      if (n.t === 'salt' && party === 1 && !state.salt && /^0x[0-9a-f]{64}$/.test(n.salt) && Number.isSafeInteger(n.deadline) && n.deadline > now() + 300 && n.deadline < now() + 7200) { state.salt = n.salt; state.deadline = n.deadline; }
      else if (n.t === 'address' && !state.theirs && isAddress(n.address)) state.theirs = n.address;
      else if (n.t === 'sig' && !state.theirSig && state.mine && state.theirs && state.salt && typeof n.signature === 'string' && /^0x[0-9a-fA-F]{130}$/.test(n.signature)) {
        if (await signedBy(typed(), state.theirs, n.signature)) { state.theirSig = n.signature; state.badSig = false; } else state.badSig = true;
      } else if (n.t === 'sent' && state.mySig && state.theirSig) { state.sent = true; pollDone(); }
    }
    paint();
  })().catch(() => {}); };
  if (party === 0) { state.salt = hex32(); state.deadline = now() + 3600; link.tell({ t: 'salt', salt: state.salt, deadline: state.deadline }); }
  $('keep-sign').onclick = () => guarded(async () => {
    const w = wallet();
    if (!state.mine) {
      const accounts = await w.request({ method: 'eth_requestAccounts' });
      if (!isAddress(accounts?.[0])) throw new Error('No wallet account was selected.');
      await ensureChain(w, config, chainName);
      state.mine = accounts[0]; rememberWallet($('keep-wallet').value); link.tell({ t: 'address', address: state.mine }); say('Wallet connected. Nothing has been signed yet.'); paint(); return;
    }
    if (state.mine.toLowerCase() === state.theirs.toLowerCase()) throw new Error('The two of you must use different wallets.');
    if (now() > state.deadline - 120) throw new Error('Too much time has passed to sign this result. Run the check again.');
    await ensureChain(w, config, chainName);
    const message = typed();
    say('Check the request in your wallet. It signs a fingerprint only. It cannot move money.');
    const signature = await w.request({ method: 'eth_signTypedData_v4', params: [state.mine, JSON.stringify(message)] });
    if (!(await signedBy(message, state.mine, signature))) throw new Error('The wallet returned a signature this page cannot check. Contract wallets are not supported here yet.');
    state.mySig = signature; link.tell({ t: 'sig', signature }); say('Signed. Save your record below.'); paint();
  });
  $('keep-send').onclick = () => guarded(async () => {
    if (await finished()) return;
    const w = wallet(), [first, second] = pair(), [firstSignature, secondSignature] = party === 0 ? [state.mySig, state.theirSig] : [state.theirSig, state.mySig];
    await ensureChain(w, config, chainName);
    const tx = { from: state.mine, to: config.record, data: recordCall({ receipt: receipt(), first, second, deadline: state.deadline, firstSignature, secondSignature }) };
    try { await chainRead(config, 'eth_call', [tx, 'latest']); }
    catch (error) { if (error.network) throw error; if (await finished()) return; throw new Error('The chain would refuse this record. The signatures may have expired; run the check again.'); }
    say('Confirm the transaction in your wallet. It stores one fingerprint and moves no money.');
    await w.request({ method: 'eth_sendTransaction', params: [tx] });
    state.sent = true; link.tell({ t: 'sent' }); paint(); say('Sent. Waiting for ' + chainName + ' to confirm.');
    await pollDone();
    if (!state.done) throw new Error('The transaction has not confirmed yet. Keep this page open and press the button again in a moment.');
    say('Recorded.');
  });
  $('keep-proof').hidden = true; $('keep').hidden = false; listed(); link.onNote(); paint();
}
// Anyone holding a record file can check it: rebuild the circuit from the terms, recompute the
// fingerprint, and look it up on chain under the two wallets the file names.
async function checkRecord() {
  let proof; try { proof = checkProofShape(JSON.parse($('verify-text').value)); } catch { throw new Error('That is not a Sealed Split record. Paste the whole file.'); }
  const config = await siteConfig();
  if (!config) throw new Error('This site has no record contract configured.');
  if (String(config.chainId) !== proof.chainId || config.record !== proof.contract) throw new Error('This record was made with a different contract or network than this site uses.');
  const d = await resolve(proof.what);
  if (circuitHash(d.circuit) !== proof.circuit || proof.output.length !== d.circuit.nOut) throw new Error('The terms in this file do not match the circuit and answer it names. The file was altered.');
  const receipt = receiptHash({ circuit: proof.circuit, terms: termsHash(d.what), output: proof.output, salt: proof.salt });
  const found = await lookup(config, receipt, proof.first, proof.second), box = $('verify-result'); box.replaceChildren(); box.hidden = false;
  box.classList.toggle('plain', !found);
  if (!found) { box.append(make('strong', '', 'No such record on chain.'), make('p', '', 'Either it was never recorded, or something in this file was changed after it was signed: the terms, the answer, or the wallets it names.')); return; }
  const result = d.read(proof.output);
  box.append(make('strong', '', 'This record is on chain and matches.'),
    make('p', '', `Signed by ${short(proof.first)} and ${short(proof.second)}, recorded on ${new Date(found.at * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}. The check was “${d.title}”. The result both signed: ${result.headline}`));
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
    if (!offer || offer.v !== 2 || typeof offer.what !== 'object') throw new Error('This link has expired. Ask for a new one.');
    if (await channel.receive('answer') !== null) throw new Error('This link was already used. Each link works once. Ask for a new one.');
    const d = await resolve(offer.what);
    chosen = d; $('j-title').textContent = d.title;
    $('j-about').textContent = d.question ? `${d.people[0]} has locked their answers and sent you these terms. ${d.question.show === 'terms' ? 'You will both see which terms fit and which do not.' : 'You will both see only whether every term fits.'}`
      : d.about + ' You will both see the circuit’s output. For some circuits the output can give away an input, so only run a circuit you understand.';
    $('who-j').textContent = 'You are the ' + d.people[1].toLowerCase(); inputFields($('input-b'), d, 1, true);
    $('side-j').append($('input-b')); $('join-go').hidden = false; say('');
    $('join-go').onclick = () => guarded(() => guestRun(d));
  }); else stage('pick');
}
if (globalThis.document) { watchWallets(window); start(); }
