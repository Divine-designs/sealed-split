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
  $('to-escrow').hidden = result.fits !== true;
  say(''); stage('result');
}
function runOver(dc, party, compiled, ownBits) {
  let sent = 0, received = 0;
  const p = startParty({ party, compiled, ownBits, timeoutMs: 120000, outputCheck: 'none',
    send(name, data) { const frames = encodeFrames(name, data, sent); sent += frames.length; for (const frame of frames) dc.send(frame); } });
  dc.onmessage = event => { try { const frame = decodeFrame(event.data, received++); p.receive(frame.channel, frame.data); } catch { p.cancel(); } };
  dc.onclose = () => p.cancel();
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
  return { pc, dc, opened, describeLocal, close() { try { dc.close(); pc.close(); } catch {} } };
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
    const { output, ...stats } = await runOver(active.dc, 0, compiled, mine);
    await showResult(d, output, stats, 'link'); setTimeout(() => active.close(), 1500);
  })().catch(error => { if (peer === active) { say(String(error?.message ?? error).slice(0, 300)); if (document.body.dataset.stage === 'run') stage('share'); } });
}
async function guestRun(d, offer) {
  const mine = readAnswers($('input-b'), d, 1);
  const compiled = compileCircuit(d.circuit, { split: d.split });
  peer?.close(); peer = await connection();
  await peer.pc.setRemoteDescription(offer.description);
  await channel.send('answer', { v: 1, description: await peer.describeLocal('answer') });
  stage('run'); say('Connecting to the other person.'); await peer.opened; say('Running the circuit on both sets of answers.');
  const { output, ...stats } = await runOver(peer.dc, 1, compiled, mine);
  await showResult(d, output, stats, 'link'); const done = peer; setTimeout(() => done.close(), 1500);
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
