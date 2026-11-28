import { getAddress, zeroAddress } from 'viem';

export function normalizeDeployment(raw) {
  const keys=['version','chainId','rpcUrl','escrow','adapter','processor','circuitId'];
  // Optional: `record` stores signed deal-check fingerprints, `swap` exchanges two tokens on signed terms.
  const optional=['record','swap'];
  const given=raw?Object.keys(raw).filter(k=>!optional.includes(k)):[];
  if(!raw || given.sort().join(',')!==keys.sort().join(',') || raw.version!==1) throw new Error('Invalid deployment configuration');
  const decimal=(v,name)=>{
    if(typeof v!=='string' || !/^(0|[1-9][0-9]*)$/.test(v)) throw new Error('Invalid '+name);
    return BigInt(v);
  };
  const chainId=decimal(raw.chainId,'chain'), circuitId=decimal(raw.circuitId,'circuit');
  if(chainId!==196n && chainId!==31337n) throw new Error('Only X Layer or a local development chain is supported');
  if(circuitId>=(1n<<256n)) throw new Error('Circuit ID too large');
  const url=new URL(raw.rpcUrl);
  const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if(url.username || url.password || url.hash || (url.protocol!=='https:' && !(local && url.protocol==='http:'))) throw new Error('Use HTTPS RPC or a localhost HTTP endpoint');
  const config={version:1,chainId,circuitId,rpcUrl:url.href};
  for(const name of ['escrow','adapter','processor']) {
    config[name]=getAddress(raw[name]);
    if(config[name]===zeroAddress) throw new Error('Missing deployment address');
  }
  for(const name of optional) if(raw[name]!==undefined) { config[name]=getAddress(raw[name]); if(config[name]===zeroAddress) throw new Error('Missing deployment address'); }
  const all=['escrow','adapter','processor',...optional].filter(name=>config[name]).map(name=>config[name]);
  if(new Set(all).size!==all.length) throw new Error('Deployment addresses must be distinct');
  return Object.freeze(config);
}
// Invitations never choose network, escrow, adapter or circuit for the recipient.
export function assertDeploymentSession(config,session) {
  for(const name of ['chainId','escrow','adapter','processor','circuitId'])
    if(session[name]!==config[name]) throw new Error('Invitation does not match your configured deployment');
}
