import { boundedText, siteURL } from './site-config.mjs';
const slots=new Set(['offer','answer','buyer-payment','provider-payment']);
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const unhex=text=>Uint8Array.from(text.match(/../g),x=>parseInt(x,16));
const encode=bytes=>{let text='';for(const b of bytes)text+=String.fromCharCode(b);return btoa(text);};
const decode=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));
export function parseInviteLink(pageUrl) {
  const url=new URL(pageUrl);
  if(!url.hash)return null;
  const match=/^#invite=v1\.([a-f0-9]{32})\.([a-f0-9]{64})\.([a-f0-9]{64})$/.exec(url.hash);
  if(!match)throw new Error('Invalid invitation link');
  return Object.freeze({id:match[1],capability:match[2],key:match[3]});
}
export async function checkInviteService(pageUrl,fetcher=globalThis.fetch) {
  const response=await fetcher(siteURL(pageUrl,'_sealed/capabilities'),{credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw new Error('Invitation service unavailable. Use the configured preview server or advanced manual exchange.');
  const data=JSON.parse(await boundedText(response,2000));
  if(data.version!==1)throw new Error('Unsupported invitation service');
}
export async function openInviteChannel({pageUrl,invite,fetcher=globalThis.fetch,crypto=globalThis.crypto,signal,now=Date.now,pollMs=1000}) {
  siteURL(pageUrl,'');
  const fresh=!invite;
  if(fresh)invite={id:hex(crypto.getRandomValues(new Uint8Array(16))),capability:hex(crypto.getRandomValues(new Uint8Array(32))),key:hex(crypto.getRandomValues(new Uint8Array(32)))};
  const link=new URL('app.html',siteURL(pageUrl,''));link.hash=`invite=v1.${invite.id}.${invite.capability}.${invite.key}`;
  invite=parseInviteLink(link.href); // Strict validation even for direct callers.
  const key=await crypto.subtle.importKey('raw',unhex(invite.key),'AES-GCM',false,['encrypt','decrypt']);
  const cached=new Map();
  async function request(slot,method='GET',body) {
    if(signal?.aborted)throw new Error('Invitation exchange cancelled');
    const response=await fetcher(siteURL(pageUrl,`_sealed/rooms/${invite.id}${slot?'/'+slot:''}`),{
      method,body,headers:{authorization:'Bearer '+invite.capability,...(body?{'content-type':'application/json'}:{})},
      cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
      signal:signal?AbortSignal.any([signal,AbortSignal.timeout(10000)]):AbortSignal.timeout(10000),
    });
    if(!response.ok)throw new Error(response.status===409?'Invitation message already set. Disconnect and create a fresh session.':'Invitation service unavailable, expired or full. No new signature was requested automatically.');
    return JSON.parse(await boundedText(response,185000));
  }
  if(fresh)await request('','POST');
  const aad=slot=>new TextEncoder().encode(`sealed-split:v1:${invite.id}:${slot}`);
  const assertSlot=slot=>{if(!slots.has(slot))throw new Error('Invalid invitation message type');};
  return Object.freeze({link:link.href,
    async send(slot,value) {
      assertSlot(slot);
      const plaintext=JSON.stringify(value,(_,v)=>typeof v==='bigint'?String(v):v);
      const bytes=new TextEncoder().encode(plaintext);
      if(bytes.length>100000)throw new Error('Invitation message too large');
      if(cached.has(slot) && cached.get(slot).plaintext!==plaintext)throw new Error('Cannot replace a signed invitation message');
      if(!cached.has(slot)){
        // Reserve before the first await: concurrent retries must use identical
        // ciphertext, and a competing payload must not replace the reservation.
        const body=(async()=>{
          const iv=crypto.getRandomValues(new Uint8Array(12));
          const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(slot),tagLength:128},key,bytes);
          return JSON.stringify({v:1,iv:hex(iv),ciphertext:encode(new Uint8Array(ciphertext))});
        })();
        cached.set(slot,{plaintext,body});
      }
      await request(slot,'PUT',await cached.get(slot).body);
    },
    async receive(slot) {
      assertSlot(slot);const data=await request(slot);
      if(data.message===null)return null;
      if(typeof data.message!=='string' || data.message.length>180000)throw new Error('Invalid encrypted invitation');
      try {
        const envelope=JSON.parse(data.message);
        if(envelope.v!==1 || !/^[a-f0-9]{24}$/.test(envelope.iv) || typeof envelope.ciphertext!=='string')throw new Error();
        const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:unhex(envelope.iv),additionalData:aad(slot),tagLength:128},key,decode(envelope.ciphertext));
        if(bytes.byteLength>100000)throw new Error();
        return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
      }catch{throw new Error('Invitation message authentication failed');}
    },
    async waitFor(slot,deadlineMs) {
      if(!Number.isSafeInteger(deadlineMs) || deadlineMs>now()+1800000)throw new Error('Invalid invitation deadline');
      while(now()<deadlineMs){
        const value=await this.receive(slot);if(value!==null)return value;
        await new Promise((resolve,reject)=>{
          if(signal?.aborted){reject(new Error('Invitation exchange cancelled'));return;}
          const stop=()=>{clearTimeout(timer);reject(new Error('Invitation exchange cancelled'));};
          const timer=setTimeout(()=>{signal?.removeEventListener('abort',stop);resolve();},Math.min(pollMs,Math.max(1,deadlineMs-now())));
          signal?.addEventListener('abort',stop,{once:true});
        });
      }
      throw new Error('Invitation session expired. Review a fresh session to try again.');
    },
  });
}
