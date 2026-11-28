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
walletButton.addEventListener('click', async () => {
  const provider = window.ethereum ?? window.okxwallet;
  if (!provider?.request) { note('No wallet was found in this browser. Install OKX Wallet or MetaMask to settle a job. Checking a deal needs no wallet.', ['try.html', 'Check a deal']); return; }
  walletButton.disabled = true;
  try {
    const accounts = await provider.request({ method: 'eth_requestAccounts' }), address = String(accounts?.[0] ?? '');
    if (!/^0x[0-9a-fA-F]{40}$/.test(address)) throw new Error('No account');
    walletButton.textContent = address.slice(0, 6) + '…' + address.slice(-4); walletButton.title = address;
    note('Wallet connected. You need it only to settle a job whose payment is in escrow.', ['app.html', 'Open the settlement app']);
  } catch (error) {
    note(error?.code === 4001 ? 'You declined the connection. Nothing was shared.' : 'The wallet did not connect. Try again.');
  } finally { walletButton.disabled = false; }
});
