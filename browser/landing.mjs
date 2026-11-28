// Landing-page illustration only. No wallet, RPC, private inputs or engine imports.
// The provider's answer below is a fixed example and is visible in this source.
const $ = id => document.getElementById(id);
const shares = [25, 50, 75, 100];
const providerAccepts = [false, true, true, true];
const sheet = $('demo-sheet'), draw = $('demo-draw'), reset = $('demo-reset'), reveal = $('demo-reveal');
const inputs = [...sheet.querySelectorAll('input[data-i]')];
const cell = i => sheet.querySelector(`[data-t="${i}"]`);
const say = (title, copy) => { $('demo-title').textContent = title; $('demo-copy').textContent = copy; };
function seal(i) {
  const bar = document.createElement('span');
  bar.className = 'seal'; bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', 'Sealed');
  cell(i).replaceChildren(bar);
}
function show(i, text) {
  const word = document.createElement('span');
  word.className = 'shown'; word.textContent = text;
  cell(i).replaceChildren(word);
}
function randomIndex() {
  if (globalThis.crypto?.getRandomValues) return crypto.getRandomValues(new Uint8Array(1))[0] & 3;
  return Math.floor(Math.random() * 4);
}
draw.addEventListener('click', () => {
  const drawn = randomIndex(), deal = inputs[drawn].checked && providerAccepts[drawn];
  for (const input of inputs) input.disabled = true;
  if (deal) {
    const bar = cell(drawn).querySelector('.seal');
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    bar.classList.add('lift');
    setTimeout(() => show(drawn, 'Accepted'), still ? 0 : 480);
    say(`Deal. Provider gets ${shares[drawn]}%.`, 'You both ticked the split that was drawn. Every other answer stays sealed.');
  } else {
    say('No deal on this draw.', 'You are not told which split was drawn. Their ticks stay sealed, and so do yours.');
  }
  draw.disabled = true; reset.hidden = false; reveal.hidden = false;
});
reveal.addEventListener('click', () => {
  shares.forEach((_, i) => show(i, providerAccepts[i] ? 'Accepted' : 'Not accepted'));
  $('demo-copy').textContent += ' Shown here only because this is a demo.';
  reveal.hidden = true;
});
reset.addEventListener('click', () => {
  shares.forEach((_, i) => seal(i));
  for (const input of inputs) input.disabled = false;
  say('Nothing drawn yet.', 'One split is picked at random. Your ticks cannot change which one.');
  draw.disabled = false; reset.hidden = true; reveal.hidden = true;
});

// Connect wallet: only on a click, never on page load. The wallet is needed to settle a job that is
// in escrow; checking a deal needs none. Nothing is stored and no transaction or signature is requested.
const walletButton = $('wallet'), walletNote = $('wallet-note');
function note(text, link) {
  walletNote.replaceChildren(document.createTextNode(text));
  if (link) { const a = document.createElement('a'); a.href = link[0]; a.textContent = link[1]; walletNote.append(' ', a); }
  walletNote.hidden = false;
}
// A browser can hold several wallets (Brave's own next to OKX Wallet). They announce themselves by
// EIP-6963; prefer OKX Wallet, then MetaMask, and say which one was used.
const announced = new Map();
window.addEventListener('eip6963:announceProvider', event => { const d = event.detail; if (d?.provider?.request && typeof d.info?.name === 'string') announced.set(String(d.info.rdns || d.info.name), { name: d.info.name.slice(0, 40), rdns: String(d.info.rdns || ''), provider: d.provider }); });
try { window.dispatchEvent(new Event('eip6963:requestProvider')); } catch { /* older browser */ }
function installed() {
  const list = [...announced.values()], order = ['com.okex.wallet', 'io.metamask'], rank = w => { const i = order.indexOf(w.rdns); return i < 0 ? 2 : i; };
  if (window.okxwallet?.request && !list.some(w => w.rdns === 'com.okex.wallet' || w.provider === window.okxwallet)) list.push({ name: 'OKX Wallet', rdns: 'com.okex.wallet', provider: window.okxwallet });
  if (window.ethereum?.request && !list.length) list.push({ name: 'your browser wallet', rdns: '', provider: window.ethereum });
  return list.sort((a, b) => rank(a) - rank(b));
}
// The list a person chooses from: every wallet found in this browser, then the two we suggest if
// they are not installed. Clicking a found wallet asks that wallet, and only that one, to connect.
const dialog = $('wallet-dialog'), walletList = $('wallet-list'), dialogNote = $('wallet-dialog-note');
const suggested = [['com.okex.wallet', 'OKX Wallet', 'https://web3.okx.com/'], ['io.metamask', 'MetaMask', 'https://metamask.io/download/']];
function row(name, detail, control) {
  const li = document.createElement('li'), label = document.createElement('span'), strong = document.createElement('b'), small = document.createElement('small');
  strong.textContent = name; small.textContent = detail; label.append(strong, small); li.append(label, control); return li;
}
async function connectWith(choice) {
  dialogNote.textContent = `Asking ${choice.name} to connect. Look for its window.`;
  try {
    const accounts = await choice.provider.request({ method: 'eth_requestAccounts' }), address = String(accounts?.[0] ?? '');
    if (!/^0x[0-9a-fA-F]{40}$/.test(address)) throw new Error('No account');
    walletButton.textContent = address.slice(0, 6) + '…' + address.slice(-4); walletButton.title = `${choice.name}: ${address}`;
    note(`Connected with ${choice.name}. You need a wallet only to settle a job whose payment is in escrow, or to sign a result.`, ['app.html', 'Open the settlement app']);
    dialogNote.textContent = ''; dialog.close();
  } catch (error) {
    dialogNote.textContent = error?.code === 4001 ? 'You declined the connection. Nothing was shared.' : error?.code === -32002 ? `${choice.name} already has a request waiting. Open the wallet and answer it.`
      : `${choice.name} did not connect${error?.message ? ': ' + String(error.message).slice(0, 120) : ''}. Unlock the wallet and try again.`;
  }
}
function openWalletList() {
  const found = installed();
  walletList.replaceChildren(...found.map(w => { const b = document.createElement('button'); b.className = 'btn'; b.type = 'button'; b.textContent = 'Connect'; b.addEventListener('click', () => connectWith(w)); return row(w.name, 'Found in this browser', b); }),
    ...suggested.filter(([rdns]) => !found.some(w => w.rdns === rdns)).map(([, name, url]) => { const a = document.createElement('a'); a.className = 'btn quiet'; a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = 'Install'; return row(name, 'Not installed in this browser', a); }));
  dialogNote.textContent = found.length ? '' : 'No wallet was found in this browser. Install one, reload this page, and it will appear here.';
  if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
}
$('wallet-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
walletButton.addEventListener('click', openWalletList);
