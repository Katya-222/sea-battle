/* Web push without content: it only wakes the player's browser, which then fetches the text itself (public/sw.js).
   So the push services of Google, Apple, Mozilla and Microsoft never see anything about a game. */
const b64u = u8 => btoa(String.fromCharCode(...new Uint8Array(u8))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const text = s => new TextEncoder().encode(s), ALG = { name: 'ECDSA', namedCurve: 'P-256' };
const HOSTS = /^(fcm\.googleapis\.com|([\w-]+\.)+push\.services\.mozilla\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)+notify\.windows\.com)$/;
export function goodEndpoint(url, local) {                       // only real push services, so the server can't be sent elsewhere
  try { const u = new URL(url); return url.length < 1000 && (u.protocol === 'https:' && !u.port && HOSTS.test(u.hostname) || local && u.hostname === 'localhost'); } catch { return false; }
}
export async function newKeys() {
  const k = await crypto.subtle.generateKey(ALG, true, ['sign', 'verify']);
  return { pub: b64u(await crypto.subtle.exportKey('raw', k.publicKey)), jwk: await crypto.subtle.exportKey('jwk', k.privateKey) };
}
export async function push(keys, endpoint, topic) {               // true: keep the address, false: the browser has given it up
  const key = await crypto.subtle.importKey('jwk', keys.jwk, ALG, false, ['sign']);
  const body = b64u(text('{"typ":"JWT","alg":"ES256"}')) + '.' + b64u(text(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://sea-battle.app' })));
  const sig = b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text(body)));
  const r = await fetch(endpoint, { method: 'POST', redirect: 'manual', headers: { authorization: `vapid t=${body}.${sig}, k=${keys.pub}`, ttl: '172800', urgency: 'high', topic } });
  if (!r.ok) console.error('push', r.status, (await r.text()).slice(0, 200));
  return r.status !== 404 && r.status !== 410;
}
