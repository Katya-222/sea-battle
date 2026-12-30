/* The online server.
   Room    one object per invite code: holds the game, checks every move, sends each player only what they may see.
           A game that has started is never deleted. Players are recognised by a cookie the server sets, by the key in
           their private return link, or by what their browser remembers. A copy of every room is kept in Archive.
   Archive one object for everything: stores finished games and the trained computer.
   Trainer one object: every night it studies the new games and trains, a few seconds at a time (src/learn.js). */
import { DurableObject } from 'cloudflare:workers';
import E from '../public/engine.js';
import L from './learn.js';

const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';               // no I, L or O: easy to misread
const CODE = /^[A-HJKMNP-Z]{5}$/, DAY = 864e5, MAX_GAME = 400_000;
const KEY = /^[a-z0-9]{16,64}$/, newKey = () => [...crypto.getRandomValues(new Uint8Array(16))].map(n => n.toString(16).padStart(2, '0')).join('');
const device = req => (req.headers.get('cookie') || '').match(/(?:^|;\s*)sb=([a-z0-9]{32})(?:;|$)/)?.[1] || null;
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });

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
      for (let i = 0; i < 8; i++) {
        const code = [...crypto.getRandomValues(new Uint32Array(5))].map(n => LETTERS[n % LETTERS.length]).join('');
        if (await env.ROOMS.get(env.ROOMS.idFromName(code)).open(code)) return json({ code });
      }
      return json({ error: 'busy' }, 503);
    }
    const room = path.match(/^\/api\/room\/([A-Z]{5})$/);
    if (room && CODE.test(room[1])) {
      if (req.headers.get('upgrade') !== 'websocket') return json({ error: 'websocket only' }, 426);
      return env.ROOMS.get(env.ROOMS.idFromName(room[1])).fetch(req);
    }
    if (path === '/api/model' && req.method === 'GET') return json(await archive().model() || {}, 200, { 'cache-control': 'public, max-age=300' });
    if (path === '/api/game' && req.method === 'POST') {     // a finished game against the computer
      const text = await req.text(); if (text.length > MAX_GAME) return json({ error: 'too long' }, 413);
      let g; try { g = JSON.parse(text); } catch { return json({ error: 'bad' }, 400); }
      if (g?.v !== 1 || g.kind !== 'cpu' || !Array.isArray(g.init) || g.init.length !== 102 || !Array.isArray(g.acts) || g.acts.length < 20) return json({ error: 'bad' }, 400);
      return json({ saved: await archive().add('cpu', text) });
    }
    if (path === '/api/training' && req.method === 'GET') return json(await env.TRAINER.get(env.TRAINER.idFromName('main')).status());
    return json({ error: 'not found' }, 404);
  },
  async scheduled(event, env) { await env.TRAINER.get(env.TRAINER.idFromName('main')).begin(); }   // nightly, see wrangler.jsonc
};

export class Archive extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS games (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, at INTEGER, game TEXT)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, at INTEGER, info TEXT, room TEXT)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS seats (device TEXT, code TEXT, seat INTEGER, PRIMARY KEY (device, code))');
    this.sql.exec('CREATE TABLE IF NOT EXISTS models (version INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, model TEXT)');
  }
  add(kind, game) {
    const today = this.sql.exec('SELECT COUNT(*) AS n FROM games WHERE at > ?', Date.now() - 864e5).one().n;
    if (today >= 3000) return false;                         // a ceiling, so nobody can fill the storage
    this.sql.exec('INSERT INTO games (kind, at, game) VALUES (?, ?, ?)', kind, Date.now(), game); return true;
  }
  list(after) { return this.sql.exec('SELECT id, kind, at, game FROM games WHERE id > ? ORDER BY id LIMIT 10', after).toArray(); }
  model() { const r = this.sql.exec('SELECT model FROM models ORDER BY version DESC LIMIT 1').toArray()[0]; return r ? JSON.parse(r.model) : null; }
  /* friend rooms: a second copy, and who sits where */
  keepRoom(code, info, room) { this.sql.exec('INSERT OR REPLACE INTO rooms (code, at, info, room) VALUES (?, ?, ?, ?)', code, Date.now(), info, room); }
  getRoom(code) { return this.sql.exec('SELECT room FROM rooms WHERE code = ?', code).toArray()[0]?.room || null; }
  dropRoom(code) { this.sql.exec('DELETE FROM rooms WHERE code = ?', code); this.sql.exec('DELETE FROM seats WHERE code = ?', code); }
  sit(id, code, seat) { this.sql.exec('INSERT OR REPLACE INTO seats (device, code, seat) VALUES (?, ?, ?)', id, code, seat); }
  seatOf(id, code) { return this.sql.exec('SELECT seat FROM seats WHERE device = ? AND code = ?', id, code).toArray()[0]?.seat ?? -1; }
  stand(code, seat) { this.sql.exec('DELETE FROM seats WHERE code = ? AND seat = ?', code, seat); }
  games(id) {
    return this.sql.exec('SELECT s.code, s.seat, r.at, r.info FROM seats s JOIN rooms r ON r.code = s.code WHERE s.device = ? ORDER BY r.at DESC LIMIT 40', id).toArray().map(r => {
      const i = JSON.parse(r.info); return { code: r.code, at: r.at, stage: i.stage, turns: i.turns, yours: i.actor === r.seat, won: i.winner === null ? null : i.winner === r.seat };
    });
  }
  newest() { return this.sql.exec('SELECT COALESCE(MAX(id), 0) AS n FROM games').one().n; }
  setModel(text) { JSON.parse(text); return this.sql.exec('INSERT INTO models (at, model) VALUES (?, ?) RETURNING version', Date.now(), text).one().version; }
}

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => { this.r = await ctx.storage.get('room') || null; });
  }
  archive() { return this.env.ARCHIVE.get(this.env.ARCHIVE.idFromName('main')); }
  async open(code) {
    if (this.r || await this.archive().getRoom(code)) return false;
    this.r = { code, tokens: [null, null], ready: [null, null], state: null, rec: null, saved: false }; await this.save(); return true;
  }
  /* Written to disk before anyone sees a move, then copied to Archive. A running game has no expiry at all;
     rooms where no game was started go after 60 days, finished ones after 180. */
  async save() {
    const r = this.r, db = this.ctx.storage; await db.put('room', r);
    if (this.live()) await db.deleteAlarm(); else await db.setAlarm(Date.now() + (r.state ? 180 : 60) * DAY);
    const info = { stage: !r.state ? 'setup' : r.state.winner !== null ? 'over' : E.stuck(r.state) ? 'stalemate' : 'playing', turns: r.state ? r.state.n : 0, actor: this.live() ? E.actor(r.state) : null, winner: r.state ? r.state.winner : null };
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
  lobby(seat) { return { t: 'room', code: this.r.code, friend: this.seats(1 - seat).length > 0, joined: !!this.r.tokens[1 - seat], ready: !!this.r.ready[seat], friendReady: !!this.r.ready[1 - seat], live: this.live(), key: this.r.tokens[seat] }; }
  view(seat) { const v = E.view(this.r.state, seat); return seat ? E.flipView(v) : v; }   // both players sit at the bottom

  async webSocketMessage(ws, text) {
    let m; try { if (text.length > 20_000) return; m = JSON.parse(text); } catch { return; }
    if (m.t === 'ping') return ws.send('{"t":"pong"}');
    const r = this.r; if (!r) return ws.close(4004, 'missing');
    if (m.t === 'hello') {
      const { id } = ws.deserializeAttachment() || {}, keys = [].concat(m.token || [], m.keys || []).map(String).filter(k => KEY.test(k)).slice(0, 4);
      let seat = -1; for (const k of keys) if (seat < 0) seat = r.tokens.indexOf(k);          // return link or remembered key
      if (seat < 0 && id) { seat = await this.archive().seatOf(id, r.code); if (seat >= 0 && !r.tokens[seat]) seat = -1; }   // the cookie
      if (seat < 0) { seat = r.tokens.indexOf(null); if (seat < 0) return ws.close(4001, 'full'); r.tokens[seat] = newKey(); }
      ws.serializeAttachment({ id, seat }); if (id) await this.archive().sit(id, r.code, seat); await this.save();
      for (const s of [0, 1]) this.tell(s, this.lobby(s));
      if (r.state) ws.send(JSON.stringify({ t: 'sync', view: this.view(seat) }));
      return;
    }
    const seat = ws.deserializeAttachment()?.seat; if (seat !== 0 && seat !== 1) return;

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
        r.state = E.newGame(r.ready[0], r.ready[1], first, rnd); r.state.polite = true;
        r.rec = E.record(r.state, 'pvp', {}); r.saved = false; r.ready = [null, null];
        await this.save();
        for (const s of [0, 1]) this.tell(s, { t: 'start', view: this.view(s) });
      } else { await this.save(); for (const s of [0, 1]) this.tell(s, this.lobby(s)); }
      return;
    }
    if (m.t === 'act' && r.state) {
      let a = {}; for (const k of ['id', 'x', 'y', 'dir', 'target', 'n']) if (Number.isInteger(m.a?.[k])) a[k] = m.a[k];
      a.k = String(m.a?.k); if (seat) a = E.flipAction(a);
      let ev; const before = structuredClone(r.state);
      try { if (E.actor(r.state) !== seat) throw new Error('not your turn'); ev = E.apply(r.state, a); }
      catch { r.state = before; return ws.send(JSON.stringify({ t: 'sync', view: this.view(seat) })); }
      r.rec.acts.push(a); await this.finish(); await this.save();
      for (const s of [0, 1]) { const e = E.viewEvents(ev, s); this.tell(s, { t: 'events', ev: s ? E.flipEvents(e) : e, view: this.view(s) }); }
      return;
    }
    if (m.t === 'readmit' && r.tokens[1 - seat] && !this.seats(1 - seat).length) {   // the friend lost every way back in: free their seat
      r.tokens[1 - seat] = null; await this.archive().stand(r.code, 1 - seat); await this.save(); this.tell(seat, this.lobby(seat)); return;
    }
    if (m.t === 'leave') {
      if (this.live()) return;                               // a running game can only be put aside, never dropped
      await this.archive().stand(r.code, seat); if (r.state) return;     // finished game: only off this player's list
      r.tokens[seat] = null; r.ready = [null, null];
      ws.serializeAttachment({}); await this.save(); this.tell(1 - seat, { t: 'left' }); this.tell(1 - seat, this.lobby(1 - seat));
    }
  }
  async finish() {                                    // keep the game for training, once
    const r = this.r; if (!r.rec || r.saved || r.state.winner === null || r.rec.acts.length < 40) return;
    r.saved = true; r.rec.winner = r.state.winner;
    try { await this.archive().add('pvp', JSON.stringify(r.rec)); } catch { r.saved = false; }
  }
  webSocketClose(ws, code) { try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch { } this.gone(ws); }
  webSocketError(ws) { this.gone(ws); }
  gone(ws) { const seat = ws.deserializeAttachment()?.seat; if (this.r && (seat === 0 || seat === 1) && !this.seats(seat).filter(w => w !== ws).length) this.tell(1 - seat, { ...this.lobby(1 - seat), friend: false }); }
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
    if (old.began && newest <= (old.after || 0)) return 'nothing new';
    const small = this.env.TRAIN_SMALL === '1';            // a miniature run, for testing
    await this.ctx.storage.put('job', { phase: 'study', began: Date.now(), after: old.after || 0, budget: 2500, rounds: small ? 1 : 3, last: small ? 20 : 400, fails: 0, lastResult: old.lastResult || null });
    await this.ctx.storage.setAlarm(Date.now() + 100); return 'started';
  }
  async status() {                                         // public: progress only, no games
    let j = await this.ctx.storage.get('job'); if (!j) { await this.begin(); j = await this.ctx.storage.get('job'); }   // the very first training starts by itself
    const st = await this.ctx.storage.get('stats'), q = j.phase === 'practice' ? await this.ctx.storage.get('search') : null;
    return { phase: j.phase, began: j.began, ended: j.ended || null, studied: st ? st.games : 0, ignored: st ? st.ignored : 0, practice: q ? { played: q.played, of: L.total(q), round: q.round, stage: q.stage } : null, lastResult: j.lastResult, slices: j.slices || 0, fails: j.fails, error: j.error || null };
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
    const old = await this.archive().model() || {}, styles = old.styles?.length ? old.styles : L.STYLES;
    if (st.games) await this.archive().setModel(JSON.stringify({ ...old, version: (old.version || 0) + 1, styles, ...L.tables(st) }));   // habits help at once
    await db.put('search', L.newSearch(styles, j.rounds, j.last)); j.phase = 'practice';
  }
  async practise(j) {
    const db = this.ctx.storage, q = await db.get('search'), old = await this.archive().model() || {}, model = old.place ? { place: old.place, moved: old.moved } : null;
    const ids = this.sql.exec('SELECT id FROM starts').toArray().map(r => r.id);
    for (let used = 0; used < j.budget;) {
      const job = L.nextGame(q, ids.length);
      if (!job) {
        const v = L.verdict(q), styles = old.styles?.length ? old.styles : L.STYLES, st = await db.get('stats');
        if (v.accepted) await this.archive().setModel(JSON.stringify({ ...old, version: (old.version || 0) + 1, styles: [v.style, ...styles.slice(0, 2)] }));
        j.lastResult = { wins: v.wins, games: v.games, accepted: v.accepted, practised: q.played, computerWon: st.cpuWins, ofGames: st.cpu, lostTo: st.lostTo };
        j.phase = 'idle'; j.ended = Date.now(); await db.delete('search'); return;
      }
      const row = job.start >= 0 && ids[job.start] ? this.sql.exec('SELECT start FROM starts WHERE id = ?', ids[job.start]).toArray()[0] : null;
      const b = L.battle(job.me, job.foe, model, row && JSON.parse(row.start), job.seat); L.score(q, job, b.r); used += b.k;
    }
    await db.put('search', q);
  }
}
