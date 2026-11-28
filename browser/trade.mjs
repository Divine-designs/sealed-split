// "Trade in private" page: two people swap two tokens at a price neither had to name first.
// One writes the terms (what is sold, and four possible prices). Each privately ticks the prices
// they would accept. The settlement circuit (circuit 7 on X Layer) draws one price; if both ticked
// it, they each allow the swap contract to move their token, sign the same trade, and one
// transaction moves both tokens. The draw needs no wallet; the swap does.
import { toBristol } from '../src/bristol.mjs';
import netlistText from '../artifacts/claude-posted-price-4.tapnet.hex';
import { hex32, isAddress, short, runOver, connection, waitForSlot, pause, chainRead, ensureChain } from './link-run.mjs';
import { parseInviteLink, openInviteChannel, checkInviteService } from './invite-channel.mjs';
import { loadSiteDeployment } from './site-config.mjs';
import { watchWallets, wallets, walletById, rememberWallet, rememberedWallet } from './wallet-pick.mjs';
import { checkTerms, toUnits, fromUnits, drawInputs, readDraw, makeTrade, tradeTypedData, typedForHashing, signedBy, executeCall, cancelCall, plainSymbol, tokenCall, tokenResult, swapAbi } from '../src/trade.mjs';
import { encodeFunctionData, decodeFunctionResult, hashTypedData } from 'viem';

const $ = id => document.getElementById(id);
const make = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text !== undefined) n.textContent = text; return n; };
const say = text => { $('status').textContent = text; };
const stage = name => { document.body.dataset.stage = name; window.scrollTo(0, 0); };
const picked = name => document.querySelector(`input[name="${name}"]:checked`)?.value;
const compiled = toBristol({ nIn: 12, nOut: 5, netlist: Uint8Array.from(netlistText.trim().slice(2).match(/../g), x => parseInt(x, 16)) });
// Tokens on X Layer this page treats as known. Each address was read back from the chain on 28 Nov 2026
// and matches a published list (Circle for USDC; BitGo's X Layer token list for the others; Uniswap for WOKB).
// More than one token on X Layer calls itself USDC or USDT, which is why the address is what counts.
const WOKB = '0xe538905cf8410324e03A5A23C1c177a474D59b2b';
const KNOWN = [
  { label: 'WOKB', address: WOKB, what: 'wrapped OKB' },
  { label: 'USD₮0', address: '0x779Ded0c9e1022225f8E0630b35a9b54bE713736', what: 'USD₮0, the main USDT on X Layer' },
  { label: 'USDC', address: '0xB6CEceAB302E2E4948951eE7843FC24E92933061', what: 'USDC issued by Circle' },
  { label: 'USDG', address: '0x4ae46a509F6b1D9056937BA4500cb143933D2dc8', what: 'USDG' },
  { label: 'USDT (bridged)', address: '0x1E4a5963aBFD975d8c9021ce480b42188849D41d', what: 'the bridged USDT, a different token from USD₮0' },
];
const knownToken = address => KNOWN.find(t => t.address.toLowerCase() === address.toLowerCase());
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
  if (typeof symbol !== 'string' || !symbol || !Number.isInteger(decimals) || decimals > 36) throw new Error(`${short(address)} does not answer like a token on this network.`);
  if (!plainSymbol(symbol)) throw new Error(`The token at ${address} gives itself a name this page will not show (spaces, hidden characters or a leading digit). That is a common trick. Do not trade it here.`);
  // Anyone can make a token with any name. Only an address on this short list is treated as known.
  const known = config.chainId === 196n ? knownToken(address) : undefined;
  return { address, symbol, decimals, known: !!known, what: known?.what };
}
const amount = (units, token) => `${fromUnits(units, token.decimals)} ${token.symbol}`;
const DROPPED = 'The connection dropped before the draw finished. The other person may already have seen the result, so count this as a used attempt.';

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
async function showDraw(link, output, party, inputs) {
  const result = readDraw(output), d = deal, mySide = sideOf(d.terms, party);
  // A deal can only be at a price I ticked. Anything else means the result cannot be trusted.
  if (result.deal && inputs[result.level] !== 1) throw new Error('The result names a price you did not tick. Do not trade on it. Start again.');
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
    const { output } = await runOver(link, 0, compiled, inputs, 'posted-price', DROPPED);
    await showDraw(link, output, 0, inputs);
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
  const { output } = await runOver(link, 1, compiled, inputs, 'posted-price', DROPPED);
  await showDraw(link, output, 1, inputs);
}

// ---- the swap ---------------------------------------------------------------------------------------
// Each person: connect a wallet, allow the swap contract to move their side, sign the trade.
// Then either of them sends one transaction that moves both tokens. Until the time limit, a signed
// trade can be completed by the other person alone, so the signer can cancel it.
function setRow(id, done, text) { const row = $(id); row.classList.toggle('ok', done); if (row.children[1].textContent !== text) row.children[1].textContent = text; }
let liveSignature = null;   // set by the swap step: a warning while a signature of mine can still be used
async function swapStep(link, level, party, mySide) {
  if (!config.swap) return;
  const d = deal, chainName = config.chainId === 196n ? 'X Layer' : 'the test chain', chainHex = '0x' + config.chainId.toString(16);
  const mine = mySide === 'seller' ? { token: d.tokens.sell, units: d.terms.sellAmount } : { token: d.tokens.pay, units: d.terms.prices[level] };
  const theirs = mySide === 'seller' ? { token: d.tokens.pay, units: d.terms.prices[level] } : { token: d.tokens.sell, units: d.terms.sellAmount };
  const state = { salt: null, deadline: null, saltRefused: false, me: null, them: null, mySig: null, theirSig: null, badSig: false, sentAt: 0, done: false, cancelled: false,
    myBalance: null, myAllowance: null, theirBalance: null, theirAllowance: null, native: null, watching: false, offset: 0 };
  // Someone selling WOKB may hold plain OKB instead. Wrapping is one for one, and only what the trade is short of.
  const wraps = config.chainId === 196n && mine.token.address.toLowerCase() === WOKB.toLowerCase(), GAS_KEPT = 300000000000000n;
  const shortfall = () => state.myBalance !== null && state.myBalance < BigInt(mine.units) ? BigInt(mine.units) - state.myBalance : 0n;
  const canWrap = () => wraps && shortfall() > 0n && state.native !== null && state.native >= shortfall() + GAS_KEPT;
  // Time is the chain's, not this computer's, so a wrong clock on either side cannot break the time limit.
  // (A local test chain only moves its clock when a transaction arrives, so there it is used only if ahead.)
  const now = () => Math.floor(Date.now() / 1000) + state.offset;
  const clock = async () => { const head = await chainRead(config, 'eth_getBlockByNumber', ['latest', false]), gap = Number(BigInt(head.timestamp)) - Math.floor(Date.now() / 1000);
    state.offset = config.chainId === 196n || gap > 0 ? gap : 0; };
  const until = () => new Date((state.deadline - state.offset) * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const expired = () => !!state.deadline && !state.done && now() > state.deadline;
  const live = () => !!state.mySig && !state.done && !state.cancelled && !expired();
  liveSignature = () => live() ? `You have signed this trade. Until ${until()} the other person can still complete it without you. Cancel it first, or wait until then.` : null;
  const listed = () => { const list = wallets(window), box = $('swap-wallet'), keep = box.value || rememberedWallet();
    box.replaceChildren(...list.map(w => { const option = make('option', '', w.name); option.value = w.id; return option; }));
    if (list.some(w => w.id === keep)) box.value = keep; $('swap-wallet-row').hidden = list.length < 2 || !!state.me; return list; };
  const wallet = () => { listed(); const w = walletById($('swap-wallet').value, window); if (!w) throw new Error('No wallet was found in this browser. Install OKX Wallet or MetaMask to trade.'); return w.provider; };
  const trade = () => makeTrade({ terms: d.terms, level, seller: mySide === 'seller' ? state.me : state.them, buyer: mySide === 'seller' ? state.them : state.me, deadline: state.deadline, salt: state.salt });
  const typed = () => tradeTypedData({ chainId: config.chainId, contract: config.swap, trade: trade() });
  const put = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };
  const fact = (k, v, small) => { const row = make('div'), dd = make('dd', '', v); if (small) dd.append(make('small', '', small)); row.append(make('dt', '', k), dd); return row; };
  $('swap-facts').replaceChildren(fact('You give', amount(mine.units, mine.token), mine.token.address), fact('You receive', amount(theirs.units, theirs.token), theirs.token.address), fact('With', 'Their wallet, once they connect'));
  $('swap-facts').lastChild.querySelector('dd').id = 'swap-with';
  const paint = () => {
    const both = !!(state.me && state.them && state.salt), ready = !!(state.mySig && state.theirSig), over = state.done || state.cancelled || expired() || state.saltRefused;
    const iAllow = state.myAllowance !== null && state.myAllowance >= BigInt(mine.units), theyAllow = state.theirAllowance !== null && state.theirAllowance >= BigInt(theirs.units);
    const onItsWay = !!state.sentAt && Date.now() - state.sentAt < 90000;
    if (state.them) put('swap-with', state.them);
    setRow('swap-me', !!state.me, state.me ? `${short(state.me)} connected` : 'Not yet');
    setRow('swap-them', !!state.theirSig, !state.them ? 'Not yet' : state.theirSig ? `${short(state.them)}, proven by their signature` : `${short(state.them)}, named by them`);
    setRow('swap-my-allow', iAllow, !state.me ? 'Not yet' : state.myBalance !== null && state.myBalance < BigInt(mine.units) ? `Your wallet holds only ${amount(state.myBalance.toString(), mine.token)}` : iAllow ? (state.myAllowance > BigInt(mine.units) ? 'Allowed (more than this trade needs)' : 'Allowed') : 'Not yet');
    setRow('swap-their-allow', theyAllow, !state.them ? 'Not yet' : state.theirBalance !== null && state.theirBalance < BigInt(theirs.units) ? `Their wallet holds only ${amount(state.theirBalance.toString(), theirs.token)}` : theyAllow ? 'Allowed' : 'Not yet');
    setRow('swap-my-sig', !!state.mySig, state.mySig ? 'Signed' : 'Not yet');
    setRow('swap-their-sig', !!state.theirSig, state.theirSig ? 'Signed, checked' : 'Not yet');
    setRow('swap-done', state.done, state.done ? 'Done' : state.cancelled ? 'Cancelled' : onItsWay ? 'Sent, waiting' : 'Not yet');
    put('swap-my-allow-label', `You allow the swap to take ${amount(mine.units, mine.token)}`); put('swap-their-allow-label', `They allow the swap to take ${amount(theirs.units, theirs.token)}`);
    const next = over ? '' : !state.me ? 'connect' : !both ? 'wait' : state.myBalance === null ? 'wait-read' : canWrap() ? 'wrap' : !iAllow ? 'allow' : !state.mySig ? 'sign' : !ready ? 'wait-sig' : !theyAllow ? 'wait-allow' : onItsWay ? 'wait-chain' : 'swap';
    const go = $('swap-go'); go.hidden = !next; go.dataset.next = next; go.disabled = next.startsWith('wait');
    put('swap-go', { connect: 'Connect my wallet', wait: 'Waiting for their wallet', 'wait-read': 'Reading your wallet', wrap: `Wrap ${fromUnits(shortfall().toString(), 18)} OKB into WOKB`, allow: `Allow ${amount(mine.units, mine.token)}`, sign: 'Sign the trade', 'wait-sig': 'Waiting for their signature', 'wait-allow': 'Waiting for them to allow their side', 'wait-chain': 'Sent, waiting for the chain', swap: 'Swap now' }[next] ?? '');
    $('swap-cancel').hidden = !live();
    const left = link.closed && !ready && !over ? ' The other person has left this page.' : '';
    put('swap-note', state.done ? `Swapped on ${chainName}. You gave ${amount(mine.units, mine.token)} and received ${amount(theirs.units, theirs.token)}.`
      : state.cancelled ? 'This trade was cancelled. Nothing moved, and neither signature works any more.'
      : expired() ? 'This trade ran out of time. Nothing moved, and the signatures no longer work. Start another trade.'
      : state.saltRefused ? 'The other page proposed a time limit this page does not accept. Start another trade.'
      : state.badSig ? 'Their signature does not match this trade. Ask them to sign again.' + left
      : next === 'wrap' ? `Your wallet holds OKB, and the swap needs WOKB, its wrapped form. Wrapping is one for one, and WOKB can be turned back into OKB at any time. This wraps only the ${fromUnits(shortfall().toString(), 18)} this trade is short of.`
      : next === 'allow' ? `This lets the swap contract move up to ${amount(mine.units, mine.token)} from your wallet, and only inside a trade you have signed.`
      : next === 'sign' ? `You are about to sign the trade shown above. Once you sign, they can complete it without you until ${until()}, unless you cancel it.`
      : next === 'wait-sig' || next === 'wait-allow' ? `You have signed. Until ${until()} they can complete this trade without you. You can cancel it below.` + left
      : next === 'swap' ? 'Everything is in place. Either of you can send the one transaction that moves both tokens.' + left : left.trim());
  };
  const big = async (to, data, fn) => BigInt(tokenResult(fn, await read(to, data)));
  const refresh = async () => {
    try {
      await clock();
      if (state.me && wraps) state.native = BigInt(await chainRead(config, 'eth_getBalance', [state.me, 'latest']));
      if (state.me) { state.myBalance = await big(mine.token.address, tokenCall('balanceOf', [state.me]), 'balanceOf'); state.myAllowance = await big(mine.token.address, tokenCall('allowance', [state.me, config.swap]), 'allowance'); }
      if (state.them) { state.theirBalance = await big(theirs.token.address, tokenCall('balanceOf', [state.them]), 'balanceOf'); state.theirAllowance = await big(theirs.token.address, tokenCall('allowance', [state.them, config.swap]), 'allowance'); }
      if (state.me && state.them && state.salt && !state.done && !state.cancelled) {
        const digest = hashTypedData(typedForHashing(typed()));
        const s = Number(decodeFunctionResult({ abi: swapAbi, functionName: 'state', data: await read(config.swap, encodeFunctionData({ abi: swapAbi, functionName: 'state', args: [digest] })) }));
        if (s === 1) state.done = true; else if (s === 2) state.cancelled = true;
      }
    } finally { paint(); }
  };
  const watch = async () => { if (state.watching) return; state.watching = true; while (!state.done && !state.cancelled && peer === link) { await refresh().catch(() => {}); await pause(3000); } state.watching = false; };
  let reading = false;
  const readNotes = () => { if (reading) return; reading = true; (async () => {
    try {
      while (link.notes.length) {
        const n = link.notes.shift(); if (!n || typeof n !== 'object') continue;
        if (n.t === 'salt' && party === 1 && !state.salt && !state.saltRefused) {
          if (typeof n.salt === 'string' && /^0x[0-9a-f]{64}$/.test(n.salt) && Number.isSafeInteger(n.deadline) && n.deadline > now() + 120 && n.deadline < now() + 3600) { state.salt = n.salt; state.deadline = n.deadline; } else state.saltRefused = true;
        } else if (n.t === 'address' && !state.them && isAddress(n.address)) state.them = n.address;
        else if (n.t === 'sig' && !state.theirSig && state.me && state.them && state.salt && typeof n.signature === 'string' && /^0x[0-9a-fA-F]{130}$/.test(n.signature)) {
          if (await signedBy(typed(), state.them, n.signature)) { state.theirSig = n.signature; state.badSig = false; } else state.badSig = true;
        } else if (n.t === 'sent' && state.mySig && state.theirSig) state.sentAt = Date.now();
      }
    } catch { /* a malformed note is ignored */ } finally { reading = false; paint(); if (state.me || state.them) watch(); }
  })(); };
  // Sends one transaction and waits for the chain. Returns false if it is still not confirmed after a minute.
  const send = async (w, tx, done, onSent) => { await w.request({ method: 'eth_sendTransaction', params: [{ ...tx, chainId: chainHex }] }); onSent?.(); say('Sent. Waiting for it to confirm.');
    for (let i = 0; i < 40; i++) { await pause(1500); await refresh().catch(() => {}); if (done()) return true; }
    say('Not confirmed yet. This page keeps checking. Wait before pressing anything again.'); return false; };
  const sameAccount = async w => { await ensureChain(w, config, chainName); const [account] = await w.request({ method: 'eth_accounts' });
    if (account?.toLowerCase() !== state.me.toLowerCase()) throw new Error(`Your wallet is now on another account. Switch back to ${short(state.me)}.`); };
  $('swap-go').onclick = () => guarded(async () => {
    const next = $('swap-go').dataset.next, w = wallet();
    if (next === 'connect') {
      const accounts = await w.request({ method: 'eth_requestAccounts' });
      if (!isAddress(accounts?.[0])) throw new Error('No wallet account was selected.');
      await ensureChain(w, config, chainName);
      state.me = accounts[0]; rememberWallet($('swap-wallet').value); link.tell({ t: 'address', address: state.me }); say('Wallet connected. Nothing has been approved or signed.'); await refresh(); watch(); return;
    }
    if (state.me.toLowerCase() === state.them.toLowerCase()) throw new Error('The two of you must use different wallets.');
    await sameAccount(w); await refresh();
    if (expired()) throw new Error('This trade ran out of time. Start another trade.');
    if (next === 'wrap') {
      if (!canWrap()) return;
      say('Confirm in your wallet. This turns OKB into the same amount of WOKB, in your own wallet.');
      if (await send(w, { from: state.me, to: WOKB, value: '0x' + shortfall().toString(16), data: '0xd0e30db0' }, () => shortfall() === 0n)) say('Wrapped.');
      return;
    }
    if (next === 'allow') {
      if (state.myBalance < BigInt(mine.units)) throw new Error(`Your wallet holds ${amount(state.myBalance.toString(), mine.token)}, less than the ${amount(mine.units, mine.token)} this trade needs.`);
      if (state.myAllowance >= BigInt(mine.units)) return;
      // some tokens refuse to change a non-zero allowance directly, so clear it first
      const clear = state.myAllowance > 0n, target = clear ? 0n : BigInt(mine.units);
      say(clear ? 'Confirm in your wallet: this first clears an older allowance.' : 'Confirm in your wallet. This allows the swap, it does not move anything yet.');
      if (await send(w, { from: state.me, to: mine.token.address, data: tokenCall('approve', [config.swap, target]) }, () => clear ? state.myAllowance === 0n : state.myAllowance >= BigInt(mine.units)))
        say(clear ? 'Cleared. Press the button again to allow the amount.' : 'Allowed.');
      return;
    }
    if (next === 'sign') {
      if (now() > state.deadline - 90) throw new Error('Too little time is left to sign this trade. Start another trade.');
      const message = typed();
      say('Check the request in your wallet. It names both tokens, both amounts and both wallets.');
      const signature = await w.request({ method: 'eth_signTypedData_v4', params: [state.me, JSON.stringify(message)] });
      if (!(await signedBy(message, state.me, signature))) throw new Error('The wallet returned a signature this page cannot check. Contract wallets are not supported here yet.');
      state.mySig = signature; link.tell({ t: 'sig', signature }); say('Signed.'); paint(); return;
    }
    if (next === 'swap') {
      if (state.done) return;
      const t = trade(), [sellerSig, buyerSig] = mySide === 'seller' ? [state.mySig, state.theirSig] : [state.theirSig, state.mySig];
      const tx = { from: state.me, to: config.swap, data: executeCall(t, sellerSig, buyerSig) };
      try { await read(config.swap, tx.data); } catch (error) { if (error.network) throw error; await refresh(); if (state.done) return; throw new Error('The chain would refuse this swap right now. Check that both sides still hold and allow their tokens, and that the trade has not run out of time.'); }
      say('Confirm the swap in your wallet. It moves both tokens in one transaction.');
      if (await send(w, tx, () => state.done, () => { state.sentAt = Date.now(); link.tell({ t: 'sent' }); paint(); })) say('Swapped.');
    }
  });
  $('swap-cancel').onclick = () => guarded(async () => {
    if (!live()) return; const w = wallet(); await sameAccount(w);
    say('Confirm in your wallet. Cancelling makes both signatures on this trade useless.');
    if (await send(w, { from: state.me, to: config.swap, data: cancelCall(trade()) }, () => state.cancelled || state.done)) say(state.done ? 'Too late to cancel: the swap had already gone through.' : 'Cancelled.');
  });
  $('swap').hidden = false; listed(); paint();
  await clock().catch(() => {});
  if (party === 0) { state.salt = hex32(); state.deadline = now() + 600; link.tell({ t: 'salt', salt: state.salt, deadline: state.deadline }); }
  link.onClose = paint; link.onNote = readNotes; readNotes();
}

// ---- page -------------------------------------------------------------------------------------------
async function fixTerms(raw) {
  const terms = checkTerms(raw);
  const [sell, pay] = [await tokenInfo(terms.sellToken), await tokenInfo(terms.payToken)];
  return { terms, tokens: { sell, pay } };
}
function summary(prefix, d, mySide) {
  const listing = t => t.known ? `On this site\u2019s short list of known tokens: ${t.what}` : 'Not on this site\u2019s list of known tokens';
  $(prefix + '-sum').replaceChildren(...[[mySide === 'seller' ? 'You sell' : 'You buy', amount(d.terms.sellAmount, d.tokens.sell)], [`${d.tokens.sell.symbol} contract`, d.tokens.sell.address, listing(d.tokens.sell)],
    [mySide === 'seller' ? 'You are paid in' : 'You pay in', d.tokens.pay.symbol], [`${d.tokens.pay.symbol} contract`, d.tokens.pay.address, listing(d.tokens.pay)]]
    .map(([k, v, small]) => { const row = make('div'), dd = make('dd', '', v); if (small) dd.append(make('small', '', small)); row.append(make('dt', '', k), dd); return row; }));
  const unknown = [d.tokens.sell, d.tokens.pay].filter(t => !t.known), warn = $(prefix + '-warn');
  warn.hidden = !unknown.length;
  warn.textContent = unknown.length ? `Anyone can create a token and give it any name, including a well-known one. ${unknown.map(t => `${t.symbol} at ${t.address}`).join(' and ')} ${unknown.length > 1 ? 'are' : 'is'} not on this site’s short list. Compare the address with a source you trust before you trade.` : '';
}
async function start() {
  try { config = await loadSiteDeployment(location.href); } catch { config = null; }
  if (!config?.swap) { $('off').hidden = false; $('terms-form').hidden = true; stage('terms'); say('Trading is not switched on for this site.'); return; }
  for (const row of document.querySelectorAll('.short')) { row.hidden = config.chainId !== 196n;
    row.replaceChildren(...KNOWN.map(t => { const b = make('button', 'linkish', `Use ${t.label}`); b.type = 'button'; b.title = t.address; b.onclick = () => { $(row.dataset.fill).value = t.address; }; return b; })); }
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
  $('again').onclick = () => { const warning = liveSignature?.(); if (warning) { say(warning); return; } peer?.close(); location.href = location.pathname; };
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
