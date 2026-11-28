// Credentials stay in local memory: never put them in invitations or reports.
// Public STUN endpoint documented by Cloudflare; it is not a TURN relay.
export const PUBLIC_STUN='stun:stun.cloudflare.com:3478';
export function connectionConfiguration({mode='assisted',turnText='',forceRelay=false}={}) {
  if(!['local','assisted'].includes(mode) || typeof turnText!=='string' || turnText.length>16000 || typeof forceRelay!=='boolean') throw new Error('Invalid connection settings');
  if(mode==='local') {
    if(turnText.trim() || forceRelay)throw new Error('Relay settings require assisted connection mode');
    return {iceServers:[],iceTransportPolicy:'all'};
  }
  const iceServers=[{urls:PUBLIC_STUN}];
  if(turnText.trim()) {
    let parsed;try{parsed=JSON.parse(turnText);}catch{throw new Error('Relay credentials must be valid JSON');}
    const entries=Array.isArray(parsed)?parsed:parsed?.iceServers;
    if(!Array.isArray(entries) || !entries.length || entries.length>8)throw new Error('Supply an iceServers array from your relay operator');
    for(const entry of entries) {
      if(!entry || Object.keys(entry).some(k=>!['urls','username','credential'].includes(k)))throw new Error('Unsupported relay settings');
      const urls=typeof entry.urls==='string'?[entry.urls]:entry.urls;
      if(!Array.isArray(urls)||!urls.length||urls.length>8)throw new Error('Invalid relay URLs');
      let turn=false;
      for(const url of urls) {
        if(typeof url!=='string'||url.length>512||! /^(stun|stuns|turn|turns):(?:[a-zA-Z0-9.-]+|\[[a-fA-F0-9:]+\])(?::[0-9]{1,5})?(?:\?transport=(?:udp|tcp))?$/.test(url))throw new Error('Invalid relay URL');
        if(/^turns?:/.test(url))turn=true;
      }
      if(turn && (typeof entry.username!=='string'||!entry.username||entry.username.length>512||typeof entry.credential!=='string'||!entry.credential||entry.credential.length>2048))throw new Error('TURN requires a temporary username and credential');
      iceServers.push({urls:[...urls],...(turn?{username:entry.username,credential:entry.credential}:{})});
    }
  }
  if(forceRelay&&!iceServers.some(s=>(Array.isArray(s.urls)?s.urls:[s.urls]).some(u=>/^turns?:/.test(u))))throw new Error('Relay-only mode requires TURN credentials');
  return {iceServers,iceTransportPolicy:forceRelay?'relay':'all'};
}
export function readConnectionSettings(document) {
  return connectionConfiguration({mode:document.getElementById('connection-mode').value,
    turnText:document.getElementById('turn-config').value,forceRelay:document.getElementById('relay-only').checked});
}
