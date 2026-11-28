// "Trade in private" page: two people swap two tokens at a price neither had to name first.
// One writes the terms (what is sold, and four possible prices). Each privately ticks the prices
// they would accept. The settlement circuit (circuit 7 on X Layer) draws one price; if both ticked
// it, they each allow the swap contract to move their token, sign the same trade, and one
// transaction moves both tokens. The draw needs no wallet; the swap does.
import { toBristol } from '../src/bristol.mjs';
import netlistText from '../artifacts/claude-posted-price-4.tapnet.hex';
import { XLAYER_RPC, hex32, isAddress, short, runOver, connection, waitForSlot, pause, chainRead, ensureChain } from './link-run.mjs';
import { parseInviteLink, openInviteChannel, checkInviteService } from './invite-channel.mjs';
import { loadSiteDeployment } from './site-config.mjs';
import { watchWallets, wallets, walletById, rememberWallet, rememberedWallet } from './wallet-pick.mjs';
import { checkTerms, toUnits, fromUnits, drawInputs, readDraw, makeTrade, tradeTypedData, typedForHashing, signedBy, executeCall, tokenCall, tokenResult, swapAbi, LEVELS } from '../src/trade.mjs';
import { encodeFunctionData, decodeFunctionResult, hashTypedData } from 'viem';

const $ = id => document.getElementById(id);
const make = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text !== undefined) n.textContent = text; return n; };
const say = text => { $('status').textContent = text; };
const stage = name => { document.body.dataset.stage = name; window.scrollTo(0, 0); };
const picked = name => document.querySelector(`input[name="${name}"]:checked`)?.value;
const compiled = toBristol({ nIn: 12, nOut: 5, netlist: Uint8Array.from(netlistText.trim().slice(2).match(/../g), x => parseInt(x, 16)) });
const TOKENS = { WOKB: '0xe538905cf8410324e03A5A23C1c177a474D59b2b', USDT: '0x779Ded0c9e1022225f8E0630b35a9b54bE713736' };
let config, role = 0, channel, peer, running = false, deal;   // deal: { terms, tokens } once the terms are fixed

async function guarded(fn) {
  if (running) return; running = true; document.body.setAttribute('aria-busy', 'true');
  try { await fn(); } catch (error) { failed(error); }
  finally { running = false; document.body.setAttribute('aria-busy', 'false'); }
}
function failed(error) {
  say(error?.code === 4001 ? 'You declined in your wallet. Nothing was sent.' : String(error?.shortMessage ?? error?.message ?? error).slice(0, 300));
  if (document.body.dataset.stage !== 'run') return;
  peer?.close();
  if (role === 0) stage('terms'); else { $('join-go').hidden = true; stage('join'); }
}

// ---- tokens, read from the chain and never from what the other person typed ---------------------
const read = async (to, data) => chainRead(config, 'eth_call', [{ to, data }, 'latest']);
async function tokenInfo(address) {
  if (!isAddress(address)) throw new Error('Paste a token contract address (it starts with 0x).');
  let symbol, decimals;
  try { symbol = tokenResult('symbol', await read(address, tokenCall('symbol'))); decimals = Number(tokenResult('decimals', await read(address, tokenCall('decimals')))); }
  catch (error) { if (error.network) throw error; throw new Error(`${short(address)} does not answer like a token on this network.`); }
  if (typeof symbol !== 'string' || !symbol || symbol.length > 24 || !Number.isInteger(decimals) || decimals > 36) throw new Error(`${short(address)} does not answer like a token on this network.`);
  return { address, symbol, decimals };
}
const amount = (units, token) => `${fromUnits(units, token.decimals)} ${token.symbol}`;
const describeTerms = d => `${amount(d.terms.sellAmount, d.tokens.sell)} for one of four prices in ${d.tokens.pay.symbol}`;

// ---- the four prices, as rows to tick -------------------------------------------------------------
function tickRows(target, d, mySide) {
  target.replaceChildren(...d.terms.prices.map((price, i) => {
    const row = make('label', 'choice'), box = make('input'), text = make('span', 't'), cell = make('span', 'cellr'), bar = make('span', 'seal');
    box.type = 'checkbox'; box.dataset.i = String(i); bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', 'Sealed'); cell.append(bar);
    text.append(make('b', '', amount(price, d.tokens.pay)), make('small', '', mySide === 'seller' ? `You would receive this for ${amount(d.terms.sellAmount, d.tokens.sell)}.` : `You would pay this for ${amount(d.terms.sellAmount, d.tokens.sell)}.`));
    row.append(box, make('span', 'box'), text, cell); return row;
  }));
}
const ticked = target => Array.from(target.querySelectorAll('input'), box => box.checked);
const sideOf = (terms, party) => party === 0 ? terms.maker : terms.maker === 'seller' ? 'buyer' : 'seller';

// ---- the private draw -------------------------------------------------------------------------------
async function showDraw(link, output, party) {
  const result = readDraw(output), d = deal, mySide = sideOf(d.terms, party);
  $('outcome').classList.toggle('plain', !result.deal);
  $('result-title').textContent = result.deal ? `You both accepted ${amount(d.terms.prices[result.level], d.tokens.pay)}.` : 'No deal on this draw.';
  $('result-body').textContent = result.deal ? `${amount(d.terms.sellAmount, d.tokens.sell)} for ${amount(d.terms.prices[result.level], d.tokens.pay)}. Nothing moves until you each allow it and sign.`
    : 'One price was drawn and at least one of you had not ticked it. You are not told which price it was. Your ticks and theirs stay sealed.';
  $('result-levels').replaceChildren(...d.terms.prices.map((price, i) => { const row = make('li', i === result.level ? 'ok' : ''); row.append(make('span', '', amount(price, d.tokens.pay)), i === result.level ? make('span', 'm', 'Accepted by both') : Object.assign(make('span', 'seal small'), { title: 'Sealed' })); return row; }));
  $('swap').hidden = true; say(''); stage('result');
  if (result.deal) await swapStep(link, result.level, party, mySide);
}
async function hostRun() {
  const d = deal, inputs = drawInputs(ticked($('ticks-a')));
  await checkInviteService(location.href);
  peer?.close(); peer = null;
  const room = channel = await openInviteChannel({ pageUrl: location.href });
  await room.send('offer', { v: 3, terms: d.terms });
  $('share-link').value = room.link.replace('/app.html#', '/trade.html#');
  say('Your ticks are locked in this browser. Send the link.'); stage('share');
  (async () => {
    const hello = await waitForSlot(room, 'answer', 25 * 60 * 1000);
    if (channel !== room) return;
    if (hello === null) throw new Error('Nobody opened the link in time. Start again to make a new one.');
    if (hello.v !== 3 || hello.description?.type !== 'offer') throw new Error('The reply to this link was not valid.');
    say('The other person has answered. Connecting.');
    const link = peer = await connection();
    await link.pc.setRemoteDescription(hello.description);
    await room.send('buyer-payment', { v: 3, description: await link.describeLocal('answer') });
    await link.waitOpen(); stage('run'); say('Drawing one price.');
    const { output } = await runOver(link, 0, compiled, inputs, 'posted-price');
    await showDraw(link, output, 0);
  })().catch(error => { if (channel === room) { if (document.body.dataset.stage === 'share') stage('run'); failed(error); } });
}
async function guestRun() {
  const inputs = drawInputs(ticked($('ticks-b'))), room = channel;
  peer?.close(); const link = peer = await connection();
  stage('run'); say('Connecting to the other person.');
  try { await room.send('answer', { v: 3, description: await link.describeLocal('offer') }); }
  catch { throw new Error('This link was already used. Each link works once. Ask for a new one.'); }
  const reply = await waitForSlot(room, 'buyer-payment', 75000, 1500);
  if (reply === null) throw new Error('The other person’s page did not respond. They need to keep it open. Ask them for a new link.');
  if (reply.v !== 3 || reply.description?.type !== 'answer') throw new Error('The other page sent something this page does not understand.');
  await link.pc.setRemoteDescription(reply.description);
  await link.waitOpen(); say('Drawing one price.');
  const { output } = await runOver(link, 1, compiled, inputs, 'posted-price');
  await showDraw(link, output, 1);
}

// ---- the swap ---------------------------------------------------------------------------------------
// Each person: connect a wallet, allow the swap contract to move exactly their side, sign the trade.
// Then either of them sends one transaction that moves both tokens.
function setRow(id, done, text) { const row = $(id); row.classList.toggle('ok', done); row.children[1].textContent = text; }
async function swapStep(link, level, party, mySide) {
  if (!config.swap) return;
  const d = deal, chainName = config.chainId === 196n ? 'X Layer' : 'the test chain';
  const mine = mySide === 'seller' ? { token: d.tokens.sell, units: d.terms.sellAmount } : { token: d.tokens.pay, units: d.terms.prices[level] };
  const theirs = mySide === 'seller' ? { token: d.tokens.pay, units: d.terms.prices[level] } : { token: d.tokens.sell, units: d.terms.sellAmount };
  const state = { salt: null, deadline: null, me: null, them: null, mySig: null, theirSig: null, badSig: false, sent: false, done: false,
    myBalance: null, myAllowance: null, theirBalance: null, theirAllowance: null, watching: false };
  const now = () => Math.floor(Date.now() / 1000);
  const listed = () => { const list = wallets(window), box = $('swap-wallet'), keep = box.value || rememberedWallet();
    box.replaceChildren(...list.map(w => { const option = make('option', '', w.name); option.value = w.id; return option; }));
    if (list.some(w => w.id === keep)) box.value = keep; $('swap-wallet-row').hidden = list.length < 2 || !!state.me; return list; };
  const wallet = () => { listed(); const w = walletById($('swap-wallet').value, window); if (!w) throw new Error('No wallet was found in this browser. Install OKX Wallet or MetaMask to trade.'); return w.provider; };
  const trade = () => makeTrade({ terms: d.terms, level, seller: mySide === 'seller' ? state.me : state.them, buyer: mySide === 'seller' ? state.them : state.me, deadline: state.deadline, salt: state.salt });
  const typed = () => tradeTypedData({ chainId: config.chainId, contract: config.swap, trade: trade() });
  const enough = (balance, allowance, units) => balance !== null && allowance !== null && balance >= BigInt(units) && allowance >= BigInt(units);
  const paint = () => {
    const both = !!(state.me && state.them && state.salt), ready = !!(state.mySig && state.theirSig);
    const iAllow = state.myAllowance !== null && state.myAllowance >= BigInt(mine.units), theyAllow = state.theirAllowance !== null && state.theirAllowance >= BigInt(theirs.units);
    setRow('swap-me', !!state.me, state.me ? `${short(state.me)} connected` : 'Not yet');
    setRow('swap-them', !!state.them, state.them ? `${short(state.them)} connected` : 'Not yet');
    setRow('swap-my-allow', iAllow, !state.me ? 'Not yet' : state.myBalance !== null && state.myBalance < BigInt(mine.units) ? `Your wallet holds only ${amount(state.myBalance.toString(), mine.token)}` : iAllow ? 'Allowed' : 'Not yet');
    setRow('swap-their-allow', theyAllow, !state.them ? 'Not yet' : state.theirBalance !== null && state.theirBalance < BigInt(theirs.units) ? `Their wallet holds only ${amount(state.theirBalance.toString(), theirs.token)}` : theyAllow ? 'Allowed' : 'Not yet');
    setRow('swap-my-sig', !!state.mySig, state.mySig ? 'Signed' : 'Not yet');
    setRow('swap-their-sig', !!state.theirSig, state.theirSig ? 'Signed, checked' : 'Not yet');
    setRow('swap-done', state.done, state.done ? 'Done' : state.sent ? 'Sent, waiting' : 'Not yet');
    put('swap-my-allow-label', `You allow the swap to take ${amount(mine.units, mine.token)}`); put('swap-their-allow-label', `They allow the swap to take ${amount(theirs.units, theirs.token)}`);
    const next = state.done ? '' : !state.me ? 'connect' : !both ? 'wait' : !iAllow ? 'allow' : !state.mySig ? 'sign' : !ready ? 'wait-sig' : !theyAllow ? 'wait-allow' : 'swap';
    const go = $('swap-go'); go.hidden = !next; go.dataset.next = next; go.disabled = next.startsWith('wait');
    go.textContent = { connect: 'Connect my wallet', wait: 'Waiting for their wallet', allow: `Allow ${amount(mine.units, mine.token)}`, sign: 'Sign the trade', 'wait-sig': 'Waiting for their signature', 'wait-allow': 'Waiting for them to allow their side', swap: 'Swap now' }[next] ?? '';
    const left = link.closed && !ready ? ' The other person has left this page.' : '';
    $('swap-note').textContent = state.done ? `Swapped on ${chainName}. You gave ${amount(mine.units, mine.token)} and received ${amount(theirs.units, theirs.token)}.`
      : state.badSig ? 'Their signature does not match this trade. Ask them to sign again.' + left
      : next === 'allow' ? `This lets the swap contract move exactly ${amount(mine.units, mine.token)} from your wallet, and only as part of a trade you sign.`
      : next === 'sign' ? `You are about to sign: give ${amount(mine.units, mine.token)}, receive ${amount(theirs.units, theirs.token)}, with ${short(state.them)}. The signature stops working ${new Date(state.deadline * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
      : next === 'swap' ? 'Everything is in place. Either of you can send the one transaction that moves both tokens.' + left : left.trim();
  };
  const put = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };
  const big = async (to, data, fn) => BigInt(tokenResult(fn, await read(to, data)));
  const refresh = async () => {
    if (state.me) { state.myBalance = await big(mine.token.address, tokenCall('balanceOf', [state.me]), 'balanceOf'); state.myAllowance = await big(mine.token.address, tokenCall('allowance', [state.me, config.swap]), 'allowance'); }
    if (state.them) { state.theirBalance = await big(theirs.token.address, tokenCall('balanceOf', [state.them]), 'balanceOf'); state.theirAllowance = await big(theirs.token.address, tokenCall('allowance', [state.them, config.swap]), 'allowance'); }
    if (state.me && state.them && state.salt && !state.done) {
      const digest = hashTypedData(typedForHashing(typed()));
      const s = Number(decodeFunctionResult({ abi: swapAbi, functionName: 'state', data: await read(config.swap, encodeFunctionData({ abi: swapAbi, functionName: 'state', args: [digest] })) }));
      if (s === 1) state.done = true;
    }
    paint();
  };
  const watch = async () => { if (state.watching) return; state.watching = true; while (!state.done && peer === link) { await refresh().catch(() => {}); await pause(3000); } state.watching = false; };
  link.onClose = paint;
  link.onNote = () => { (async () => {
    while (link.notes.length) {
      const n = link.notes.shift();
      if (n.t === 'salt' && party === 1 && !state.salt && /^0x[0-9a-f]{64}$/.test(n.salt) && Number.isSafeInteger(n.deadline) && n.deadline > now() + 300 && n.deadline < now() + 7200) { state.salt = n.salt; state.deadline = n.deadline; }
      else if (n.t === 'address' && !state.them && isAddress(n.address)) state.them = n.address;
      else if (n.t === 'sig' && !state.theirSig && state.me && state.them && state.salt && typeof n.signature === 'string' && /^0x[0-9a-fA-F]{130}$/.test(n.signature)) {
        if (await signedBy(typed(), state.them, n.signature)) { state.theirSig = n.signature; state.badSig = false; } else state.badSig = true;
      } else if (n.t === 'sent') state.sent = true;
    }
    paint(); if (state.me || state.them) watch();
  })().catch(() => {}); };
  if (party === 0) { state.salt = hex32(); state.deadline = now() + 1800; link.tell({ t: 'salt', salt: state.salt, deadline: state.deadline }); }
  const send = async (w, tx, done, waitingFor) => { await w.request({ method: 'eth_sendTransaction', params: [tx] }); say(waitingFor);
    for (let i = 0; i < 40; i++) { await pause(1500); await refresh().catch(() => {}); if (done()) return; } throw new Error('The transaction has not confirmed yet. Wait a moment and press the button again.'); };
  $('swap-go').onclick = () => guarded(async () => {
    const next = $('swap-go').dataset.next, w = wallet();
    if (next === 'connect') {
      const accounts = await w.request({ method: 'eth_requestAccounts' });
      if (!isAddress(accounts?.[0])) throw new Error('No wallet account was selected.');
      await ensureChain(w, config, chainName);
      state.me = accounts[0]; rememberWallet($('swap-wallet').value); link.tell({ t: 'address', address: state.me }); say('Wallet connected. Nothing has been approved or signed.'); await refresh(); watch(); return;
    }
    if (state.me.toLowerCase() === state.them.toLowerCase()) throw new Error('The two of you must use different wallets.');
    await ensureChain(w, config, chainName);
    if (next === 'allow') {
      await refresh();
      if (state.myBalance < BigInt(mine.units)) throw new Error(`Your wallet holds ${amount(state.myBalance.toString(), mine.token)}, less than the ${amount(mine.units, mine.token)} this trade needs.`);
      // some tokens refuse to change a non-zero allowance directly, so clear it first
      const clear = state.myAllowance > 0n, target = clear ? 0n : BigInt(mine.units);
      say(clear ? 'Confirm in your wallet: this first clears an older allowance.' : 'Confirm in your wallet. This allows the swap, it does not move anything yet.');
      await send(w, { from: state.me, to: mine.token.address, data: tokenCall('approve', [config.swap, target]) }, () => clear ? state.myAllowance === 0n : state.myAllowance >= BigInt(mine.units), 'Sent. Waiting for it to confirm.');
      say(clear ? 'Cleared. Press the button again to allow the exact amount.' : 'Allowed.'); return;
    }
    if (next === 'sign') {
      if (now() > state.deadline - 120) throw new Error('Too much time has passed to sign this trade. Start again.');
      const message = typed();
      say('Check the request in your wallet. It names both tokens, both amounts and both wallets.');
      const signature = await w.request({ method: 'eth_signTypedData_v4', params: [state.me, JSON.stringify(message)] });
      if (!(await signedBy(message, state.me, signature))) throw new Error('The wallet returned a signature this page cannot check. Contract wallets are not supported here yet.');
      state.mySig = signature; link.tell({ t: 'sig', signature }); say('Signed.'); paint(); return;
    }
    if (next === 'swap') {
      await refresh(); if (state.done) return;
      const t = trade(), [sellerSig, buyerSig] = mySide === 'seller' ? [state.mySig, state.theirSig] : [state.theirSig, state.mySig];
      const tx = { from: state.me, to: config.swap, data: executeCall(t, sellerSig, buyerSig) };
      try { await read(config.swap, tx.data); } catch (error) { if (error.network) throw error; await refresh(); if (state.done) return; throw new Error('The chain would refuse this swap right now. Check that both sides still hold and allow their tokens, and that the signatures have not expired.'); }
      say('Confirm the swap in your wallet. It moves both tokens in one transaction.'); state.sent = true; link.tell({ t: 'sent' });
      await send(w, tx, () => state.done, `Sent. Waiting for ${chainName} to confirm.`); say('Swapped.');
    }
  });
  $('swap').hidden = false; listed(); link.onNote(); paint();
}

// ---- page -------------------------------------------------------------------------------------------
async function fixTerms(raw) {
  const terms = checkTerms(raw);
  const [sell, pay] = [await tokenInfo(terms.sellToken), await tokenInfo(terms.payToken)];
  return { terms, tokens: { sell, pay } };
}
function summary(prefix, d, mySide) {
  $(prefix + '-sum').replaceChildren(...[[mySide === 'seller' ? 'You sell' : 'You buy', amount(d.terms.sellAmount, d.tokens.sell)], [mySide === 'seller' ? 'You are paid in' : 'You pay in', d.tokens.pay.symbol],
    ['Tokens, read from the chain', `${d.tokens.sell.symbol} ${short(d.tokens.sell.address)} · ${d.tokens.pay.symbol} ${short(d.tokens.pay.address)}`]].map(([k, v]) => { const row = make('div'); row.append(make('dt', '', k), make('dd', '', v)); return row; }));
}
async function start() {
  try { config = await loadSiteDeployment(location.href); } catch { config = null; }
  if (!config?.swap) { $('off').hidden = false; $('terms-form').hidden = true; stage('terms'); say('Trading is not switched on for this site.'); return; }
  $('shortcuts').hidden = config.chainId !== 196n;
  for (const button of document.querySelectorAll('[data-fill]')) button.onclick = () => { $(button.dataset.fill).value = TOKENS[button.dataset.token]; };
  $('next').onclick = () => guarded(async () => {
    say('Reading the two tokens from the chain.');
    const sell = await tokenInfo($('sell-token').value.trim()), pay = await tokenInfo($('pay-token').value.trim());
    const prices = [0, 1, 2, 3].map(i => toUnits($('price-' + i).value, pay.decimals, `Price ${i + 1}`));
    deal = await fixTerms({ v: 1, maker: picked('side'), sellToken: sell.address, sellAmount: toUnits($('sell-amount').value, sell.decimals, 'Amount'), payToken: pay.address, prices });
    summary('a', deal, deal.terms.maker); tickRows($('ticks-a'), deal, deal.terms.maker); say(''); stage('tick');
  });
  $('go').onclick = () => guarded(hostRun);
  $('back').onclick = () => { say(''); stage('terms'); };
  $('copy').onclick = async () => { try { await navigator.clipboard.writeText($('share-link').value); say('Link copied.'); } catch { $('share-link').select(); say('Select the link and copy it.'); } };
  $('again').onclick = () => { peer?.close(); location.href = location.pathname; };
  window.addEventListener('pagehide', () => peer?.close());
  if (location.hash) guarded(async () => {
    role = 1; stage('join'); say('Opening the invitation.');
    channel = await openInviteChannel({ pageUrl: location.href, invite: parseInviteLink(location.href) });
    const offer = await channel.receive('offer');
    if (!offer || offer.v !== 3 || typeof offer.terms !== 'object') throw new Error('This link has expired. Ask for a new one.');
    if (await channel.receive('answer') !== null) throw new Error('This link was already used. Each link works once. Ask for a new one.');
    deal = await fixTerms(offer.terms);
    const mySide = sideOf(deal.terms, 1);
    $('j-title').textContent = mySide === 'buyer' ? `Buy ${amount(deal.terms.sellAmount, deal.tokens.sell)}?` : `Sell ${amount(deal.terms.sellAmount, deal.tokens.sell)}?`;
    summary('j', deal, mySide); tickRows($('ticks-b'), deal, mySide); $('join-go').hidden = false; say('');
    $('join-go').onclick = () => guarded(guestRun);
  }); else stage('terms');
}
if (globalThis.document) { watchWallets(window); start(); }
