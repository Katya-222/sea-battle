/* The online server.
   Room    one object per invite code: holds the game, checks every move, sends each player only what they may see.
           A game that has started is never deleted. Players are recognised by a cookie the server sets, by the key in
           their private return link, or by what their browser remembers. A copy of every room is kept in Archive.
   Archive one object for everything: stores finished games and the trained computer.
   Vault   one object: seals games into encrypted files and opens them again. The key never leaves the server.
   Trainer one object: every night it studies the new games and trains, a few seconds at a time (src/learn.js). */
import { DurableObject } from 'cloudflare:workers';
import E from '../public/engine.js';
import L from './learn.js';
import R from './review.js';
import SELF from './baseline.json';
import { goodEndpoint, newKeys, push, wording } from './push.js';

const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';               // no I, L or O: easy to misread
const CODE = /^[A-HJKMNP-Z]{5}$/, DAY = 864e5, MAX_GAME = 400_000;
const KEY = /^[a-z0-9]{16,64}$/, newKey = () => [...crypto.getRandomValues(new Uint8Array(16))].map(n => n.toString(16).padStart(2, '0')).join('');
const device = req => (req.headers.get('cookie') || '').match(/(?:^|;\s*)sb=([a-z0-9]{32})(?:;|$)/)?.[1] || null;
/* The review page (public/review.html) opens with a private link. Only this fingerprint of its key is in the code; to replace
   the key, put the SHA-256 of a new long random one here. */
const REVIEW = '8dce387780f4e5639e1916918b0a901df4cd6b40d38defd01a04d5b93b242f0b';
const mayReview = async req => { const k = req.headers.get('x-key') || ''; return k.length >= 32 && [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(k)))].map(n => n.toString(16).padStart(2, '0')).join('') === REVIEW; };
const nameOf = t => [...String(t ?? '').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim()].slice(0, 20).join('');   // a player's name, as their friend sees it
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });

const PREVIEW = {
  uk: { name: 'Морський бій', title: 'Морський бій: зіграємо?', text: 'Сховайте свій флот, дізнайтеся, що приховує противник, і знищте обидва форти. Грайте з другом або з комп’ютером, безкоштовно й без реєстрації.', alt: 'Поле з білими й червоними фігурами' },
  ru: { name: 'Морской бой', title: 'Морской бой: сыграем?', text: 'Спрячьте свой флот, узнайте, что скрывает противник, и уничтожьте оба форта. Играйте с другом или с компьютером, бесплатно и без регистрации.', alt: 'Поле с белыми и красными фигурами' }
};

export default {
  async fetch(req, env) {
    const url = new URL(req.url), path = url.pathname, archive = () => env.ARCHIVE.get(env.ARCHIVE.idFromName('main'));
    const origin = req.headers.get('origin');
    if (origin && new URL(origin).host !== url.host) return json({ error: 'other site' }, 403);

    if (path === '/api/me' && req.method === 'GET') {        // this browser's friend games; renews the cookie for 400 days
      const id = device(req) || newKey();
      return json({ games: device(req) ? await archive().games(id) : [] }, 200, { 'set-cookie': `sb=${id}; Path=/; Max-Age=34560000; HttpOnly; SameSite=Lax${url.protocol === 'https:' ? '; Secure' : ''}` });
    }
    if (path === '/api/room' && req.method === 'POST') {
      let o = {}; try { o = JSON.parse((await req.text()).slice(0, 200) || '{}') || {}; } catch { }
      for (let i = 0; i < 8; i++) {
        const code = [...crypto.getRandomValues(new Uint32Array(5))].map(n => LETTERS[n % LETTERS.length]).join('');
        if (await env.ROOMS.get(env.ROOMS.idFromName(code)).open(code, o.memory === true, o.notes === true)) return json({ code });
      }
      return json({ error: 'busy' }, 503);
    }
    const room = path.match(/^\/api\/room\/([A-Z]{5})$/);
    if (room && CODE.test(room[1])) {
      if (req.headers.get('upgrade') !== 'websocket') return json({ error: 'websocket only' }, 426);
      return env.ROOMS.get(env.ROOMS.idFromName(room[1])).fetch(req);
    }
    const own = path.match(/^\/(uk|ua|ru)\/?$/);             // the same page with a link preview in that language; the texts themselves are in public/text.js
    if (own) {
      const l = own[1] === 'ua' ? 'uk' : own[1], P = PREVIEW[l]; if (path !== '/' + l) return Response.redirect(url.origin + '/' + l, 301);
      const page = await env.ASSETS.fetch(new Request(url.origin + '/')), set = (sel, v) => [sel, { element(e) { e.setAttribute('content', v); } }];
      return [set('meta[name=description]', P.text), set('meta[property="og:description"]', P.text), set('meta[property="og:title"]', P.title), set('meta[property="og:site_name"]', P.name), set('meta[property="og:url"]', 'https://sea-battle.app/' + l), set('meta[property="og:image"]', `https://sea-battle.app/preview-${l}.jpg`), set('meta[property="og:image:alt"]', P.alt),
        ['html', { element(e) { e.setAttribute('lang', l); } }], ['title', { element(e) { e.setInnerContent(P.name); } }]].reduce((r, [sel, h]) => r.on(sel, h), new HTMLRewriter()).transform(page);
    }
    /* notifications: a browser's push address, and the text of its latest one */
    if (path === '/api/push' && req.method === 'GET') return json({ key: await archive().pushKey() });
    if (path === '/api/notice' && req.method === 'GET') return json(device(req) ? await archive().notice(device(req)) : null);
    if ((path === '/api/push' || path === '/api/forget') && req.method === 'POST') {
      const id = device(req), text = await req.text(); let m; try { m = JSON.parse(text.slice(0, 3000)) || {}; } catch { return json({ error: 'bad' }, 400); }
      if (!id) return json({ error: 'no cookie' }, 400);
      if (path === '/api/forget') {                          // take a room that isn't being played off this player's list
        const code = String(m.code); if (!CODE.test(code)) return json({ error: 'bad' }, 400);
        const seat = await archive().seatOf(id, code); if (seat < 0) return json({ ok: true });
        return json({ ok: await env.ROOMS.get(env.ROOMS.idFromName(code)).forget(seat, code) });
      }
      if (m.endpoint !== null && !goodEndpoint(String(m.endpoint), env.TRAIN_SMALL === '1')) return json({ error: 'bad' }, 400);
      await archive().subscribe(id, m.endpoint, ['ru', 'uk'].includes(m.lang) ? m.lang : 'en'); return json({ ok: true });
    }
    if (path === '/api/model' && req.method === 'GET') return json(await archive().model() || {}, 200, { 'cache-control': 'public, max-age=300' });
    if (path === '/api/game' && req.method === 'POST') {     // a finished game against the computer
      const text = await req.text(); if (text.length > MAX_GAME) return json({ error: 'too long' }, 413);
      let g; try { g = JSON.parse(text); } catch { return json({ error: 'bad' }, 400); }
      if (g?.v !== 1 || g.kind !== 'cpu' || !Array.isArray(g.init) || g.init.length !== 102 || !Array.isArray(g.acts) || g.acts.length < 20 || (g.winner !== 0 && g.winner !== 1 && g.winner !== 'draw')) return json({ error: 'bad' }, 400);
      return json({ saved: await archive().add('cpu', text) });
    }
    if (path.startsWith('/api/file/') && req.method === 'POST') {   // saved game files
      const text = await req.text(); if (text.length > 1_500_000) return json({ error: 'too long' }, 413);
      let m; try { m = JSON.parse(text); } catch { return json({ error: 'bad' }, 400); }
      const vault = env.VAULT.get(env.VAULT.idFromName('main')), what = path.slice(10);
      if (what === 'seal') return json(await vault.sealComputerGame(m.rec, m.notes));
      if (what === 'look') return json(await vault.look(String(m.file), m.turn));
      if (what === 'start') return json(await vault.start(String(m.file), m.turn, String(m.with)));
    }
    if (path === '/api/training' && req.method === 'GET') return json(await env.TRAINER.get(env.TRAINER.idFromName('main')).status());
    if (path.startsWith('/api/review') && req.method === 'GET') {   // finished games and the computer's habits
      if (!await mayReview(req)) return json({ error: 'not allowed' }, 403);
      const trainer = env.TRAINER.get(env.TRAINER.idFromName('main')), id = path.match(/^\/api\/review\/(\d{1,9})$/);
      if (path === '/api/review') return json({ ...await trainer.report(), games: await archive().finished(), unfinished: await archive().unfinished() });
      const text = id && await archive().finishedGame(+id[1]); if (!text) return json({ error: 'not found' }, 404);
      const rec = JSON.parse(text); let found = []; if (rec.kind === 'cpu') try { found = R.review(rec).found.map(({ board, ...f }) => f); } catch { }
      return json({ rec, found, checks: R.CHECKS });
    }
    return json({ error: 'not found' }, 404);
  },
  async scheduled(event, env) { const t = env.TRAINER.get(env.TRAINER.idFromName('main')); await t.begin(); await t.report(); }   // nightly, see wrangler.jsonc
};

export class Archive extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS games (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, at INTEGER, game TEXT)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, at INTEGER, info TEXT, room TEXT)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS seats (device TEXT, code TEXT, seat INTEGER, PRIMARY KEY (device, code))');
    this.sql.exec('CREATE TABLE IF NOT EXISTS pushes (device TEXT PRIMARY KEY, endpoint TEXT, notice TEXT)');
    try { this.sql.exec("ALTER TABLE pushes ADD COLUMN lang TEXT DEFAULT 'en'"); } catch { /* already there */ }
    this.sql.exec('CREATE TABLE IF NOT EXISTS models (version INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, model TEXT)');
  }
  add(kind, game) {
    const today = this.sql.exec('SELECT COUNT(*) AS n FROM games WHERE at > ?', Date.now() - 864e5).one().n;
    if (this.sql.exec('SELECT 1 FROM games WHERE at > ? AND kind = ? AND game = ? LIMIT 1', Date.now() - 30 * 864e5, kind, game).toArray().length) return true;   // sent twice
    if (today >= 3000) return false;                         // a ceiling, so nobody can fill the storage
    this.sql.exec('INSERT INTO games (kind, at, game) VALUES (?, ?, ?)', kind, Date.now(), game); return true;
  }
  list(after) { return this.sql.exec('SELECT id, kind, at, game FROM games WHERE id > ? ORDER BY id LIMIT 10', after).toArray(); }
  finished() {                                             // the latest finished games, without the moves
    return this.sql.exec("SELECT id, kind, at, json_extract(game,'$.level') AS level, json_extract(game,'$.ai') AS ai, json_extract(game,'$.winner') AS winner, json_array_length(game,'$.acts') AS acts FROM games WHERE json_extract(game,'$.winner') IS NOT NULL ORDER BY id DESC LIMIT 300").toArray();
  }
  unfinished() { return this.sql.exec("SELECT id, kind, at FROM games WHERE json_extract(game,'$.winner') IS NULL").toArray(); }
  finishedGame(id) { return this.sql.exec("SELECT game FROM games WHERE id = ? AND json_extract(game,'$.winner') IS NOT NULL", id).toArray()[0]?.game || null; }
  model() { const r = this.sql.exec('SELECT model FROM models ORDER BY version DESC LIMIT 1').toArray()[0]; return r ? JSON.parse(r.model) : null; }
  /* friend rooms: a second copy, and who sits where */
  keepRoom(code, info, room) { this.sql.exec('INSERT OR REPLACE INTO rooms (code, at, info, room) VALUES (?, ?, ?, ?)', code, Date.now(), info, room); }
  getRoom(code) { return this.sql.exec('SELECT room FROM rooms WHERE code = ?', code).toArray()[0]?.room || null; }
  dropRoom(code) { this.sql.exec('DELETE FROM rooms WHERE code = ?', code); this.sql.exec('DELETE FROM seats WHERE code = ?', code); }
  sit(id, code, seat) { this.sql.exec('INSERT OR REPLACE INTO seats (device, code, seat) VALUES (?, ?, ?)', id, code, seat); }
  seatOf(id, code) { return this.sql.exec('SELECT seat FROM seats WHERE device = ? AND code = ?', id, code).toArray()[0]?.seat ?? -1; }
  stand(code, seat) { this.sql.exec('DELETE FROM seats WHERE code = ? AND seat = ?', code, seat); }
  /* notifications */
  keys() { return this.pk ??= (async () => { let k = await this.ctx.storage.get('pushKeys'); if (!k) { k = await newKeys(); await this.ctx.storage.put('pushKeys', k); } return k; })(); }
  async pushKey() { return (await this.keys()).pub; }              // the public half
  subscribe(id, endpoint, lang) { if (!endpoint) { this.sql.exec('DELETE FROM pushes WHERE device = ?', id); return; } this.sql.exec('DELETE FROM pushes WHERE endpoint = ? AND device <> ?', endpoint, id); this.sql.exec('INSERT INTO pushes (device, endpoint, lang) VALUES (?, ?, ?) ON CONFLICT (device) DO UPDATE SET endpoint = excluded.endpoint, lang = excluded.lang', id, endpoint, lang); }
  notice(id) { const t = this.sql.exec('SELECT notice FROM pushes WHERE device = ?', id).toArray()[0]?.notice; return t ? JSON.parse(t) : null; }
  async notify(code, seat, kind, who) {
    const to = this.sql.exec('SELECT p.device, p.endpoint, p.lang FROM pushes p JOIN seats s ON s.device = p.device WHERE s.code = ? AND s.seat = ? LIMIT 10', code, seat).toArray(); if (!to.length) return;
    const keys = await this.keys();
    for (const t of to) {
      const [title, body] = wording(t.lang, kind, who);
      this.sql.exec('UPDATE pushes SET notice = ? WHERE device = ?', JSON.stringify({ code, title, body }), t.device);
      try { if (!await push(keys, t.endpoint, code)) this.sql.exec('DELETE FROM pushes WHERE device = ? AND endpoint = ?', t.device, t.endpoint); } catch (e) { console.error('push failed', e); }
    }
  }
  copySeats(from, to) { this.sql.exec('INSERT OR REPLACE INTO seats (device, code, seat) SELECT device, ?, seat FROM seats WHERE code = ?', to, from); }
  async vaultKey(key) { const old = await this.ctx.storage.get('vaultKey'); if (!old && key) await this.ctx.storage.put('vaultKey', key); return old || key || null; }   // second copy of the file key
  games(id) {
    return this.sql.exec('SELECT s.code, s.seat, r.at, r.info FROM seats s JOIN rooms r ON r.code = s.code WHERE s.device = ? ORDER BY r.at DESC LIMIT 40', id).toArray().map(r => {
      const i = JSON.parse(r.info); return { code: r.code, at: r.at, name: i.names?.[1 - r.seat] || '', stage: i.stage, turns: i.turns, yours: i.actor === r.seat, won: i.winner === null ? null : i.winner === r.seat };
    });
  }
  newest() { return this.sql.exec('SELECT COALESCE(MAX(id), 0) AS n FROM games').one().n; }
  setModel(text) { JSON.parse(text); return this.sql.exec('INSERT INTO models (at, model) VALUES (?, ?) RETURNING version', Date.now(), text).one().version; }
}

const NOTE = 200;                                       // longest note about a piece
const tidyNotes = (notes, last = Infinity) => Object.fromEntries(Object.entries(notes || {}).filter(([id, x]) => /^\d{1,3}$/.test(id) && typeof x?.t === 'string' && x.t.trim() && x.n <= last).slice(0, 102).map(([id, x]) => [id, { t: x.t.slice(0, NOTE), n: x.n }]));

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"t":"ping"}', '{"t":"pong"}'));   // answered without waking the room
    ctx.blockConcurrencyWhile(async () => { this.r = await ctx.storage.get('room') || null; if (this.r && !this.r.seen) this.r.seen = [Date.now(), Date.now()]; if (this.r) E.upgrade(this.r.state, this.r.rec); });
  }
  archive() { return this.env.ARCHIVE.get(this.env.ARCHIVE.idFromName('main')); }
  async open(code, memory = false, notes = false) {
    if (this.r || await this.archive().getRoom(code)) return false;
    this.r = { code, tokens: [null, null], ready: [null, null], state: null, rec: null, saved: false, memory, notes }; await this.save(); return true;
  }
  /* ---- copies made from saved files (called by Vault) ---- */
  async openCopy(code, tokens, state, rec, pad = null) {
    if (!await this.open(code)) return false;
    Object.assign(this.r, { tokens, state: E.upgrade(state, rec), rec, memory: !!state.memory, notes: !!pad, pad }); await this.save(); return true;
  }
  peek() { const r = this.r; return r ? { live: this.live(), tokens: r.tokens, ok: r.copyOk || [false, false] } : null; }
  async askCopy(seat) { const r = this.r; if (!r) return; r.copyAsk = seat; await this.save(); this.tell(1 - seat, this.lobby(1 - seat)); }
  /* Written to disk before anyone sees a move, then copied to Archive. A running game has no expiry at all;
     rooms where no game was started go after 60 days, finished ones after 180. */
  async save() {
    const r = this.r, db = this.ctx.storage; await db.put('room', r);
    if (this.live()) await db.deleteAlarm(); else await db.setAlarm(Date.now() + (r.state ? 180 : 60) * DAY);
    const info = { names: r.names, stage: !r.state ? 'setup' : r.state.winner !== null ? 'over' : E.stuck(r.state) ? 'stalemate' : 'playing', turns: r.state ? r.state.n : 0, actor: this.live() ? E.actor(r.state) : null, winner: r.state ? r.state.winner : null };
    this.ctx.waitUntil(this.archive().keepRoom(r.code, JSON.stringify(info), JSON.stringify(r)).catch(e => console.error('copy failed', e)));
  }
  async alarm() {
    if (!this.r || this.live()) return;                      // never delete a running game
    await this.archive().dropRoom(this.r.code); this.r = null; for (const ws of this.ctx.getWebSockets()) ws.close(4004, 'expired'); await this.ctx.storage.deleteAll(); }

  async fetch(req) {
    const code = new URL(req.url).pathname.slice(-5);
    if (!this.r) { const copy = await this.archive().getRoom(code); if (copy) { this.r = JSON.parse(copy); await this.ctx.storage.put('room', this.r); } }   // restore from the second copy
    const id = device(req);
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server); server.serializeAttachment({ id });
    return new Response(null, { status: 101, webSocket: client });
  }
  seats(seat) { return this.ctx.getWebSockets().filter(ws => ws.readyState === 1 && ws.deserializeAttachment()?.seat === seat); }
  tell(seat, msg) { const text = JSON.stringify(msg); for (const ws of this.seats(seat)) try { ws.send(text); } catch { } }
  live() { return !!this.r.state && this.r.state.winner === null && !E.stuck(this.r.state); }
  fleet(seat) { const l = this.r.ready[seat]; return l && seat ? l.map(p => ({ t: p.t, x: E.W - 1 - p.x, y: E.H - 1 - p.y })) : l; }   // a player's own fleet, as they placed it
  lobby(seat) { return { t: 'room', memory: !!this.r.memory, notes: !!this.r.notes, host: seat === 0, name: this.name(1 - seat), fleet: this.fleet(seat), code: this.r.code, friend: this.seats(1 - seat).length > 0, joined: !!this.r.tokens[1 - seat], ready: !!this.r.ready[seat], friendReady: !!this.r.ready[1 - seat], live: this.live(), key: this.r.tokens[seat], copyAsk: this.live() && this.r.copyAsk === 1 - seat, copyOk: !!this.r.copyOk?.[seat], freeAt: this.freeAt(1 - seat), freed: this.r.freed || null }; }
  name(seat) { return this.r.names?.[seat] || ''; }
  /* A notification for a player who isn't looking at the game: no page open, or only in the background. */
  nudge(seat, kind) {                                         // kinds and their texts: src/push.js
    if (this.seats(seat).some(ws => !ws.deserializeAttachment().away)) return;
    this.ctx.waitUntil(this.archive().notify(this.r.code, seat, kind, this.name(1 - seat)).catch(e => console.error('notify failed', e)));
  }
  nudgeTurn(seat, kind = 'turn') {                            // after the other player did something
    const s = this.r.state;
    if (s.winner !== null) return this.nudge(seat, s.winner === 'draw' ? 'draw' : s.winner === seat ? 'won' : 'lost');
    if (this.live() && E.actor(s) === seat) this.nudge(seat, s.phase === 'answer' ? 'ask' : kind);
  }
  /* Take the room off a player's list. Not while a game is running; a room nobody is left in goes at once. */
  async forget(seat, code) {
    const r = this.r; if (!r) { await this.archive().dropRoom(code); return true; }
    if (this.live()) return false;
    await this.archive().stand(r.code, seat); for (const ws of this.seats(seat)) { ws.serializeAttachment({}); ws.close(4004, 'removed'); }
    if (r.state) return true;                                 // a finished game stays for the friend
    r.tokens[seat] = null; r.ready = [null, null]; if (r.names) r.names[seat] = null;
    if (!r.tokens[1 - seat]) { await this.archive().dropRoom(r.code); this.r = null; await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); return true; }
    await this.save(); this.tell(1 - seat, { t: 'left' }); this.tell(1 - seat, this.lobby(1 - seat)); return true;
  }
  freeAt(seat) { return this.r.tokens[seat] ? (this.r.seen?.[seat] || 0) + (this.env.TRAIN_SMALL === '1' ? 1500 : 2 * DAY) : 0; }   // a friend's place can be freed after two days away
  story(seat) { try { const { story, since } = E.rebuild(this.r.rec, undefined, seat); return { story: (this.r.state.memory ? since : story).slice(-60), since: since.slice(-60) }; } catch { return { story: [], since: [] }; } }
  view(seat) { const v = E.shown(this.r.state, seat); return seat ? E.flipView(v) : v; }   // both players sit at the bottom

  async webSocketMessage(ws, text) {
    let m; try { if (text.length > 20_000) return; m = JSON.parse(text); } catch { return; }
    if (m.t === 'ping') return ws.send('{"t":"pong"}');
    const r = this.r; if (!r) return ws.close(4004, 'missing');
    if (m.t === 'hello') {
      const { id } = ws.deserializeAttachment() || {}, keys = [].concat(m.token || [], m.keys || []).map(String).filter(k => KEY.test(k)).slice(0, 60);
      let joined = false, seat = -1; for (const k of keys) if (seat < 0) seat = r.tokens.indexOf(k);          // return link or remembered key
      if (seat < 0 && id) { seat = await this.archive().seatOf(id, r.code); if (seat >= 0 && !r.tokens[seat]) seat = -1; }   // the cookie
      if (seat < 0) { seat = r.tokens.indexOf(null); if (seat < 0) return ws.close(4001, 'full'); r.tokens[seat] = newKey(); joined = !!r.tokens[1 - seat]; }
      ws.serializeAttachment({ id, seat, away: m.away === true }); if (typeof m.name === 'string') (r.names ??= [null, null])[seat] = nameOf(m.name); (r.seen ??= [0, 0])[seat] = Date.now(); if (id) await this.archive().sit(id, r.code, seat); await this.save();
      for (const s of [0, 1]) this.tell(s, this.lobby(s));
      if (joined) { if (r.state) this.nudgeTurn(1 - seat, 'back'); else this.nudge(1 - seat, r.ready[1 - seat] ? 'joinedReady' : 'joined'); }
      const only = r.state && E.onlyAnswer(r.state);           // left open before questions were answered automatically, or in a copied game
      if (only) { const ev = E.apply(r.state, only); r.rec.acts.push(only); await this.finish(); await this.save(); this.tell(1 - seat, { t: 'events', ev: seat ? E.viewEvents(ev, 0) : E.flipEvents(E.viewEvents(ev, 1)), view: this.view(1 - seat) }); }
      if (r.state) ws.send(JSON.stringify({ t: 'sync', view: this.view(seat), notes: r.pad?.[seat] || null, ...this.story(seat) }));
      return;
    }
    const seat = ws.deserializeAttachment()?.seat; if (seat !== 0 && seat !== 1) return;

    if (m.t === 'away') { ws.serializeAttachment({ ...ws.deserializeAttachment(), away: m.on === true }); return ws.send('{"t":"pong"}'); }
    if (m.t === 'name') { (r.names ??= [null, null])[seat] = nameOf(m.name); await this.save(); for (const s of [0, 1]) this.tell(s, this.lobby(s)); return; }
    if ((m.t === 'memory' || m.t === 'notes') && seat === 0 && !this.live()) {    // whoever made the room chooses; the friend has to agree again
      if (!!r[m.t] !== (m.on === true)) { r[m.t] = m.on === true; r.ready[1] = null; await this.save(); }
      for (const s of [0, 1]) this.tell(s, this.lobby(s)); return;
    }
    if (m.t === 'note' && r.pad && r.state) {                // a player's own note about an enemy piece; the other player never gets it
      const id = m.id, text = String(m.text ?? '').slice(0, NOTE); if (!Number.isInteger(id) || id < 0 || id >= r.state.pieces.length) return ws.send('{"t":"err"}');
      if (text.trim()) r.pad[seat][id] = { t: text, n: r.state.n }; else delete r.pad[seat][id];
      await this.save(); return this.tell(seat, { t: 'noted', id, note: r.pad[seat][id] || null });
    }
    if (m.t === 'setup' && !this.live()) {                   // fleet ready (also for a rematch), or null to change it
      let list = null;
      if (Array.isArray(m.list) && m.list.length === 51) {
        list = m.list.map(p => ({ t: String(p?.t), x: Number(p?.x), y: Number(p?.y) }));
        if (seat) list = list.map(p => ({ ...p, x: E.W - 1 - p.x, y: E.H - 1 - p.y }));
        if (!E.checkSetup(seat, list)) return ws.send('{"t":"err"}');
      }
      r.ready[seat] = list;
      if (r.ready[0] && r.ready[1]) {
        const first = crypto.getRandomValues(new Uint8Array(1))[0] & 1;
        const rnd = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
        r.state = E.newGame(r.ready[0], r.ready[1], first, rnd); r.state.polite = true; if (r.memory) r.state.memory = true;
        r.rec = E.record(r.state, 'pvp', r.memory ? { memory: true } : {}); r.saved = false; r.ready = [null, null]; r.copyAsk = null; r.copyOk = [false, false]; r.pad = r.notes ? [{}, {}] : null;
        await this.save();
        for (const s of [0, 1]) this.tell(s, { t: 'start', view: this.view(s), notes: r.pad?.[s] || null });
        this.nudge(1 - seat, first === 1 - seat ? 'first' : 'second');
      } else { await this.save(); for (const s of [0, 1]) this.tell(s, this.lobby(s)); if (list) this.nudge(1 - seat, 'ready'); }
      return;
    }
    if (m.t === 'act' && r.state) {
      let a = {}; for (const k of ['id', 'x', 'y', 'dir', 'target', 'n']) if (Number.isInteger(m.a?.[k])) a[k] = m.a[k];
      if (Array.isArray(m.a?.with)) a.with = m.a.with.slice(0, 3).filter(Number.isInteger);
      a.k = String(m.a?.k); if (seat) a = E.flipAction(a);
      let ev; const before = structuredClone(r.state);
      try { if (E.actor(r.state) !== seat) throw new Error('not your turn'); ev = E.apply(r.state, a); }
      catch { r.state = before; return ws.send(JSON.stringify({ t: 'sync', view: this.view(seat) })); }
      r.rec.acts.push(a); const only = E.onlyAnswer(r.state); if (only) { ev.push(...E.apply(r.state, only)); r.rec.acts.push(only); }   // nothing to choose: nobody has to wait
      await this.finish(); await this.save();
      for (const s of [0, 1]) { const e = E.viewEvents(ev, s); this.tell(s, { t: 'events', ev: s ? E.flipEvents(e) : e, view: this.view(s) }); }
      this.nudgeTurn(1 - seat);
      return;
    }
    if (m.t === 'export' && r.state) {
      const file = await this.env.VAULT.get(this.env.VAULT.idFromName('main')).seal({ rec: { ...r.rec, winner: r.state.winner }, seat, code: r.code, tokens: r.tokens, pad: r.pad || null }, { game: 'friend', turn: r.state.n });
      return ws.send(JSON.stringify({ t: 'file', name: `sea-battle-${r.code}-turn-${r.state.n}.seabattle`, file }));
    }
    if (m.t === 'copy' && r.copyAsk === 1 - seat) {          // answer to: may your friend open a copy with someone else?
      r.copyAsk = null; if (m.ok === true) (r.copyOk ??= [false, false])[1 - seat] = true;
      await this.save(); for (const s of [0, 1]) this.tell(s, this.lobby(s)); this.tell(1 - seat, { t: 'copied', ok: m.ok === true }); return;
    }
    if (m.t === 'readmit' && r.tokens[1 - seat] && !this.seats(1 - seat).length && Date.now() > this.freeAt(1 - seat)) {   // the friend lost every way back in: free their seat
      r.tokens[1 - seat] = null; if (r.names) r.names[1 - seat] = null; r.freed = Date.now(); await this.archive().stand(r.code, 1 - seat); await this.save(); this.tell(seat, this.lobby(seat)); return;
    }
    if (m.t === 'leave') await this.forget(seat, r.code);
  }
  async finish() {                                    // keep the game for training, once
    const r = this.r; if (!r.rec || r.saved || r.rec.resumed || r.state.winner === null || r.rec.acts.length < 40) return;
    r.saved = true; r.rec.winner = r.state.winner;
    try { await this.archive().add('pvp', JSON.stringify(r.rec)); } catch { r.saved = false; }
  }
  webSocketClose(ws, code) { try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch { } this.gone(ws); }
  webSocketError(ws) { this.gone(ws); }
  gone(ws) { const seat = ws.deserializeAttachment()?.seat; if (this.r && (seat === 0 || seat === 1)) { (this.r.seen ??= [0, 0])[seat] = Date.now(); this.ctx.waitUntil(this.ctx.storage.put('room', this.r)); } if (this.r && (seat === 0 || seat === 1) && !this.seats(seat).filter(w => w !== ws).length) this.tell(1 - seat, { ...this.lobby(1 - seat), friend: false }); }
}

/* A saved game file is JSON: a readable header, and the whole game (both sides' positions, every action, both players' keys)
   compressed and encrypted with AES-GCM. The header is authenticated too, so any change to the file makes it unreadable. */
const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode(...u8.subarray(i, i + 8192)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const pipe = async (u8, t) => new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(t)).arrayBuffer());
export class Vault extends DurableObject {
  archive() { return this.env.ARCHIVE.get(this.env.ARCHIVE.idFromName('main')); }
  room(code) { return this.env.ROOMS.get(this.env.ROOMS.idFromName(code)); }
  async key() {                                            // made once, kept in two places
    if (this.k) return this.k;
    let raw = await this.ctx.storage.get('key') || await this.archive().vaultKey(null);
    if (!raw) raw = b64(crypto.getRandomValues(new Uint8Array(32)));
    raw = await this.archive().vaultKey(raw); await this.ctx.storage.put('key', raw);
    return this.k = await crypto.subtle.importKey('raw', unb64(raw), 'AES-GCM', false, ['encrypt', 'decrypt']);
  }
  async seal(game, about) {
    const head = { app: 'sea-battle', v: 1, ...about, saved: new Date().toISOString() }, iv = crypto.getRandomValues(new Uint8Array(12)), enc = new TextEncoder();
    const packed = await pipe(enc.encode(JSON.stringify(game)), new CompressionStream('gzip'));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(JSON.stringify(head)) }, await this.key(), packed);
    return JSON.stringify({ ...head, iv: b64(iv), data: b64(new Uint8Array(data)) }, null, 1);
  }
  async unseal(file) {
    const { iv, data, ...head } = JSON.parse(file);
    const packed = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv), additionalData: new TextEncoder().encode(JSON.stringify(head)) }, await this.key(), unb64(data));
    return { head, game: JSON.parse(new TextDecoder().decode(await pipe(new Uint8Array(packed), new DecompressionStream('gzip')))) };
  }
  async sealComputerGame(rec, notes) {
    try {
      const { state } = E.rebuild(rec); return { name: `sea-battle-computer-turn-${state.n}.seabattle`, file: await this.seal({ rec: { ...rec, winner: state.winner }, seat: 0, pad: notes ? [tidyNotes(notes), {}] : null }, { game: 'computer', turn: state.n }) };
    } catch { return { error: 'bad' }; }
  }
  cut(rec, turn) {                                         // the first action of a turn, or the very last position
    const { turns } = E.rebuild(rec), t = Number.isInteger(turn) ? turns.find(q => q.n === turn) : null;
    return { at: t ? t.at : rec.acts.length, turns };
  }
  async look(file, turn) {                                 // a preview from the file owner's side only
    let u; try { u = await this.unseal(file); } catch { return { error: 'This isn\u2019t a Sea Battle file from this site, or it has been changed.' }; }
    const { rec, seat, code } = u.game, { at, turns } = this.cut(rec, turn), { state } = E.rebuild(rec, at), v = E.shown(state, seat);
    return { ...u.head, last: turns[turns.length - 1].n, turn: state.n, over: state.winner !== null, code: code || null, view: seat ? E.flipView(v) : v };
  }
  async start(file, turn, mode) {
    let u; try { u = await this.unseal(file); } catch { return { error: 'This file can\u2019t be opened.' }; }
    const { seat, code, tokens } = u.game, { at } = this.cut(u.game.rec, turn);
    let rec = { ...u.game.rec, acts: u.game.rec.acts.slice(0, at), winner: null, resumed: true };
    if (E.rebuild(rec).state.winner !== null) return { error: 'The game was already over at that point. Choose an earlier turn.' };
    const now = code ? await this.room(code).peek() : null, ends = E.rebuild(rec), pad = u.game.pad && u.game.pad.map((p, i) => i === seat || mode === 'same' ? tidyNotes(p, ends.state.n) : {});   // notes written later in the game are left out
    if (mode === 'same' && !code) return { error: 'This was a game against the computer.' };
    if (mode !== 'same' && now?.live && !now.ok[seat]) {    // the copy would give someone else the friend's pieces
      await this.room(code).askCopy(seat); return { ask: true };
    }
    if (mode === 'computer') {
      if (seat) rec = E.flipRecord(rec); rec.kind0 = rec.kind0 || rec.kind; if (ends.state.polite) rec.acts.push({ k: 'mode', polite: false });
      const r = E.rebuild(rec, undefined, 0); return { rec, state: r.state, story: rec.memory ? [] : r.story.slice(-60), notes: pad && pad[seat] };
    }
    if (!ends.state.polite) rec.acts.push({ k: 'mode', polite: true });
    const { state } = E.rebuild(rec), keys = mode === 'same' ? (now ? now.tokens : tokens).map((k, i) => k || (i === seat ? newKey() : null)) : [null, null];
    if (mode !== 'same') keys[seat] = newKey();
    for (let i = 0; i < 8; i++) {
      const c = [...crypto.getRandomValues(new Uint32Array(5))].map(n => LETTERS[n % LETTERS.length]).join('');
      if (await this.room(c).openCopy(c, keys, state, rec, pad)) { if (mode === 'same') await this.archive().copySeats(code, c); return { code: c, key: keys[seat] }; }
    }
    return { error: 'The server is busy. Try again.' };
  }
}

export class Trainer extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS starts (id INTEGER PRIMARY KEY AUTOINCREMENT, start TEXT)');
  }
  archive() { return this.env.ARCHIVE.get(this.env.ARCHIVE.idFromName('main')); }
  async begin() {                                          // start a night's training, if there is anything new
    const old = await this.ctx.storage.get('job') || {};
    if (old.phase === 'study' || old.phase === 'practice') { await this.ctx.storage.setAlarm(Date.now() + 100); return 'already running'; }
    const newest = await this.archive().newest();
    const stats = await this.ctx.storage.get('stats'), again = !!stats && stats.v !== 2;   // studied games that were given up: start over without them
    if (old.began && !again && newest <= (old.after || 0)) return 'nothing new';
    if (again) { old.after = 0; await this.ctx.storage.delete('stats'); this.sql.exec('DELETE FROM starts'); }
    const small = this.env.TRAIN_SMALL === '1';            // a miniature run, for testing
    await this.ctx.storage.put('job', { phase: 'study', began: Date.now(), after: old.after || 0, budget: 2500, rounds: small ? 1 : 3, last: small ? 20 : 400, fails: 0, lastResult: old.lastResult || null });
    await this.ctx.storage.setAlarm(Date.now() + 100); return 'started';
  }
  async status() {                                         // public: progress only, no games
    let j = await this.ctx.storage.get('job'); if (!j) { await this.begin(); j = await this.ctx.storage.get('job'); }   // the very first training starts by itself
    const st = await this.ctx.storage.get('stats'), q = j.phase === 'practice' ? await this.ctx.storage.get('search') : null;
    return { phase: j.phase, began: j.began, ended: j.ended || null, studied: st ? st.games : 0, ignored: st ? st.ignored : 0, practice: q ? { played: q.played, of: L.total(q), round: q.round, stage: q.stage } : null, lastResult: j.lastResult, slices: j.slices || 0, fails: j.fails, error: j.error || null };
  }
  /* Mistakes the computer keeps making (src/review.js): looks at the games that are new, then returns the totals. */
  report() { return this.reporting ??= this.reviewNew().finally(() => { this.reporting = null; }); }
  async reviewNew() {
    let book = await this.ctx.storage.get('book'), seen = 0; if (!book || book.v !== R.VERSION) book = R.newBook();
    for (let k = 0; k < 5; k++) {                          // up to 50 games at a time; the next visit goes on from there
      const page = await this.archive().list(book.after); if (!page.length) break;
      for (const g of page) {
        book.after = g.id; seen++; if (g.kind !== 'cpu') continue;
        try { const rec = JSON.parse(g.game); if (rec.winner !== null) R.tally(book, R.review(rec)); } catch { book.bad++; }
      }
    }
    if (seen) await this.ctx.storage.put('book', book);
    return { checks: R.CHECKS, sums: book.sums, shots: book.shots, unreadable: book.bad, selfplay: SELF };
  }
  async alarm() {
    const db = this.ctx.storage, j = await db.get('job'); if (!j || (j.phase !== 'study' && j.phase !== 'practice')) return;
    if (j.trying) { j.fails++; j.budget = Math.max(200, j.budget >> 1); }   // the last slice was cut off: take smaller ones
    if (j.fails > 12) { j.phase = 'stopped'; j.trying = false; await db.put('job', j); return; }
    j.trying = true; await db.put('job', j); await db.setAlarm(Date.now() + 90_000); await db.sync();   // a safety net if this slice dies
    try { if (j.phase === 'study') await this.study(j); else await this.practise(j); j.error = null; }
    catch (e) { j.fails++; j.error = String(e?.message || e).slice(0, 200); }
    j.trying = false; j.slices = (j.slices || 0) + 1; await db.put('job', j);
    if (j.phase === 'study' || j.phase === 'practice') await db.setAlarm(Date.now() + (j.error ? 5000 : 50)); else await db.deleteAlarm();
  }
  async study(j) {
    const db = this.ctx.storage, st = await db.get('stats') || L.newStats(), page = await this.archive().list(j.after);
    for (const g of page) { for (const s of L.learn(st, g.game)) this.sql.exec('INSERT INTO starts (start) VALUES (?)', s); j.after = g.id; }
    await db.put('stats', st); if (page.length) return;
    this.sql.exec('DELETE FROM starts WHERE id <= (SELECT MAX(id) FROM starts) - 1000');
    const old = await this.archive().model() || {}, styles = old.ai === L.AI && old.styles?.length ? old.styles : L.STYLES;
    if (st.games) await this.archive().setModel(JSON.stringify({ ...old, version: (old.version || 0) + 1, ai: L.AI, styles, ...L.tables(st) }));   // habits help at once
    else if (old.place) await this.archive().setModel(JSON.stringify({ ...old, version: (old.version || 0) + 1, ai: L.AI, styles, place: undefined, moved: undefined }));
    await db.put('search', L.newSearch(styles, j.rounds, j.last)); j.phase = 'practice';
  }
  async practise(j) {
    const db = this.ctx.storage, q = await db.get('search'), old = await this.archive().model() || {}, model = old.place ? { place: old.place, moved: old.moved } : null;
    const ids = this.sql.exec('SELECT id FROM starts').toArray().map(r => r.id);
    for (let used = 0; used < j.budget;) {
      const job = L.nextGame(q, ids.length);
      if (!job) {
        const v = L.verdict(q), styles = old.ai === L.AI && old.styles?.length ? old.styles : L.STYLES, st = await db.get('stats');
        if (v.accepted) await this.archive().setModel(JSON.stringify({ ...old, version: (old.version || 0) + 1, ai: L.AI, styles: [v.style, ...styles.slice(0, 2)] }));
        j.lastResult = { wins: v.wins, games: v.games, accepted: v.accepted, practised: q.played, computerWon: st.cpuWins, ofGames: st.cpu, lostTo: st.lostTo };
        j.phase = 'idle'; j.ended = Date.now(); await db.delete('search'); return;
      }
      const row = job.start >= 0 && ids[job.start] ? this.sql.exec('SELECT start FROM starts WHERE id = ?', ids[job.start]).toArray()[0] : null;
      const b = L.battle(job.me, job.foe, model, row && JSON.parse(row.start), job.seat); L.score(q, job, b.r); used += b.k;
    }
    await db.put('search', q);
  }
}
