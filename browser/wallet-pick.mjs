// Which wallet to use when a browser has several (for example Brave's own wallet next to OKX Wallet).
// Wallets announce themselves by the EIP-6963 events; older ones only set window.okxwallet or
// window.ethereum. Nothing here asks a wallet for anything: it only lists what is installed.
const announced = new Map();
const preferred = ['com.okex.wallet', 'io.metamask'];
const rank = w => { const i = preferred.indexOf(w.rdns); return i < 0 ? preferred.length : i; };
export function watchWallets(target = globalThis) {
  if (!target?.addEventListener) return;
  target.addEventListener('eip6963:announceProvider', event => {
    const d = event?.detail;
    if (!d?.provider?.request || typeof d.info?.name !== 'string') return;
    const rdns = typeof d.info.rdns === 'string' ? d.info.rdns.slice(0, 80) : '';
    announced.set(rdns || d.info.name, { id: rdns || d.info.name.slice(0, 40), name: d.info.name.slice(0, 40), rdns, provider: d.provider });
  });
  try { target.dispatchEvent(new target.Event('eip6963:requestProvider')); } catch { /* no event support: fall back below */ }
}
// Installed wallets, OKX Wallet first, then MetaMask, then the rest.
export function wallets(target = globalThis) {
  const list = [...announced.values()];
  if (target.okxwallet?.request && !list.some(w => w.rdns === 'com.okex.wallet' || w.provider === target.okxwallet))
    list.push({ id: 'com.okex.wallet', name: 'OKX Wallet', rdns: 'com.okex.wallet', provider: target.okxwallet });
  if (target.ethereum?.request && !list.some(w => w.provider === target.ethereum) && !list.length)
    list.push({ id: 'browser', name: 'Browser wallet', rdns: '', provider: target.ethereum });
  return list.sort((a, b) => rank(a) - rank(b));
}
// Which wallet the person last connected on this site, so the next page does not ask again.
// Only the wallet's name is kept, never an address or a key.
const KEY = 'sealed-split-wallet';
export const rememberWallet = id => { try { globalThis.localStorage?.setItem(KEY, String(id)); } catch { /* storage unavailable */ } };
export const rememberedWallet = () => { try { return globalThis.localStorage?.getItem(KEY) ?? ''; } catch { return ''; } };
export const walletById = (id, target = globalThis) => { const list = wallets(target); return list.find(w => w.id === id) ?? list[0]; };
