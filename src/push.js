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

/* The texts, in the language of the device they go to. who: the other player's name, if they gave one. */
const SAY = {
  en: w => (w = w || 'Your friend', { draw: ['It’s a draw', 'The game is over.'], won: ['You won!', 'The game is over.'], lost: [w + ' won', 'The game is over.'], ask: [`${w} asks: “Who are you?”`, 'Choose how to answer.'], turn: ['Your turn', `${w} has played.`], back: ['Your turn', `${w} has joined.`],
    joined: [`${w} has joined your room`, 'Place your fleet to start.'], joinedReady: [`${w} has joined your room`, 'Your fleet is ready. Now they are placing theirs.'], first: ['The game has started', `${w} is ready. You go first.`], second: ['The game has started', `${w} is ready and goes first.`], ready: [`${w} is ready`, 'Place your fleet to start the game.'] }),
  ru: w => (w = w || 'Ваш друг', { draw: ['Ничья', 'Игра окончена.'], won: ['Вы победили!', 'Игра окончена.'], lost: [`Победа: ${w}`, 'Игра окончена.'], ask: [`${w} спрашивает: «Кто вы?»`, 'Выберите ответ.'], turn: ['Ваш ход', `${w} ждёт вашего хода.`], back: ['Ваш ход', `${w} снова в игре.`],
    joined: [`${w} уже в вашей комнате`, 'Расставьте флот, чтобы начать.'], joinedReady: [`${w} уже в вашей комнате`, 'Ваш флот готов. Ждём, пока соперник расставит свой.'], first: ['Игра началась', `Флот соперника готов. Первый ход ваш.`], second: ['Игра началась', `Первым ходит соперник. ${w} уже в игре.`], ready: [`${w} ждёт начала игры`, 'Флот соперника готов. Расставьте свой, чтобы начать.'] }),
  uk: w => (w = w || 'Ваш друг', { draw: ['Нічия', 'Гру закінчено.'], won: ['Ви перемогли!', 'Гру закінчено.'], lost: [`Перемога: ${w}`, 'Гру закінчено.'], ask: [`${w} запитує: «Хто ви?»`, 'Виберіть відповідь.'], turn: ['Ваш хід', `${w} чекає на ваш хід.`], back: ['Ваш хід', `${w} знову у грі.`],
    joined: [`${w} уже у вашій кімнаті`, 'Розставте флот, щоб почати.'], joinedReady: [`${w} уже у вашій кімнаті`, 'Ваш флот готовий. Чекаємо, поки суперник розставить свій.'], first: ['Гра почалася', 'Флот суперника готовий. Перший хід ваш.'], second: ['Гра почалася', `Першим ходить суперник. ${w} уже у грі.`], ready: [`${w} чекає на початок гри`, 'Флот суперника готовий. Розставте свій, щоб почати.'] })
};
export const wording = (lang, kind, who) => (SAY[lang] || SAY.en)(who)[kind];
