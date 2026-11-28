// Landing page. No wallet, RPC, private inputs or engine imports.
const $ = id => document.getElementById(id);

// The picture at the top: you are the buyer, the seller's number is hidden in this page's memory.
// It shows the idea only. The real check runs a circuit between two people's browsers.
const range = $('play-range'), answer = $('play-answer'), chip = $('play-chip'), go = $('play-go');
const money = n => '$' + n.toLocaleString('en-US');
const pick = () => 400 + 50 * (globalThis.crypto?.getRandomValues ? crypto.getRandomValues(new Uint8Array(1))[0] % 29 : Math.floor(Math.random() * 29));
let seller = pick();
function show(kind, title, text) {
  answer.className = 'answer' + (kind ? ' ' + kind : '');
  answer.replaceChildren(Object.assign(document.createElement('strong'), { textContent: title }), Object.assign(document.createElement('span'), { textContent: text }));
}
const waiting = () => show('', '?', 'Press the button. The circuit compares the two numbers without showing either.');
range.addEventListener('input', () => { $('play-you').textContent = money(Number(range.value)); waiting(); });
go.addEventListener('click', () => {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  go.disabled = true; chip.classList.add('busy'); show('', '…', 'The circuit is comparing two scrambled numbers.');
  setTimeout(() => {
    chip.classList.remove('busy'); go.disabled = false;
    if (Number(range.value) >= seller) show('yes', 'They fit.', 'A deal is possible. You still do not know their number, and they do not know yours.');
    else show('no', 'No fit.', 'Not at these numbers. Their limit stays sealed, and so does yours.');
  }, still ? 0 : 700);
});
$('play-new').addEventListener('click', () => { seller = pick(); waiting(); });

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
    try { localStorage.setItem('sealed-split-wallet', choice.rdns || 'browser'); } catch { /* storage unavailable */ }
    note(`Connected with ${choice.name}. The settlement app will not ask you again.`, ['app.html', 'Settle a job']);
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

// If this person connected here before, show their address again without asking the wallet to
// open anything: eth_accounts answers silently and returns nothing if the site is not authorised.
setTimeout(async () => {
  let id = ''; try { id = localStorage.getItem('sealed-split-wallet') ?? ''; } catch { /* storage unavailable */ }
  const choice = id && installed().find(w => (w.rdns || 'browser') === id);
  if (!choice) return;
  try {
    const address = String((await choice.provider.request({ method: 'eth_accounts' }))?.[0] ?? '');
    if (/^0x[0-9a-fA-F]{40}$/.test(address)) { walletButton.textContent = address.slice(0, 6) + '…' + address.slice(-4); walletButton.title = `${choice.name}: ${address}`; }
  } catch { /* stay disconnected */ }
}, 350);
