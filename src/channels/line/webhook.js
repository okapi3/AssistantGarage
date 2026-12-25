import {statements} from './events.js';
async function valid(secret, signature, raw) {
  if (!secret || !signature) return false;
  try {
    const key = await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),
      {name:'HMAC',hash:'SHA-256'},false,['verify']);
    return await crypto.subtle.verify('HMAC',key,Uint8Array.from(atob(signature),c=>c.charCodeAt(0)),raw);
  } catch { return false; }
}
export async function handleWebhook(req, env) {
  const raw=await req.arrayBuffer();
  if(!await valid(env.LINE_CHANNEL_SECRET,req.headers.get('x-line-signature'),raw))
    return new Response(null,{status:401});
  let payload;
  try { payload=JSON.parse(new TextDecoder().decode(raw)); } catch {}
  if(!Array.isArray(payload?.events)) return new Response(null,{status:400});
  try {
    const now=Date.now();
    const batch=(await Promise.all(payload.events.map(e=>statements(env,e,now)))).flat();
    if(batch.length) await env.DB.batch(batch);
    return new Response('OK');
  } catch { return new Response(null,{status:503}); }
}
