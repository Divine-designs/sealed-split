// "Try it" page: two people run a public TapeOut circuit on inputs neither shows the other.
// No wallet, no chain writes, no money. The private computation is the same engine the settlement
// app uses. In "by link" mode the two browsers talk directly; in "this browser" mode both sides run
// here, which shows the engine working but is not a privacy demonstration.
import { startParty } from './engine.mjs';
import { compileCircuit } from '../src/bristol.mjs';
import { examples, toBits } from '../src/circuits.mjs';
import { encodeFrames, decodeFrame } from './peer-wire.mjs';
import { parseInviteLink, openInviteChannel, checkInviteService } from './invite-channel.mjs';
import { PUBLIC_STUN } from './connection-config.mjs';

const $ = id => document.getElementById(id);
const XLAYER_RPC = 'https://rpc.xlayer.tech';
const make = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text !== undefined) n.textContent = text; return n; };
const say = text => { $('status').textContent = text; };
const stage = name => { document.body.dataset.stage = name; window.scrollTo(0, 0); };
let chosen, role = 0, channel, peer, running = false;

// ---- circuits -------------------------------------------------------------------------------
const word = n => BigInt(n).toString(16).padStart(64, '0');
async function ethCall(to, data) {
  const response = await fetch(XLAYER_RPC, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to, data }, 'latest'] }),
    cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000) });
  const answer = await response.json();
  if (answer.error || typeof answer.result !== 'string' || !/^0x[0-9a-f]*$/i.test(answer.result)) throw new Error('X Layer could not read that circuit. Check the address and the number.');
  return answer.result.slice(2);
}
// Read a circuit straight from its processor on X Layer: circuitInfo(uint256) and netlist(uint256).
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
function describe(what, circuit) {
  if (what.kind === 'example') {
    const e = examples.find(x => x.id === what.id);
    if (!e) throw new Error('Unknown example');
    return { ...e, what };
  }
  const split = what.split, bit = n => `Input ${n}`;
  return { what, circuit, split, kind: 'bits', title: `Circuit ${what.circuitId} on X Layer`,
    about: `${circuit.gates} gates, ${circuit.nIn} inputs, ${circuit.nOut} outputs, read from processor ${what.processor.slice(0, 6)}…${what.processor.slice(-4)}. The first ${split} inputs belong to the first person, the other ${circuit.nIn - split} to the second.`,
    people: ['First person', 'Second person'], asks: [`Your ${split} input bits`, `Your ${circuit.nIn - split} input bits`],
    labels: [Array.from({ length: split }, (_, i) => bit(i + 1)), Array.from({ length: circuit.nIn - split }, (_, i) => bit(split + i + 1))],
    read: out => 'Output bits, in the circuit’s order: ' + out.join(' ') };
}
async function resolve(what) {
  if (what?.kind === 'example') return describe(what);
  if (what?.kind !== 'chain' || !Number.isInteger(what.split)) throw new Error('Unknown circuit');
  const circuit = await loadChainCircuit(what.processor, what.circuitId);
  if (what.split < 1 || what.split >= circuit.nIn) throw new Error('The split must leave each person at least one input.');
  return describe(what, circuit);
}

// ---- inputs ---------------------------------------------------------------------------------
function inputField(target, d, person) {
  const width = person === 0 ? d.split : d.circuit.nIn - d.split;
  target.replaceChildren();
  target.dataset.kind = d.kind; target.dataset.width = String(width);
  const label = make('label', 'field'); label.append(make('span', '', d.asks[person]));
  if (d.kind === 'number') {
    const input = make('input'); input.type = 'number'; input.min = '0'; input.max = String((1 << width) - 1); input.step = '1'; input.inputMode = 'numeric'; input.autocomplete = 'off';
    label.append(input); target.append(label);
  } else if (d.kind === 'yesno') {
    target.append(make('p', 'fieldname', d.asks[person]));
    for (const [value, text] of [['1', 'Yes'], ['0', 'No']]) {
      const row = make('label', 'opt'), radio = make('input'); radio.type = 'radio'; radio.name = target.id + '-yn'; radio.value = value;
      row.append(radio, make('span', 'dot'), make('span', '', text)); target.append(row);
    }
  } else {
    target.append(make('p', 'fieldname', d.asks[person]));
    const grid = make('div', 'bits');
    d.labels[person].forEach(text => { const row = make('label', 'tick'), box = make('input'); box.type = 'checkbox'; row.append(box, make('span', 'box'), make('span', '', text)); grid.append(row); });
    target.append(grid);
  }
}
function readInput(target) {
  const width = Number(target.dataset.width);
  if (target.dataset.kind === 'number') {
    const text = target.querySelector('input').value.trim();
    if (!/^[0-9]+$/.test(text) || Number(text) >= 1 << width) throw new Error(`Type a whole number from 0 to ${(1 << width) - 1}.`);
    return { bits: Uint8Array.from(toBits(Number(text), width)), shown: text };
  }
  if (target.dataset.kind === 'yesno') {
    const picked = target.querySelector('input:checked');
    if (!picked) throw new Error('Choose yes or no.');
    return { bits: Uint8Array.of(Number(picked.value)), shown: picked.value === '1' ? 'yes' : 'no' };
  }
  const bits = Uint8Array.from(target.querySelectorAll('input'), x => Number(x.checked));
  return { bits, shown: Array.from(bits).join(' ') };
}

// ---- running --------------------------------------------------------------------------------
function showResult(d, output, stats, mine, mode) {
  $('result-title').textContent = d.read(output);
  $('result-kept').textContent = mode === 'solo'
    ? 'Both answers were typed into this browser, so this run shows the engine working, not privacy between two people. Use a link with someone else for that.'
    : `You typed ${mine}. The other person’s answer never reached this browser in readable form, and yours never reached theirs.`;
  $('result-facts').replaceChildren(...[['Circuit', d.title], ['Output bits', output.join(' ')], ['Time', stats.elapsedMs < 1000 ? 'under a second' : Math.round(stats.elapsedMs / 1000) + ' seconds'],
    ['Scrambled data exchanged', Math.round((stats.sentBytes + stats.receivedBytes) / 1024) + ' KiB']].map(([k, v]) => { const row = make('div'); row.append(make('dt', '', k), make('dd', '', v)); return row; }));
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

// host: lock an answer, publish an invitation, wait for the other person
async function hostByLink(d) {
  const mine = readInput($('input-a'));
  const compiled = compileCircuit(d.circuit, { split: d.split });
  await checkInviteService(location.href);
  peer?.close(); peer = await connection();
  channel = await openInviteChannel({ pageUrl: location.href });
  await channel.send('offer', { v: 1, what: d.what, description: await peer.describeLocal('offer') });
  $('share-link').value = channel.link.replace('/app.html#', '/try.html#');
  say('Your answer is locked in this browser. Send the link.'); stage('share');
  const active = peer;
  const finish = (async () => {
    const answer = await channel.waitFor('answer', Date.now() + 25 * 60 * 1000);
    if (answer?.v !== 1 || answer.description?.type !== 'answer') throw new Error('The reply to this link was not valid.');
    await active.pc.setRemoteDescription(answer.description);
    say('The other person has answered. Connecting.'); await active.opened; stage('run'); say('Running the circuit on both answers.');
    const { output, ...stats } = await runOver(active.dc, 0, compiled, mine.bits);
    showResult(d, output, stats, mine.shown, 'link'); setTimeout(() => active.close(), 1500);
  })();
  finish.catch(error => { if (peer === active) { say(String(error?.message ?? error).slice(0, 300)); if (document.body.dataset.stage === 'run') stage('share'); } });
}
// guest: lock an answer, reply, run
async function guestRun(d, offer) {
  const mine = readInput($('input-b'));
  const compiled = compileCircuit(d.circuit, { split: d.split });
  peer?.close(); peer = await connection();
  await peer.pc.setRemoteDescription(offer.description);
  await channel.send('answer', { v: 1, description: await peer.describeLocal('answer') });
  stage('run'); say('Connecting to the other person.'); await peer.opened; say('Running the circuit on both answers.');
  const { output, ...stats } = await runOver(peer.dc, 1, compiled, mine.bits);
  showResult(d, output, stats, mine.shown, 'link'); const done = peer; setTimeout(() => done.close(), 1500);
}
async function solo(d) {
  const a = readInput($('input-a')), b = readInput($('input-b'));
  const compiled = compileCircuit(d.circuit, { split: d.split }), parties = [];
  stage('run'); say('Running the circuit on both answers.');
  for (let party = 0; party < 2; party++) parties.push(startParty({ party, compiled, ownBits: party ? b.bits : a.bits, timeoutMs: 60000, outputCheck: 'none',
    send(name, data) { const copy = Uint8Array.from(data); queueMicrotask(() => parties[1 - party].receive(name, copy)); } }));
  try { const [{ output, ...stats }] = await Promise.all(parties.map(p => p.result)); showResult(d, output, stats, a.shown, 'solo'); }
  finally { parties.forEach(p => p.cancel()); }
}

// ---- page -----------------------------------------------------------------------------------
function showChosen(d, mode) {
  chosen = d;
  for (const id of ['q-title', 'j-title']) $(id).textContent = d.title;
  for (const id of ['q-about', 'j-about']) $(id).textContent = d.about;
  inputField($('input-a'), d, 0);
  $('who-a').textContent = mode === 'solo' ? d.people[0] : 'You are: ' + d.people[0];
  $('side-b').hidden = mode !== 'solo';
  if (mode === 'solo') { inputField($('input-b'), d, 1); $('who-b').textContent = d.people[1]; }
  $('go').textContent = mode === 'solo' ? 'Run it' : 'Lock my answer and create the link';
  $('input-note').textContent = mode === 'solo' ? 'Both answers are typed here, so this only shows the engine working.' : 'Your answer stays in this browser. The link carries the question, not your answer.';
}
function start() {
  const list = $('examples');
  [...examples.map(e => [e.id, e.title, e.about]), ['chain', 'A circuit already on X Layer', 'Pick any pure-logic circuit by its processor address and number. The page reads it from the chain.']].forEach(([id, title, about], i) => {
    const row = make('label', 'opt'), radio = make('input'), text = make('span'); radio.type = 'radio'; radio.name = 'example'; radio.value = id; radio.checked = i === 0;
    text.append(make('b', '', title), make('small', '', about)); row.append(radio, make('span', 'dot'), text); list.append(row);
  });
  const pickedExample = () => document.querySelector('input[name="example"]:checked').value;
  const pickedMode = () => document.querySelector('input[name="mode"]:checked').value;
  const sync = () => { $('chain-fields').hidden = pickedExample() !== 'chain'; };
  document.addEventListener('change', sync); sync();
  $('next').onclick = () => guarded(async () => {
    say('');
    let what = { kind: 'example', id: pickedExample() };
    if (what.id === 'chain') {
      say('Reading the circuit from X Layer.');
      const processor = $('processor').value.trim(), circuitId = Number($('circuit-id').value.trim());
      const circuit = await loadChainCircuit(processor, circuitId);
      const asked = $('split').value.trim(), split = asked ? Number(asked) : Math.floor(circuit.nIn / 2);
      if (!Number.isInteger(split) || split < 1 || split >= circuit.nIn) throw new Error(`This circuit has ${circuit.nIn} inputs. Give the first person between 1 and ${circuit.nIn - 1} of them.`);
      what = { kind: 'chain', processor, circuitId, split }; showChosen(describe(what, circuit), pickedMode());
    } else showChosen(describe(what), pickedMode());
    say(''); stage('input');
  });
  $('go').onclick = () => guarded(() => pickedMode() === 'solo' ? solo(chosen) : hostByLink(chosen));
  $('back').onclick = () => { say(''); stage('pick'); };
  $('copy').onclick = async () => { try { await navigator.clipboard.writeText($('share-link').value); say('Link copied.'); } catch { $('share-link').select(); say('Select the link and copy it.'); } };
  $('again').onclick = () => { peer?.close(); location.href = location.pathname; };
  window.addEventListener('pagehide', () => peer?.close());

  if (location.hash) guarded(async () => {   // opened from someone's link
    role = 1; stage('join'); say('Opening the invitation.');
    const invite = parseInviteLink(location.href);
    channel = await openInviteChannel({ pageUrl: location.href, invite });
    const offer = await channel.receive('offer');
    if (!offer || offer.v !== 1 || offer.description?.type !== 'offer') throw new Error('This link has expired. Ask for a new one.');
    if (await channel.receive('answer') !== null) throw new Error('This link was already used. Each link works once. Ask for a new one.');
    const d = await resolve(offer.what);
    chosen = d; $('j-title').textContent = d.title; $('j-about').textContent = d.about;
    $('who-j').textContent = 'You are: ' + d.people[1]; inputField($('input-b'), d, 1);
    $('side-j').append($('input-b')); $('join-go').hidden = false; say('');
    $('join-go').onclick = () => guarded(() => guestRun(d, offer));
  }); else stage('pick');
}
if (globalThis.document) start();
