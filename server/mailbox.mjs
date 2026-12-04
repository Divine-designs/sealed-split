import { createHash, timingSafeEqual } from 'node:crypto';

export const MAX_MESSAGE_BYTES = 180000;
const slots = new Set(['offer', 'answer', 'buyer-payment', 'provider-payment']);
const digest = value => createHash('sha256').update(value).digest();
// Ephemeral, bounded opaque-message storage for the unaudited rehearsal service.
// No decryption keys, masks, plaintext or access logs. Restarts discard rooms.
// `frontendOrigin` is for a split deployment: the pages are served from another origin (which proxies
// /_sealed/ here), so that origin, and only that one, is also accepted in a browser's Origin header.
export function createMailbox({ origin, frontendOrigin, now = Date.now, ttlMs = 1800000, maxRooms = 256 } = {}) {
  const expectedOrigin = new URL(origin).origin, rooms = new Map();
  const pageOrigins = new Set([expectedOrigin, ...(frontendOrigin ? [new URL(frontendOrigin).origin] : [])]);
  function prune() { for (const [id, room] of rooms) if (room.expires <= now()) rooms.delete(id); }
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: {
    'content-type': 'application/json', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
  } });
  return async function handle(request) {
    prune();
    const url = new URL(request.url), requestOrigin = request.headers.get('origin');
    if (url.origin !== expectedOrigin || (requestOrigin && !pageOrigins.has(requestOrigin))) return json({error:'Origin rejected'},403);
    if (url.search || url.hash) return json({error:'Unexpected URL parameters'},400);
    if (url.pathname === '/_sealed/capabilities' && request.method === 'GET') return json({version:1,ttlMs,maxMessageBytes:MAX_MESSAGE_BYTES});
    const match = /^\/_sealed\/rooms\/([a-f0-9]{32})(?:\/(offer|answer|buyer-payment|provider-payment))?$/.exec(url.pathname);
    if (!match) return json({error:'Not found'},404);
    const [,id,slot] = match;
    const authorization = request.headers.get('authorization') ?? '';
    if (!/^Bearer [a-f0-9]{64}$/.test(authorization)) return json({error:'Room unavailable'},404);
    const auth = digest(authorization.slice(7));
    let room = rooms.get(id);
    if (!slot && request.method === 'POST') {
      if (!pageOrigins.has(requestOrigin)) return json({error:'Origin required'},403);
      if (room) return timingSafeEqual(auth,room.auth) ? json({expires:room.expires}) : json({error:'Room unavailable'},404);
      if (rooms.size >= maxRooms) return json({error:'Invitation capacity reached; try later'},503);
      room={auth,expires:now()+ttlMs,messages:new Map()};rooms.set(id,room);
      return json({expires:room.expires},201);
    }
    if (!room || !timingSafeEqual(auth,room.auth)) return json({error:'Room unavailable or expired'},404);
    if (!slots.has(slot)) return json({error:'Invalid message slot'},400);
    if (request.method === 'GET') return room.messages.has(slot) ? json({message:room.messages.get(slot)}) : json({message:null},200);
    if (request.method !== 'PUT') return json({error:'Method not allowed'},405);
    if (!pageOrigins.has(requestOrigin)) return json({error:'Origin required'},403);
    const length = Number(request.headers.get('content-length'));
    if (length > MAX_MESSAGE_BYTES) return json({error:'Message too large'},413);
    let body;
    try {
      const reader=request.body?.getReader();if(!reader)throw new Error();
      let bytes=0;const chunks=[];
      while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>MAX_MESSAGE_BYTES){await reader.cancel();return json({error:'Message too large'},413);}chunks.push(value);}
      body=Buffer.concat(chunks).toString('utf8');
      // Validate only the encrypted envelope, never interpret plaintext.
      const parsed=JSON.parse(body);
      if(Object.keys(parsed).sort().join(',')!=='ciphertext,iv,v' || parsed.v!==1 || !/^[a-f0-9]{24}$/.test(parsed.iv) ||
        typeof parsed.ciphertext!=='string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(parsed.ciphertext) || parsed.ciphertext.length<24)throw new Error();
    } catch {return json({error:'Invalid encrypted envelope'},400);}
    // Re-check after body awaits; expiration and concurrent writes cannot slip by.
    if(room.expires<=now()||rooms.get(id)!==room){if(rooms.get(id)===room)rooms.delete(id);return json({error:'Room expired'},404);}
    const previous=room.messages.get(slot);
    if(previous!==undefined && previous!==body)return json({error:'Message already set; create a fresh session'},409);
    room.messages.set(slot,body);
    return json({stored:true});
  };
}
