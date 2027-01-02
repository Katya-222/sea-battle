/* Screen and turn flow. The screen only ever talks to a "match" object:
     match.view()          what this player may see
     match.send(action)    play an action
     onEvents(events)      called after every change
   LocalMatch plays against the computer in the browser. OnlineMatch plays against a friend through
   the server (src/worker.js), which holds the real game. Where there is no server, only the computer is offered. */
{
  const E = Engine, ME = 0, $ = id => document.getElementById(id), sea = $('sea');
  const TIP = {
    BB: 'Beats every single ship except a submarine.', CR: 'Beats single destroyers and everything below.', DD: 'Beats single frigates and everything below.',
    FR: 'Beats torpedo boats, minesweepers and submarines.', TB: 'Can move two squares. Escorts and launches torpedoes.', MS: 'Clears mines safely and escorts your own.',
    SB: 'Can move two squares. The weakest ship, but it beats a battleship.', F: 'Never moves. Lose both and you lose the game.',
    A: 'Destroys everything in a 5×5 square, including your own pieces. It also goes off if a torpedo or the other bomb hits it.', T: 'Moves only around a torpedo boat, within the 8 squares that surround it. To fire it, a side must touch the boat.', M: 'Moves only around a minesweeper, within the 8 squares that surround it.'
  };
  const TYPES = Object.keys(TIP), cap = s => s[0].toUpperCase() + s.slice(1);
  const say = (t, n) => Lang.to.say(t, n), Name = t => cap(Lang.to.name(t)), about = t => T('{name}: {tip}', { name: Name(t), tip: T(TIP[t]) });
  const icon = t => `<svg viewBox="0 0 48 30" aria-hidden="true"><use href="#${t}"/></svg>`;
  const chip = t => `<span class="chip${E.isShip(t) ? ' t-' + t : ''}">${icon(t)}</span>`;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } } };

  let delivering = false;
  async function deliver() {                                       // finished games wait here until the server has them
    if (delivering || !server) return; delivering = true;
    try {
      for (const g of store.get('sb-unsent') || []) {
        const r = await fetch('api/game', { method: 'POST', headers: { 'content-type': 'application/json' }, body: g });
        if (r.ok ? (await r.json()).saved !== true : r.status !== 400 && r.status !== 413) break;      // not now; try again later
        store.set('sb-unsent', (store.get('sb-unsent') || []).filter(q => q !== g));
      }
    } catch { }
    delivering = false;
  }

  const THINK = 600;                                              // milliseconds
  class LocalMatch {
    constructor(state, level, onEvents, rec, notes) { this.notes = notes || null; this.s = state; this.level = level; this.on = onEvents; this.ai = level === 'hard' ? AI.deep(level, Math.random, model) : AI.create(level, Math.random, model); this.off = false; this.rec = rec || null; E.upgrade(state, this.rec); }
    apply(a) { const ev = E.apply(this.s, a); if (this.rec) { this.rec.acts.push(a); if (this.s.winner !== null) this.keep(); } return ev; }
    keep() {                                                       // send the finished game to the server, once; games given up are not kept
      const r = this.rec; if (!r || !(server || store.get('sb-server')) || r.sent || r.resumed || this.s.winner === null || r.acts.length < 40) return; r.sent = true; r.winner = this.s.winner;
      store.set('sb-unsent', [...(store.get('sb-unsent') || []), JSON.stringify(r)].slice(-5)); deliver();
    }
    view() { return E.shown(this.s, ME); }
    async send(a) {
      const asked = a.k === 'ask', ev = this.apply(a);
      if (asked && ev[0].e !== 'question') await wait(900);       // same pause either way, so timing never hints at a group
      if (this.off) return;
      await this.on(E.viewEvents(ev, ME)); this.run();
    }
    async run() {
      const only = E.onlyAnswer(this.s); if (only) await this.on(E.viewEvents(this.apply(only), ME));   // a friend game continued here with a question open
      while (!this.off && this.s.winner === null && E.actor(this.s) !== ME) {
        const ph = this.s.phase;
        const pause = wait(ph === 'ask' ? 250 : ph === 'answer' ? 900 : 650), v = E.view(this.s, 1);
        const a = this.ai.think ? await this.ai.think(v, THINK * (ph === 'ask' ? .4 : 1)) : this.ai.choose(v); await pause;   // Hard thinks ahead during the pause
        if (this.off) return;
        const ev = this.apply(a);
        await this.on(E.viewEvents(ev, ME));
      }
    }
  }

  class OnlineMatch {                                             // one friend room; stays connected across rematches
    constructor(code, onEvents, key) {
      this.online = true; this.notes = null; this.unsent = {}; this.code = code; this.on = onEvents; this.v = null; this.off = false; this.queue = Promise.resolve(); this.info = { friend: false }; this.up = false; this.tries = 0;
      this.keys = [key, (store.get('sb-keys') || {})[code], store.get('sb-token'), ...Object.values(store.get('sb-keys') || {}).reverse()].filter(Boolean); this.again = false; this.ticked = Date.now(); this.connect();
      this.beat = setInterval(() => this.tick(), 1000);
    }
    /* Everything sent here gets an answer. A phone that loses its signal is often not told, so silence counts as a lost connection. */
    tick() {
      const now = Date.now(), slept = now - this.ticked > 5000; this.ticked = now;
      if (slept && this.due) this.due = now + 4000;                // the page was asleep: give the answer a moment to arrive
      if (this.due && now > this.due) this.lost(); else if (this.up && !this.due && now - this.heard > 20000) this.push({ t: 'ping' });
    }
    hide() { if (this.up && !this.off) { this.push({ t: 'away', on: true }); this.due = 0; } }   // in the background: notifications may come now
    wake() { if (this.off) return; if (!this.up) { this.tries = 0; this.connect(); } else { this.push({ t: 'away', on: false }); this.due = Date.now() + 4000; } }   // back on the page, or back online
    connect() {
      clearTimeout(this.retry); this.drop();
      const ws = this.ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/api/room/' + this.code); this.due = Date.now() + 10000;
      ws.onopen = () => { this.up = true; this.heard = Date.now(); this.push({ t: 'hello', keys: this.keys, name: store.get('sb-name') || '', away: document.hidden }); };
      ws.onmessage = e => { this.heard = Date.now(); this.due = 0; this.tries = 0; const m = JSON.parse(e.data); if (m.t !== 'pong') this.queue = this.queue.then(() => this.off ? 0 : online(this, m)).catch(e => console.error(e)); };
      ws.onclose = e => {
        if (e.code === 4001 || e.code === 4004) { this.up = false; return roomGone(e.code === 4001 ? 'That room already has two players.' : 'That room doesn’t exist any more.'); }
        this.lost();
      };
    }
    drop() { const ws = this.ws; if (ws) { ws.onopen = ws.onmessage = ws.onclose = null; try { ws.close(1000); } catch { } } }
    lost() {
      if (this.off) return; this.drop(); this.up = false; this.due = 0; ++this.tries;
      this.queue = this.queue.then(() => { if (this.off || this.up) return; busy = false; refresh(); }).catch(e => console.error(e));   // a move without an answer: the server knows whether it counted
      clearTimeout(this.retry); this.retry = setTimeout(() => { if (!this.off) this.connect(); }, Math.min(8000, 500 * 2 ** this.tries));
    }
    push(m) { if (this.ws.readyState !== 1) return false; this.ws.send(JSON.stringify(m)); this.due ||= Date.now() + 8000; return true; }
    view() { return this.v; }
    send(a) { if (!this.push({ t: 'act', a })) this.lost(); }
    close() { sendNotes(); this.off = true; clearInterval(this.beat); clearTimeout(this.retry); this.drop(); }
  }

  let server = false, model = null, room = null;                  // room: the OnlineMatch, also while setting up
  let mode = 'setup', setup = [], match = null, log = [], sel = null, busy = false, cur = null, els = new Map(), last = null;
  let level = store.get('sb-level') || 'mid', sure = 0, pend = null, touch = false;
  let naming = null, news = null;                                // ships being chosen for an answer; what the friend did while this player was away

  /* ---------- drawing ---------- */
  const at = (el, x, y) => { el.style.setProperty('--x', x); el.style.setProperty('--y', y); };
  function draw(pieces, opt = {}) {
    const alive = new Set();
    for (const p of pieces) {
      let el = els.get(p.id);
      if (p.alive === false) { if (noting === p.id) $('memo').close(); if (el && !el.dying) { face(el, p); el.dying = true; el.classList.add('sunk'); if (opt.many) el.classList.add('many'); setTimeout(() => { el.remove(); els.delete(p.id); }, p.o === ME ? 1450 : 2650); } continue; }   // an enemy card turns over and stays a moment
      alive.add(p.id);
      if (!el) { el = document.createElement('div'); sea.append(el); els.set(p.id, el); }
      face(el, p); at(el, p.x, p.y);
      el.classList.toggle('sel', sel === p.id); el.classList.toggle('noted', p.o !== ME && !!notes()?.[p.id]);
      el.classList.toggle('tgt', !!opt.targets && opt.targets.has(p.id));
      if (opt.named || !$('pop')) el.classList.toggle('grp', !!opt.named && opt.named.includes(p.id));
    }
    for (const [id, el] of els) if (!alive.has(id) && !el.dying) { el.remove(); els.delete(id); }
  }
  function face(el, p) {
    const seen = p.o === ME && p.known && !p.fly, k = p.o + (p.t || '?') + (p.moved ? 'm' : '') + (p.fly || '') + (seen ? 'k' : '');
    if (el.k === k) return; el.k = k;
    el.className = 'pc' + (p.o !== ME ? ' foe' : '') + (p.t ? E.isShip(p.t) ? ' ship t-' + p.t : '' : ' hid') + (p.moved ? ' mv' : '') + (p.t === 'F' ? ' fort' : '') + (p.fly ? ' torp' : '');
    el.innerHTML = `<i>${p.t ? icon(p.t) : ''}${E.isShip(p.t) ? `<b>${E.RANK[p.t] + 1}</b>` : ''}${seen ? `<em title="${T('The enemy knows this piece')}"></em>` : ''}</i>`;
  }
  function marks(cells) {
    sea.querySelectorAll('.mk').forEach(m => m.remove());
    const add = (c, cls) => { const m = document.createElement('div'); m.className = 'mk ' + cls; at(m, c.x, c.y); sea.append(m); };
    if (last) add(last, 'was');
    if (news && mode === 'play') {
      const ps = match.view().pieces; news.from.forEach(c => add(c, 'was')); news.lost.forEach(c => add(c, 'lost'));
      news.ids.forEach(i => ps[i].alive && add(ps[i], 'new'));
    }
    (cells || []).forEach(c => add(c, 'to')); if (cur) add(cur, 'cur');
  }
  /* Where the fire arrows of torpedo s go: beside it or, if it could also move there, one square further out. A direction
     where neither is free (the edge, one of your own pieces) has only its button. */
  function shots(v, s) {
    if (!s || s.t !== 'T' || v.phase !== 'move') return [];
    const moves = E.movesFor(v, s), D = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    return E.fireDirs(v, s).flatMap(dir => {
      const c = k => ({ x: s.x + D[dir][0] * k, y: s.y + D[dir][1] * k, dir, far: k > 1 }), a = c(1), b = c(2);
      if (!moves.some(m => m.x === a.x && m.y === a.y)) return [a];
      return E.inside(b.x, b.y) && !v.pieces.some(q => q.alive && q.o === ME && q.x === b.x && q.y === b.y) ? [b] : [];
    });
  }
  function arrows(list) {
    for (const c of list) {
      const m = document.createElement('div'); m.className = 'mk shot' + (c.far ? ' far' : ''); m.style.setProperty('--r', c.dir * 90 + 'deg'); at(m, c.x, c.y);
      m.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 9h-5v9H9v-9H4z"/></svg>'; sea.append(m);
    }
  }
  function place(el, x, y) {                                       // keep pop-ups inside the board
    sea.append(el);
    const c = sea.clientWidth / 15, r = sea.clientHeight / 12, w = el.offsetWidth, h = el.offsetHeight;
    el.style.left = Math.max(0, Math.min(sea.clientWidth - w, (x + .5) * c - w / 2)) + 'px';
    el.style.top = (y >= 6 ? y * r - h - 8 : (y + 1) * r + 8) + 'px';
  }
  function bubble(text, x, y, ms) { const b = document.createElement('div'); b.className = 'say'; b.textContent = T(text); place(b, x, y); setTimeout(() => b.remove(), ms); }
  function boom(x, y, r) { const b = document.createElement('div'); b.className = 'boom'; const c = 100 / 15, d = 100 / 12; b.style.cssText = `left:${(x - r) * c}%;top:${(y - r) * d}%;width:${(2 * r + 1) * c}%;height:${(2 * r + 1) * d}%`; sea.append(b); setTimeout(() => b.remove(), 1000); }
  const closePop = () => { const p = $('pop'); if (p) p.remove(); };
  function pop(x, y, text, opts, cancel) {
    closePop();
    const d = document.createElement('div'); d.id = 'pop'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', T(text));
    const p = document.createElement('p'); p.textContent = T(text); d.append(p);
    const ring = (ids, on) => ids.forEach(i => els.get(i)?.classList.toggle('grp', on));
    for (const o of opts) {
      const b = document.createElement('button'); b.textContent = T(o.label); if (o.t) b.insertAdjacentHTML('afterbegin', chip(o.t));
      b.onmouseenter = b.onfocus = () => ring(o.ids, true); b.onmouseleave = b.onblur = () => ring(o.ids, false);
      b.onclick = () => { ring(o.ids, false); closePop(); o.go(); sea.focus({ preventScroll: true }); }; d.append(b);
    }
    if (cancel) { const b = document.createElement('button'); b.textContent = T('Cancel'); b.onclick = () => { closePop(); sea.focus({ preventScroll: true }); }; d.append(b); }
    place(d, x, y); d.classList.toggle('left', x >= 8);             // sideways phones: on the far side from the piece
    const c = sea.clientWidth / 15;                                // on a wide board sit beside the piece, so its neighbours stay visible
    if (c > 38) { d.style.left = (x < 8 ? (x + 2.15) * c : (x - 1.15) * c - d.offsetWidth) + 'px'; d.style.top = Math.max(0, Math.min(sea.clientHeight - d.offsetHeight, (y + .5) * c - d.offsetHeight / 2)) + 'px'; }
    d.querySelector('button').focus({ preventScroll: true });
  }
  const root = document.documentElement, sideways = { get matches() { return root.classList.contains('wide'); } };
  /* When the page is drawn turned (html.rot), screen positions have to be turned back. */
  const rot = () => root.classList.contains('rot');
  const pt = e => rot() ? { x: e.clientY, y: innerWidth - e.clientX } : { x: e.clientX, y: e.clientY };
  const rect = el => { const r = el.getBoundingClientRect(); return rot() ? { left: r.top, top: innerWidth - r.right, width: r.height, height: r.width } : r; };
  const more = b => { b.more = true; return b; };                  // on a sideways phone this one goes in the drawer
  const drawer = on => { document.querySelector('aside').classList.toggle('open', on); $('bMore').setAttribute('aria-expanded', on); };
  const dot = () => $('bMore').classList.toggle('dot', $('bFriends').classList.contains('go') || !!(room && (room.info.copyAsk || (mode === 'setup' && !room.info.joined))));
  const called = t => { const n = room?.info.name; return n ? Lang.to.called(t, n) : t; };   // the friend's name, once they have given one
  function status(h, t, acts = []) {                               // h: always the English text
    document.title = (mode === 'play' && /^(Your turn|“Who|Which)/.test(h) ? '● ' : '') + T('Sea Battle');
    h = called(T(h)); t = called(T(t));
    $('bNew').textContent = T(room ? 'Close' : Date.now() - sure < 4000 ? 'Abandon game?' : 'New game'); roomInfo();
    $('stat').classList.toggle('setup', mode === 'setup');
    $('sHead').textContent = h; $('sText').textContent = matchMedia('(pointer:coarse)').matches ? t.replace(/\bClick\b/g, 'Tap').replace(/\bclick\b/g, 'tap') : t; $('dText').textContent = $('sText').textContent; const extra = b => sideways.matches && b.more; $('acts').replaceChildren(...acts.filter(b => !extra(b))); $('extra').replaceChildren(...acts.filter(extra)); dot(); steady();
  }
  const btn = (label, go, cls = '') => { const b = document.createElement('button'); b.textContent = T(label); b.className = cls; b.onclick = go; return b; };
  function fleet(v) {
    const left = (o, t) => mode === 'setup' ? setup.filter(p => p.t === t && placed(p) === (o === 1)).length : E.COUNTS[t] - v.pieces.filter(p => p.o === o && !p.alive && p.t === t).length;
    const setupNow = mode === 'setup', shown = !$('log').hidden; $('log').hidden = setupNow; if (!setupNow && !shown) $('log').scrollTop = 1e6;
    const heads = $('fleet').tHead.rows[0].cells;
    [heads[0].textContent, heads[1].textContent, heads[2].textContent] = (setupNow ? ['Your fleet', 'In tray', 'Placed'] : ['Pieces left', 'You', 'Enemy']).map(t => T(t));
    const list = setupNow ? setup : v.pieces, pick = !setupNow && v.phase === 'answer' && v.actor === ME ? v.q.target : sel;
    const on = pick !== null ? list.find(p => p.id === pick)?.t : null;       // type of the selected piece
    $('pick').innerHTML = on ? chip(on) + Name(on) : '';
    $('fleet').tBodies[0].innerHTML = TYPES.map(t => { const a = left(0, t), b = left(1, t); return `<tr${t === on ? ' class="on" aria-current="true"' : ''}><td>${chip(t)}<span>${Name(t)}</span></td><td class="${a ? '' : 'no'}">${a}</td><td class="${b ? '' : 'no'}">${b}</td></tr>`; }).join('');
  }
  /* The log keeps what happened, not the words, so it can be shown in either language: [text or event, colour, values]. */
  function note(what, who, v) { log.push(v ? [what, who, v] : [what, who]); if (log.length > 300) log.shift(); showLog(); }
  const words = ([t, , v]) => called(typeof t === 'string' ? T(t, v) : narrate(t));
  function showLog() { $('log').replaceChildren(...log.map(l => { const li = document.createElement('li'); li.className = l[1]; li.textContent = words(l); return li; })); $('log').scrollTop = 1e6; }
  /* Fleets being placed in friend rooms, so a reload or a lost connection doesn't clear them. `again`: placed after "Play again". */
  const drafts = { get: code => (store.get('sb-drafts') || {})[code], set(code, d) { const all = store.get('sb-drafts') || {}; delete all[code]; if (d) all[code] = d; store.set('sb-drafts', Object.fromEntries(Object.entries(all).slice(-10))); } };
  const fleetList = () => setup.map(({ t, x, y }) => ({ t, x, y }));
  const save = () => { if (room) { if (mode === 'setup') drafts.set(room.code, setup.some(placed) ? { list: fleetList(), again: room.again } : null); return; } const g = snapshot(); store.set('sb-game', g); };
  const snapshot = () => mode === 'setup' ? { mode, v: 2, setup, level } : { mode, state: match.s, level: match.level, rec: match.rec, log, last, notes: match.notes };

  /* ---------- the current situation ---------- */
  const chosen = (t, on) => `${about(t)} ${T('Click a square in your four rows to put it there.')}${on ? ' ' + T('Click the tray to take it back.') : ''}`;
  /* While the fleet is set up on a PC, the text keeps room for its longest version, so nothing below it jumps about. */
  let roomFor = '';
  function steady() {
    const p = $('sText'), w = mode === 'setup' && innerWidth > 860 && !sideways.matches ? [Lang.now, p.clientWidth, document.fonts.status, !!room].join() : '';
    if (w === roomFor) return; roomFor = w; p.style.minHeight = ''; if (!w) return;
    const was = p.textContent; let h = 0; for (const t of TYPES) { p.textContent = room ? about(t) : chosen(t, true); h = Math.max(h, p.offsetHeight); }
    p.textContent = was; p.style.minHeight = h + 'px';
  }
  document.fonts.ready.then(steady); document.fonts.addEventListener('loadingdone', steady); addEventListener('resize', steady);
  function refresh() {
    if (mode === 'setup') {
      const s = sel !== null && setup.find(p => p.id === sel), old = store.get('sb-setup'), left = setup.filter(p => !placed(p)).length;
      const open = []; if (s) for (let y = 8; y < 12; y++) for (let x = 0; x < 15; x++) if (!setup.some(p => p.x === x && p.y === y)) open.push({ x, y });
      draw(setup); marks(open); fleet(); hints(left);
      const lv = document.createElement('select'); lv.id = 'level'; lv.setAttribute('aria-label', T('Computer level'));
      lv.innerHTML = [['easy', 'Easy computer'], ['mid', 'Medium computer'], ['hard', 'Hard computer']].map(([k, n]) => `<option value="${k}"${k === level ? ' selected' : ''}>${T(n)}</option>`).join('');
      lv.onchange = () => { level = lv.value; store.set('sb-level', level); };
      const mem = [memoryBox(), notesBox()]; if (room) return roomSetup(left, s, old, mem);
      const fill = btn(left < 51 ? 'Place the rest for me' : 'Place all for me', autoFill); fill.disabled = !left;
      const clear = more(btn('Clear', newSetup)); clear.disabled = left === 51;
      const go = btn('Start game', start, 'go'); go.disabled = left > 0;
      status(left ? Lang.to.toPlace(left) : 'Fleet ready', s ? chosen(s.t, placed(s)) : left ? 'Drag pieces from the tray to your four rows, or click a piece and then a square.' : 'You can still move or swap pieces. Start the game when you’re happy.',
        [more(lv), ...mem, fill, ...(left < 51 || !old ? [clear] : []), ...(old && left === 51 ? [more(btn('Use last fleet', () => { useSetup(old); }))] : []), go, ...(server ? [more(btn('Play a friend', openFriends)), more(btn('Open saved game', () => $('file').click()))] : [])]);
      return;
    }
    const v = match.view(), my = v.actor === ME && !busy && v.winner === null;
    const tg = my && v.phase !== 'answer' ? E.targets(v, ME) : [], s = sel !== null && v.pieces[sel].alive ? v.pieces[sel] : null;
    if (!s) sel = null;
    draw(v.pieces, { targets: new Set(tg.map(p => p.id)) }); fleet(v);
    marks(my && s && v.phase === 'move' ? E.movesFor(v, s) : []);
    if (v.winner !== null) {
      const t = { forts: v.winner === 'draw' ? 'All four forts are gone.' : v.winner === ME ? 'Both enemy forts are destroyed.' : 'Both of your forts are destroyed.' }.forts;
      return status(v.winner === 'draw' ? 'It’s a draw' : v.winner === ME ? 'You win!' : match.online ? 'Your friend wins' : 'The computer wins', T(t) + ' ' + T('All pieces are now face up.') + friendNote(), again());
    }
    if (match.online && !match.up) return status('Reconnecting…', 'The connection dropped. Your game is safe on the server.');
    if (match.online && !match.info.joined && !my) return status('Friend’s turn', 'Send your friend the invite link. They’ll take over the other side.', [copier('Copy invite link', inviteLink()), ...bell()]);
    if (match.online && !match.info.friend && !my) return status('Friend’s turn', 'Your friend isn’t here right now. You can close this page: the game is saved, and you’ll find it under Friends.', bell());
    const fleetLeft = o => E.TYPES.filter(t => E.isShip(t) || t === 'A').some(t => v.pieces.filter(p => p.o === o && !p.alive && p.t === t).length < E.COUNTS[t]) || v.pieces.some(p => p.o === o && p.alive && p.fly);
    if (!fleetLeft(ME) && !fleetLeft(1) && !busy) return status('Stalemate', T('Neither side has a ship or bomb left, so no more forts can be taken. Nobody wins this one.') + friendNote(), again());
    if (my && v.phase !== 'answer' && !fleetLeft(ME)) {       // a question about a fort or mine still has to be answered
      const m = match; setTimeout(() => m === match && !busy && match.view().phase !== 'answer' && act({ k: 'end' }), 500);   // nothing can move, so pass for the player
      return status('Your turn', 'You have no ships left, so your turns are skipped.');
    }
    if (!my) return status(v.actor === ME ? 'Your turn' : match.online ? 'Friend’s turn' : 'Computer’s turn', '…', match.online && !busy ? bell() : []);
    if (v.phase === 'answer') {
      const d = v.pieces[v.q.target], g = E.defGroup(v, d).slice(0, v.q.max);
      status('“Who are you?”', g.length > 1 ? (match.online ? 'Your friend' : 'The computer') + ' is asking one of your grouped ships. Choose how many ships to name. Only those are at stake.' : (match.online ? 'Your friend' : 'The computer') + ' is asking one of your pieces.');
      const ways = E.isShip(d.t) ? E.namings(v, d).map(l => l.map(p => p.id)) : [[d.id]], of = n => ways.filter(l => l.length === n);
      if (naming && naming.target !== d.id) naming = null;
      if (naming) {                                                // more than one way to name two or three: choose on the board
        const can = new Set(choices().flat().filter(i => !naming.ids.includes(i)));
        draw(v.pieces, { targets: can, named: naming.ids });
        return status(naming.ids.length < 2 ? 'Which second ship?' : 'Which third ship?', Lang.to.answering(d.t, naming.n), [btn('Back', () => { naming = null; refresh(); })]);
      }
      if (!$('pop')) pop(d.x, d.y, 'Answer as:', g.map((_, i) => {
        const l = of(i + 1); return { t: d.t, label: cap(say(d.t, i + 1)) + (l.length > 1 ? '…' : ''), ids: l[0].filter(id => l.every(w => w.includes(id))), go: () => { if (l.length < 2) return act({ k: 'answer', n: i + 1, ...(i ? { with: l[0] } : {}) }); naming = { target: d.id, n: i + 1, ids: [d.id] }; refresh(); } };
      }));
      return;
    }
    if (v.phase === 'ask') return status('Ask or end turn', 'Click a flashing enemy piece to ask it, or end your turn.', [btn('End turn', () => act({ k: 'end' }), 'go')]);
    const skip = () => act({ k: 'end' }), acts = [btn('Skip turn', () => store.get('sb-confirm') ? status('Skip your turn?', 'Your opponent plays next.', [btn('Skip turn', skip, 'go'), btn('Cancel', refresh)]) : skip())];
    if (s && s.t === 'T') E.fireDirs(v, s).forEach(d => acts.unshift(btn('Fire ' + ['up', 'right', 'down', 'left'][d], () => { const go = () => act({ k: 'fire', id: s.id, dir: d }); store.get('sb-confirm') ? pop(s.x, s.y, `Fire the torpedo ${['up', 'right', 'down', 'left'][d]}?`, [{ t: 'T', label: 'Fire', ids: [s.id], go }], true) : go(); }, 'fire')));
    if (s && s.t === 'A') acts.unshift(btn('Detonate', () => pop(s.x, s.y, 'Detonate the bomb? Every outlined piece will be destroyed.', [{ t: 'A', label: 'Detonate', ids: v.pieces.filter(p => p.alive && Math.abs(p.x - s.x) < 3 && Math.abs(p.y - s.y) < 3).map(p => p.id), go: () => act({ k: 'bomb', id: s.id }) }], true), 'fire'));
    let text = tg.length ? 'Move a piece, or click a flashing enemy piece to ask it.' : 'Click one of your pieces, then a marked square.';
    if (s && pend) return marks([pend]), sea.lastChild.classList.add('hov'), status('Move here?', Name(s.t) + '. ' + T('Check the marked square.'), [btn('Move', () => act({ k: 'move', id: s.id, ...pend }), 'go'), btn('Cancel', () => { pend = null; refresh(); })]);
    if (s) { text = `${about(s.t)}`; if (s.fly) text = 'This torpedo is running. It moves by itself.'; else if (s.t !== 'F' && !E.movesFor(v, s).length) text += ' ' + T(s.t === 'T' || s.t === 'M' ? `It can’t move now. ${s.t === 'T' ? 'A torpedo boat' : 'A minesweeper'} has to be on one of the 8 squares around it, with room to move.` : 'It can’t move from here now.'); }
    const fire = shots(v, s); arrows(fire); if (fire.length) text = 'Torpedo: click a red arrow to fire it that way, or a marked square to move it.';
    status('Your turn', text, acts);
  }

  /* Tick boxes for the next game: the player's own choice against the computer; in a friend room the one who made it chooses for both. */
  function tickBox(what, name, text) {
    const l = document.createElement('label'), c = document.createElement('input'), t = document.createElement('span'), i = room?.info; l.className = 'opt tick'; c.type = 'checkbox'; c.id = what;
    c.checked = room ? !!i[what] : !!store.get('sb-' + what); c.disabled = !!room && (!room.up || !i.host || i.ready);
    c.onchange = () => { store.set('sb-' + what, c.checked); if (room) room.push({ t: what, on: c.checked }); };
    t.innerHTML = '<strong></strong><small></small>'; t.firstChild.textContent = T(name);
    t.lastChild.textContent = T(text) + (room && !i.host ? ' ' + called(T('Your friend chooses this.')) : '');
    l.append(c, t); return more(l);
  }
  const memoryBox = () => tickBox('memory', 'Play from memory', 'No reminders, like on a real board: answers aren’t shown again, and nothing marks what has moved or been seen.');
  const notesBox = () => tickBox('notes', 'Notes', 'Long-press or right-click an enemy piece to write on it. Only you see your notes.');

  /* ---------- notes about enemy pieces ---------- */
  /* Kept with the game: here against the computer, on the server in a friend room (each player's own). { piece: { t: text, n: turn } } */
  const notes = () => mode === 'play' && match ? match.notes : null;
  const withNotes = () => { if (notes()) note('Notes are on. Long-press or right-click an enemy piece to write on it.', 'sys'); };
  const putNote = (all, id, text) => { if (text.trim()) all[id] = { t: text, n: match?.view()?.n ?? 0 }; else delete all[id]; };
  let noting = null, noteTimer;
  function sendNotes() { clearTimeout(noteTimer); noteTimer = 0; if (room) for (const id in room.unsent) room.push({ t: 'note', id: +id, text: room.unsent[id] }); }
  function writeNote(id, text) {
    const all = notes(); if (!all) return;
    putNote(all, id, text); els.get(id)?.classList.toggle('noted', !!all[id]); $('memoDrop').disabled = !text;
    if (!room) return save();
    room.unsent[id] = all[id] ? text : ''; clearTimeout(noteTimer); noteTimer = setTimeout(sendNotes, 900);
  }
  function noteAt(p, exact) {                                      // the enemy piece meant here, in a game with notes
    if (!notes()) return null; const c = cellAt(p), foes = match.view().pieces.filter(q => q.o !== ME && q.alive), q = c && foes.find(q => q.x === c.x && q.y === c.y);
    return q || (touch && !exact && c && !match.view().pieces.some(q => q.alive && q.x === c.x && q.y === c.y) ? closest(p, foes, .8) : null);
  }
  function tip(q) {                                                // reading a note by pointing at it
    const old = $('tip'), n = q && notes()?.[q.id]; if (!n || $('pop')) return old?.remove(); if (old?.textContent === n.t && old.q === q.id) return; old?.remove();
    const d = document.createElement('div'); d.id = 'tip'; d.className = 'say'; d.textContent = n.t; d.q = q.id; place(d, q.x, q.y);
  }
  function openNote(id) {
    const p = match.view().pieces[id], m = $('memo'), t = $('memoText'), n = notes()[id]; if (!p?.alive) return;
    if (down?.live) return; closePop(); tip(null); noting = id; els.get(id)?.classList.add('grp'); navigator.vibrate?.(12);
    $('memoOn').innerHTML = p.t ? chip(p.t) + Name(p.t) : T('Hidden piece'); t.value = n ? n.t : ''; $('memoDrop').disabled = !n;
    t.oninput = () => writeNote(id, t.value); $('memoDrop').onclick = () => { t.value = ''; writeNote(id, ''); m.close(); };
    $('memoKinds').replaceChildren(...TYPES.map(k => { const b = document.createElement('button'); b.type = 'button'; b.innerHTML = chip(k); b.title = Name(k); b.setAttribute('aria-label', Name(k)); b.onclick = () => { t.value = (t.value + (t.value && !/\s$/.test(t.value) ? ' ' : '') + Name(k)).slice(0, t.maxLength); writeNote(id, t.value); }; return b; }));
    m.onclose = () => { els.get(id)?.classList.remove('grp'); noting = null; sendNotes(); sea.focus({ preventScroll: true }); };
    m.held = false; m.style.cssText = ''; m.showModal(); if (!touch) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
    if (innerWidth > 860 && !sideways.matches) {                   // on a PC beside the piece, so the board stays visible
      const r = els.get(id).getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight, x = r.right + 12 + w < innerWidth ? r.right + 12 : r.left - 12 - w;
      m.style.cssText = `margin:0;left:${Math.max(8, x)}px;top:${Math.max(8, Math.min(innerHeight - h - 8, r.top - 20))}px`;
    }
  }
  const fromMemory = () => { if (match.view().memory) { note('You are playing from memory. Remember the answers: they aren’t shown again.', 'sys'); bubble('Play from memory', 7, 5, 2600); } };
  const choices = () => { const v = match.view(); return E.namings(v, v.pieces[naming.target]).map(l => l.map(p => p.id)).filter(l => l.length === naming.n && naming.ids.every(i => l.includes(i))); };   // answers that still fit
  function nameShip(id) {
    const fit = choices().filter(l => l.includes(id)); if (!fit.length || naming.ids.includes(id)) return;
    naming.ids.push(id); if (fit.length === 1 || naming.ids.length === naming.n) return act({ k: 'answer', n: naming.n, with: fit[0] });
    refresh();
  }

  /* ---------- telling the story ---------- */
  function narrate(e) {                                            // one event in words; nothing for plain moves
    const lost = o => { const c = {}; e.dead.forEach(p => { if (p.o === o) c[p.t] = (c[p.t] || 0) + 1; }); return Object.entries(c); };
    return Lang.to.tell(e, e.o === ME, foe(), lost);
  }
  const tell = e => narrate(e) && note(e, e.e === 'over' ? 'sys' : e.o === ME ? '' : 'foe');
  async function onEvents(evs) {
    const m = match; if (!m) return; busy = true; naming = news = null; closePop();
    for (const e of evs) {
      if ('x' in e && (e.o !== ME || e.e !== 'move')) look(e.x, e.y);
      if (e.e === 'question') { if (e.o !== ME) { bubble('Who are you?', e.x, e.y, 700); await wait(700); } tell(e); continue; }
      if (e.e === 'ask') {
        if (e.o !== ME && e.n === 1 && !match.online) { bubble('Who are you?', e.x, e.y, 700); await wait(750); }
        bubble(cap(say(e.t, e.n)) + (e.t === 'A' || e.t === 'M' || e.t === 'T' ? '!' : ''), e.x, e.y, e.o === ME && e.dead ? 3300 : 1300); await wait(1000);
      }
      if (m !== match) return;
      if (e.e === 'move' || e.e === 'torprun') last = e.from;
      tell(e); 
      const v = match.view(); draw(v.pieces, { many: e.e === 'boom' });
      marks();
      if (e.e === 'torphit' && e.dead[0].o !== ME) bubble(Name(e.dead[0].t), e.dead[0].x, e.dead[0].y, 2500);
      if (e.e === 'boom') { boom(e.x, e.y, 2); await wait(1200); } else if (e.dead) { e.dead.forEach(d => boom(d.x, d.y, 0)); await wait(e.dead.some(d => d.o !== ME) ? 1200 : 700); } else if (/torp|fire/.test(e.e)) await wait(600);
    }
    if (m !== match) return;
    busy = false; save();
    const v = match.view();
    if (v.winner === null && v.actor === ME && v.phase === 'ask' && !E.targets(v, ME).length) return setTimeout(() => m === match && !busy && act({ k: 'end' }), 200);
    refresh();
  }
  function act(a) {
    if (busy || match.view().actor !== ME || (match.online && !match.up)) return;
    sel = null; pend = null; naming = news = null; closePop(); if (match.view().memory && a.k !== 'answer') { log = []; showLog(); }   // from memory: old messages go
    if (a.k === 'ask') { const d = match.view().pieces[a.target]; bubble('Who are you?', d.x, d.y, 850); }
    busy = true; marks(); $('acts').replaceChildren(); return match.send(a);
  }

  /* ---------- input ---------- */
  /* Setup: rows 0-3 are the tray, rows 8-11 are the player's own. On touchscreens the tray sits one row lower:
     Android opens its own menu when a swipe starts at the top edge, and a page can't prevent that. */
  const TRAY = matchMedia('(pointer:coarse)').matches ? 1 : 0;
  const placed = p => p.y >= 8, HOME = ['BB,BB,CR,CR,CR,CR,CR,CR,,DD,DD,DD,DD,DD,DD', 'FR,FR,FR,FR,FR,FR,,TB,TB,TB,TB,TB,TB', 'MS,MS,MS,MS,MS,MS,,SB,SB,SB,SB,SB,SB', 'F,F,,A,T,T,T,T,,M,M,M,M,M,M'].flatMap((r, y) => r.split(',').map((t, x) => ({ t, x, y: y + TRAY }))).filter(c => c.t);
  const at2 = (x, y) => setup.find(p => p.x === x && p.y === y);
  const toTray = p => Object.assign(p, (({ x, y }) => ({ x, y }))(HOME.find(c => c.t === p.t && !at2(c.x, c.y))));
  function hints(left) {
    if ($('h1')) { $('h1').hidden = !left; return; }
    [['h1', 4 + TRAY, 'Tray: your pieces'], ['h2', 7, 'Place your fleet below']].forEach(([id, y, t]) => { const d = document.createElement('div'); d.id = id; d.className = 'hint'; d.textContent = T(t); d.style.top = (y + .28) * 100 / 12 + '%'; sea.append(d); });
    $('h1').hidden = !left;
  }
  function drop(s, x, y, dragged) {                                // put piece s on a square
    const p = at2(x, y); if (p === s) return;
    if (y < 8) { if (placed(s)) toTray(s); sel = null; }
    else {
      const from = { x: s.x, y: s.y }, was = placed(s);
      s.x = x; s.y = y;
      if (p) { if (was) Object.assign(p, from); else { p.y = -1; toTray(p); } }
      const next = !was && !dragged && setup.find(q => q.t === s.t && !placed(q));
      sel = next ? next.id : null;                                 // keep clicking to place more of the same type
    }
    save(); refresh();
  }
  function setupClick(x, y, before) {                              // `before` is what was selected before this click
    const p = at2(x, y), s = setup.find(q => q.id === before);
    if (p === s && p) sel = null;
    else if (p && s && placed(p) && placed(s)) return drop(s, x, y);
    else if (p) sel = p.id;
    else if (s) return drop(s, x, y);
    refresh();
  }
  const autoFill = () => useSetup(AI.arrange(ME, Math.random, setup.filter(placed)));
  function press(x, y, drag) {
    if (mode === 'setup') {
      return setupClick(x, y, sel);
    }
    if (busy) return;
    const v = match.view(); if (naming && v.phase === 'answer' && v.actor === ME) { const q = v.pieces.find(p => p.alive && p.x === x && p.y === y); return q && nameShip(q.id); }
    if (v.actor !== ME || v.winner !== null || v.phase === 'answer') return;
    closePop();
    const p = v.pieces.find(p => p.alive && p.x === x && p.y === y), s = sel !== null ? v.pieces[sel] : null;
    const shot = shots(v, s).find(c => c.x === x && c.y === y);
    if (shot && !drag) {
      const go = () => act({ k: 'fire', id: s.id, dir: shot.dir });
      return store.get('sb-confirm') ? pop(x, y, 'Fire the torpedo this way?', [{ t: 'T', label: 'Fire', ids: [s.id], go }], true) : go();
    }
    if (p && p.o !== ME) {
      const opts = E.askOptions(v, p); if (!opts.length) return;
      const go = id => act({ k: 'ask', id, target: p.id });
      if (opts.length === 1 && !store.get('sb-confirm')) return go(opts[0].id);                // only one ship can ask, so just ask
      return pop(x, y, Lang.to.whichAsks(p.t), opts.map(o => {
        const q = v.pieces[o.id], side = q.y < p.y ? 0 : q.y > p.y ? 1 : q.x < p.x ? 2 : 3;
        return { t: o.t, label: Lang.to.asker(o.t, side, o.n), ids: E.defGroup(v, q).map(g => g.id), go: () => go(o.id) };
      }), true);
    }
    if (v.phase !== 'move') return;
    if (s && !p && E.movesFor(v, s).some(c => c.x === x && c.y === y)) {
      if (store.get('sb-confirm') && !(pend && pend.x === x && pend.y === y)) { pend = { x, y }; return refresh(); }
      return act({ k: 'move', id: s.id, x, y });
    }
    pend = null; sel = p && (p.id !== sel || drag) ? p.id : null;
    refresh();
  }
  /* Pointer input, the same for mouse and touch. A tap acts when the finger lifts, and snaps to the nearest thing that
     makes sense. Dragging a piece moves it (lifted above the finger); dragging water pans a zoomed board; two fingers zoom. */
  const view = $('view'), fingers = new Map(); let down = null, pinch = null, zoom = 1;
  const spot = e => { const r = rect(sea), p = pt(e); return { fx: (p.x - r.left) / r.width * 15, fy: (p.y - r.top) / r.height * 12 }; };
  const cellAt = p => { const x = Math.floor(p.fx), y = Math.floor(p.fy); return E.inside(x, y) ? { x, y } : null; };
  const closest = (p, list, max) => { let best = null, d = max; const k = Math.sqrt(sea.clientWidth / 15 / (sea.clientHeight / 12)); for (const c of list) { const q = Math.hypot((c.x + .5 - p.fx) * k, (c.y + .5 - p.fy) / k); if (q < d) { d = q; best = c; } } return best; };
  const myTurn = () => { if (busy || mode !== 'play') return null; const v = match.view(); return v.actor === ME && v.winner === null && v.phase !== 'answer' ? v : null; };
  function goals(v) { const s = sel !== null ? v.pieces[sel] : null; return s && v.phase === 'move' ? E.movesFor(v, s) : []; }
  function snap(p) {                                               // which square did this tap mean?
    const c = cellAt(p); if (!c || !touch) return c;
    if (mode === 'setup') return at2(c.x, c.y) || sel !== null ? c : closest(p, setup, .95) || c;
    if (naming && !busy && mode === 'play') { const v = match.view(), can = choices().flat(); return closest(p, v.pieces.filter(q => can.includes(q.id) && !naming.ids.includes(q.id)), 1.15) || c; }
    const v = myTurn(); if (!v) return c;
    const g = goals(v), t = E.targets(v, ME), f = shots(v, sel !== null ? v.pieces[sel] : null), hit = q => q.x === c.x && q.y === c.y;
    if (g.some(hit) || f.some(hit) || t.some(hit) || v.pieces.some(q => q.alive && q.o === ME && hit(q))) return c;
    if (f.length) { const q = closest(p, [...g, ...f], .7); if (q) return q; }
    return closest(p, g, 1.15) || closest(p, t, .8) || closest(p, v.phase === 'move' ? E.side(v, ME) : [], .95) || c;
  }
  function setZoom(z, cx = view.clientWidth / 2, cy = view.clientHeight / 2) {
    z = Math.max(1, Math.min(2.4, z)); if (z < 1.06) z = 1;
    const px = (view.scrollLeft + cx) / zoom, py = (view.scrollTop + cy) / zoom; zoom = z;
    sea.style.setProperty('--z', z); view.scrollLeft = px * z - cx; view.scrollTop = py * z - cy;
    $('bZoom').textContent = T(z > 1 ? 'Whole board' : 'Zoom in'); $('bZoom').setAttribute('aria-pressed', z > 1); sizes();
  }
  const sizes = () => sea.classList.toggle('tiny', sea.clientWidth / 15 < 34);
  /* sideways phone: the title bar's buttons live in the drawer; swipe left on the strip to open it, right to close */
  const head = document.querySelector('header');
  function turn() { if (sideways.matches) $('drawer').prepend(head); else document.body.insertBefore(head, document.querySelector('main')); drawer(false); if (zoom > 1) setZoom(1); if (!busy && (mode === 'setup' || match)) refresh(); }
  let shape = root.className;
  const reshape = () => { if (/^(text|search|textarea)$/.test(document.activeElement?.type || '')) return; layout(); if (root.className !== shape) { shape = root.className; turn(); } }; addEventListener('resize', reshape); addEventListener('focusout', () => setTimeout(reshape, 300)); addEventListener('orientationchange', reshape);
  $('upright').checked = store.get('sb-upright') === true; $('upright').onchange = e => { store.set('sb-upright', e.target.checked); if (e.target.checked && document.fullscreenElement) document.exitFullscreen(); $('rules').close(); reshape(); };
  /* Start screen on phones: browsers only allow full screen after a tap. Android also locks the screen sideways;
     iPhones allow neither, so there the page turns itself, and the home screen icon gives full screen. */
  const installed = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone === true;
  async function goFull() {
    try { if (!document.fullscreenElement) await root.requestFullscreen({ navigationUI: 'hide' }); } catch { return; }
    if (root.classList.contains('phone') && store.get('sb-upright') !== true) try { await screen.orientation.lock('landscape'); } catch { }
  }
  if (root.classList.contains('phone') && !installed && (document.fullscreenEnabled || !store.get('sb-started'))) {
    $('start').hidden = false; document.querySelector('#start .fleetrow').innerHTML = ['BB', 'CR', 'DD', 'FR', 'TB', 'MS', 'SB'].map(chip).join('');
    if (!document.fullscreenEnabled) { $('startTip').hidden = false; $('startTip').textContent = T('Turn your phone sideways. For full screen, tap Share, then “Add to Home Screen”, and open the game from there.'); }
    $('bPlay').onclick = () => { $('start').hidden = true; store.set('sb-started', true); if (document.fullscreenEnabled) goFull(); };
  } else if (installed && store.get('sb-upright') !== true) try { screen.orientation.lock('landscape').catch(() => { }); } catch { }
  $('bMore').onclick = () => drawer(true);
  { const side = document.querySelector('aside'); let t0 = null;
    side.addEventListener('touchstart', e => { t0 = pt(e.touches[0]); }, { passive: true });
    side.addEventListener('touchmove', e => { if (!t0 || !sideways.matches || e.target.type === 'range') return; const a = pt(e.touches[0]); if (e.cancelable && Math.abs(a.x - t0.x) > Math.abs(a.y - t0.y)) e.preventDefault(); }, { passive: false });   // ours, not a scroll
    side.addEventListener('touchend', e => { if (!t0 || !sideways.matches || e.target.type === 'range') return; const a = pt(e.changedTouches[0]), dx = a.x - t0.x, dy = a.y - t0.y; if (Math.abs(dx) > 30 && Math.abs(dx) > 1.5 * Math.abs(dy)) drawer(dx < 0); }, { passive: true });
    side.addEventListener('click', e => { if (e.target === side && side.classList.contains('open')) drawer(false); }); }
  $('drawer').addEventListener('click', e => { const b = e.target.closest('button'); if (b && (b.closest('header') || b.closest('#extra'))) drawer(false); });
  if (document.fullscreenEnabled) { $('bFull').hidden = false; $('bFull').onclick = () => { document.fullscreenElement ? document.exitFullscreen() : goFull(); drawer(false); }; document.addEventListener('fullscreenchange', () => { $('bFull').textContent = T(document.fullscreenElement ? 'Leave full screen' : 'Full screen'); }); }
  const sizer = new ResizeObserver(() => { sizes(); if (view.clientWidth >= 860 && zoom > 1) setZoom(1); }); sizer.observe(view);
  $('bZoom').onclick = () => { setZoom(zoom > 1 ? 1 : 44 / (sea.clientWidth / 15)); if (zoom > 1) look(7, mode === 'setup' ? 9 : 7); };
  function look(x, y) { if (zoom > 1) { const c = sea.clientWidth / 15, r = sea.clientHeight / 12; view.scrollTo({ left: (x + .5) * c - view.clientWidth / 2, top: (y + .5) * r - view.clientHeight / 2, behavior: 'smooth' }); } }
  const hover = c => { sea.querySelectorAll('.hov').forEach(h => h.remove()); if (c) { const m = document.createElement('div'); m.className = 'mk hov'; at(m, c.x, c.y); sea.append(m); } };
  function dropDrag() { if (down?.live) { const el = down.live; el.style.transform = ''; setTimeout(() => el.classList.remove('drag'), 30); } hover(null); }

  sea.addEventListener('pointerdown', e => {
    if (e.target.closest('#pop') || e.button) return;
    touch = e.pointerType !== 'mouse'; fingers.set(e.pointerId, e);
    if (fingers.size === 2) { dropDrag(); down = null; const [a, b] = [...fingers.values()]; pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: zoom }; return; }
    if (fingers.size > 2) return;
    const p = spot(e), c = cellAt(p); if (!c) return;
    if (cur) { cur = null; if (!busy) refresh(); }
    const d = down = { p, c, px: pt(e).x, py: pt(e).y, sl: view.scrollLeft, st: view.scrollTop, id: e.pointerId }; tip(null);
    const q = noteAt(p); if (q) setTimeout(() => { if (down !== d || d.pan || d.live) return; down = null; openNote(q.id); }, touch ? 480 : 650);   // a long press
  });
  addEventListener('pointermove', e => {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, e);
    if (pinch && fingers.size === 2) { const [a, b] = [...fingers.values()], r = rect(view), m = pt({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 }); setZoom(pinch.z * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pinch.d, m.x - r.left, m.y - r.top); return; }
    if (!down || e.pointerId !== down.id) return;
    const dx = pt(e).x - down.px, dy = pt(e).y - down.py;
    if (!down.live && !down.pan) {
      if (Math.hypot(dx, dy) < (touch ? 9 : 5)) return;
      const v = mode === 'play' ? myTurn() : null, here = q => q.x === down.c.x && q.y === down.c.y;
      const p = mode === 'setup' ? (room?.info.ready ? null : setup.find(here)) : v && v.phase === 'move' ? E.side(v, ME).find(here) : null;
      if (!p) { down.pan = true; return; }
      sel = p.id; pend = null; closePop(); refresh(); down.live = els.get(p.id); down.live.classList.add('drag');
    }
    if (down.pan) { view.scrollLeft = down.sl - dx; view.scrollTop = down.st - dy; return; }
    const w = sea.clientWidth / 15; down.live.style.transform = `translate(${dx}px,${dy - (touch ? Math.max(46, w * 1.2) : 0)}px) scale(${touch ? Math.max(1.25, 52 / w) : 1.08})`;
    const p = spot(e); down.goal = mode === 'setup' ? cellAt(p) : closest(p, goals(match.view()), 1.3); hover(down.goal);
  });
  const lift = e => {
    fingers.delete(e.pointerId); if (pinch) { if (!fingers.size) pinch = null; return; }
    const d = down; if (!d || e.pointerId !== d.id) return; dropDrag(); down = null;
    if (e.type === 'pointercancel' || d.pan) return;
    if (d.live) { if (!d.goal) return; if (mode === 'setup') { const s = setup.find(p => p.id === sel); if (s) drop(s, d.goal.x, d.goal.y, true); } else press(d.goal.x, d.goal.y, true); return; }
    if (mode === 'setup' && room?.info.ready) return;
    const c = snap(d.p); if (c) press(c.x, c.y);
  };
  sea.addEventListener('contextmenu', e => {                       // right-click; on touchscreens the long press above does it
    if (mode !== 'play' || !notes()) return; e.preventDefault(); if (e.pointerType ? e.pointerType !== 'mouse' : touch) return;
    down = null; const q = noteAt(spot(e)); if (q) openNote(q.id);
  });
  sea.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !e.buttons) tip(noteAt(spot(e))); });
  sea.addEventListener('pointerleave', () => tip(null));
  addEventListener('pointerup', lift); addEventListener('pointercancel', lift);
  sea.addEventListener('keydown', e => {
    if (e.target !== sea) { if (e.key === 'Escape' && mode === 'play' && match.view().phase !== 'answer') { closePop(); sea.focus(); } return; }
    const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
    if (d) { e.preventDefault(); cur = cur ? { x: Math.max(0, Math.min(14, cur.x + d[0])), y: Math.max(0, Math.min(11, cur.y + d[1])) } : { x: 7, y: 8 }; if (!busy) refresh(); else marks(); }
    else if ((e.key === 'Enter' || e.key === ' ') && cur) { e.preventDefault(); press(cur.x, cur.y); }
    else if (e.code === 'KeyN' && cur && !e.ctrlKey && !e.metaKey) { const q = noteAt({ fx: cur.x + .5, fy: cur.y + .5 }, true); if (q) { e.preventDefault(); openNote(q.id); } }
    else if (e.key === 'Escape') { sel = null; naming = null; if (!busy) refresh(); }
  });

  /* ---------- games ---------- */
  const useSetup = list => { sel = null; setup = list.map((p, i) => ({ id: i, o: ME, t: p.t, x: p.x, y: p.y })); const loose = setup.filter(p => !placed(p)); loose.forEach(p => { p.y = -1; }); loose.forEach(toTray); els.forEach(e => e.remove()); els.clear(); save(); refresh(); };
  const newSetup = () => useSetup(HOME);
  function reset() {
    if (room) return goHome();
    if (match && !match.online) match.off = true;
    match = null; mode = 'setup'; busy = false; log = []; last = null; closePop(); sea.querySelectorAll('.say,.boom').forEach(b => b.remove()); showLog(); note('Place your fleet, then start the game.', 'sys'); newSetup(); }
  const clearBoard = () => { if ($('memo').open) $('memo').close(); tip(null); els.forEach(e => e.remove()); els.clear(); $('h1')?.remove(); $('h2')?.remove(); sel = null; naming = news = null; };
  function begin(state, lv, rec, pad) { clearBoard(); mode = 'play'; busy = false; match = new LocalMatch(state, lv, onEvents, rec, pad); refresh(); match.run(); }
  function start() {
    if (!E.checkSetup(ME, setup)) return;
    const mine = setup.map(({ t, x, y }) => ({ t, x, y })), first = Math.random() < .5 ? 0 : 1;
    store.set('sb-setup', mine); log = []; last = null;
    note(first ? 'The computer won the toss and goes first.' : 'You won the toss and go first.', 'sys');
    const s = E.newGame(mine, AI.arrange(1, Math.random, [], level === 'easy' ? 0 : 1), first); if (store.get('sb-memory')) s.memory = true;
    begin(s, level, E.record(s, 'cpu', { level, ai: AI.VERSION, model: model?.version || 0, ...(s.memory ? { memory: true } : {}) }), store.get('sb-notes') ? {} : null); fromMemory(); withNotes(); save();
  }

  /* ---------- playing a friend ---------- */
  const foe = () => Lang.to.foe(!!match?.online);
  const friendNote = () => match?.online ? match.info.friendReady ? ' ' + T('Your friend is ready for another game.') : '' : '';
  const again = () => match.online ? [btn('Play again', () => { room.again = true; match = null; mode = 'setup'; busy = false; log = []; last = null; clearBoard(); newSetup(); }, 'go'), btn('Close', goHome)] : [btn('New game', reset, 'go')];
  let mine = [];                                                  // this browser's friend games, from the server
  async function loadGames() {
    if (!server) return;
    try { const r = await fetch('api/me', { cache: 'no-store' }); mine = (await r.json()).games || []; } catch { return; }
    const n = mine.filter(g => g.stage === 'playing' && g.yours && g.code !== room?.code).length;
    $('bFriends').textContent = n ? T('Friends ({n})', { n }) : T('Friends'); $('bFriends').classList.toggle('go', n > 0); dot(); listGames();
  }
  const ago = t => Lang.to.ago(Math.round((Date.now() - t) / 6e4));
  function listGames() {
    $('games').replaceChildren(...mine.map(g => {
      const li = document.createElement('li'), t = document.createElement('span'), b = document.createElement('b');
      const live = g.stage === 'playing';
      b.textContent = live ? g.yours ? T('Your turn') : Lang.to.turnOf(g.name) : g.stage === 'over' ? g.won === true ? T('You won') : g.won === false ? Lang.to.wonBy(g.name) : T('Draw') : T(g.stage === 'stalemate' ? 'Stalemate' : 'Not started');
      t.append(b, ' ' + Lang.to.room(live ? g.yours && g.name : g.won !== false && g.name, g.code, g.turns, ago(g.at)));
      const acts = document.createElement('div'); acts.append(btn('Open', () => { $('friends').close(); enter(g.code); }, live && g.yours ? 'go' : ''));
      if (!live && g.code !== room?.code) { let sure = false; const x = btn('Remove', async () => {       // running games can't be removed
        if (!sure) { sure = true; x.textContent = T('Really remove?'); setTimeout(() => { sure = false; x.textContent = T('Remove'); }, 4000); return; }
        x.disabled = true; try { await fetch('api/forget', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: g.code }) }); const k = store.get('sb-keys') || {}; delete k[g.code]; store.set('sb-keys', k); drafts.set(g.code, null); } catch { } loadGames();
      }); acts.append(x); }
      li.append(t, acts); return li;
    }));
    $('noGames').hidden = mine.length > 0;
  }
  function openFriends() { bellRow(); listGames(); $('friends').showModal(); loadGames(); }
  $('bFriends').onclick = openFriends;
  $('invite').onclick = async e => { const b = e.currentTarget; b.disabled = true; try { const r = await fetch('api/room', { method: 'POST', body: JSON.stringify({ memory: !!store.get('sb-memory'), notes: !!store.get('sb-notes') }) }), c = (await r.json()).code; if (!c) throw 0; $('friends').close(); enter(c); b.textContent = T('Create invite link'); } catch { b.textContent = T('Try again'); } b.disabled = false; };
  $('join').onsubmit = e => { e.preventDefault(); const m = $('code').value.trim().match(/(?:^|#)([a-z]{5})(?:-([a-z0-9]{16,64}))?$/i); if (!m) { $('friendNote').textContent = T('That isn’t a room code or a link to a game.'); return; } $('code').value = ''; $('friends').close(); enter(m[1].toUpperCase(), m[2]?.toLowerCase()); };
  $('name').value = store.get('sb-name') || ''; $('name').onchange = () => { const n = $('name').value.trim(); store.set('sb-name', n); room?.push({ t: 'name', name: n }); if (!busy) refresh(); };
  const copier = (label, text) => { const c = btn(label, async () => { try { await navigator.clipboard.writeText(text); c.textContent = T('Copied'); } catch { c.textContent = text; c.style.overflowWrap = 'anywhere'; } }); return c; };
  const home = () => location.origin + (Lang.now === 'en' ? '/' : '/' + Lang.now);       // a link sent in Ukrainian opens in Ukrainian for someone new
  const inviteLink = () => home() + '#' + room.code;
  /* ---------- notifications: "it's your turn" while this page is closed or in the background ---------- */
  const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const apple = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const pushing = () => !canPush ? 'no' : Notification.permission === 'denied' ? 'blocked' : store.get('sb-push') && Notification.permission === 'granted' ? 'on' : 'off';
  const tellPush = endpoint => fetch('api/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint, lang: Lang.now }) }).then(r => { if (!r.ok) throw 0; });
  let pushNote = '';
  async function pushOn(quiet) {
    pushNote = '';
    try {
      if (!quiet && await Notification.requestPermission() !== 'granted') throw 1;
      await navigator.serviceWorker.register('sw.js'); const reg = await navigator.serviceWorker.ready, key = (await (await fetch('api/push')).json()).key;
      const ask = () => reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)) });
      let sub; try { sub = await ask(); } catch (e) { const old = await reg.pushManager.getSubscription(); if (!old) throw e; await old.unsubscribe(); sub = await ask(); }
      await tellPush(sub.endpoint); store.set('sb-push', true);
    } catch (e) { if (!quiet) { store.set('sb-push', false); pushNote = e === 1 ? '' : 'That didn’t work. This browser may not allow notifications here.'; } }
    bellRow(); if (!busy && !quiet && (mode === 'setup' || match)) refresh();
  }
  async function pushOff() {
    store.set('sb-push', false); bellRow();
    try { await tellPush(null); await (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription())?.unsubscribe(); } catch { }
  }
  const bell = () => server && pushing() === 'off' ? [more(btn('Notify me on my turn', () => pushOn()))] : [];
  function bellRow() {
    const s = pushing(), p = document.createElement('p');
    p.textContent = T(pushNote || { on: 'This device gets a notification when it’s your turn and the game isn’t open.', off: 'Get a notification when it’s your turn and the game isn’t open.', blocked: 'Notifications are blocked for this site. You can allow them in your browser’s settings.',
      no: apple && !installed ? 'On an iPhone or iPad, notifications only work from the home screen: tap Share, then “Add to Home Screen”, and open the game there. To bring a running game along, copy its return link here first (in the game, under “Save or return”) and paste it below in the home screen version.' : 'This browser can’t show notifications.' }[s]);
    $('bell').replaceChildren(p, ...(s === 'off' ? [btn('Turn on notifications', () => pushOn())] : s === 'on' ? [btn('Turn off notifications', pushOff)] : []));
  }
  const tidy = async () => { if (!canPush || !room || document.hidden) return; try { for (const n of await (await navigator.serviceWorker.getRegistration())?.getNotifications({ tag: room.code }) || []) n.close(); } catch { } };   // opened the game: its notification has done its job
  if (canPush) navigator.serviceWorker.addEventListener('message', e => { const c = e.data?.open; if (/^[A-Z]{5}$/.test(c) && c !== room?.code) enter(c); });
  let asking = false;
  function roomInfo() {                                           // under the board during a friend game
    const box = $('room'); box.hidden = !(server && mode === 'play' && match && (room || match.rec)); if (box.hidden) return;
    const save = btn('Save game to a file', async () => {
      if (room) return room.push({ t: 'export' });
      const r = await post('seal', { rec: match.rec, notes: match.notes }); if (r.file) giveFile(r.name, r.file); else save.textContent = T('Couldn’t save. Try again');
    });
    if (!room) { $('roomName').textContent = T('This game'); const p = document.createElement('p'); p.textContent = T('The file is encrypted. You can open it later to continue from any turn, against the computer or a friend.'); return $('roomBody').replaceChildren(p, save); }
    const i = room.info, live = i.live, kids = [], p = t => { const e = document.createElement('p'); e.textContent = called(T(t)); return e; };
    if (i.copyAsk) kids.push(p('Your friend wants to open a copy of this game to play with someone else, or the computer. The copy gives away where your pieces are. Is that OK?'), btn('Allow it', () => room.push({ t: 'copy', ok: true }), 'go'), btn('No', () => room.push({ t: 'copy', ok: false })));
    if (i.freed) kids.push(p(T('A place in this game was freed on {date}.', { date: new Date(i.freed).toLocaleDateString(Lang.dates()) })));
    kids.push(p('This game is saved after every move and never expires. To continue on another device, or if this browser forgets you, open your return link. Keep it to yourself.'));
    if (i.key) kids.push(copier('Copy my return link', home() + '#' + room.code + '-' + i.key));
    kids.push(save, p('The file is encrypted, so nobody can read the other side’s positions from it. Open it later to continue from any turn.'));
    if (live && !i.joined) kids.push(p('Your friend’s place is free. Send them the invite link again.'), copier('Copy invite link', inviteLink()));
    else if (live && !i.friend && Date.now() < i.freeAt) kids.push(p(T('If your friend loses every way back in, you can free their place after two days without a visit (from {date}).', { date: new Date(i.freeAt).toLocaleString(Lang.dates(), { weekday: 'long', hour: '2-digit', minute: '2-digit' }) })));
    else if (live && !i.friend) kids.push(asking ? btn('Yes, free my friend’s place', () => { asking = false; room.push({ t: 'readmit' }); }, 'fire') : btn('My friend can’t get back in', () => { asking = true; roomInfo(); }));
    if (asking) kids.push(p('Whoever opens the invite link next will take over your friend’s side.'));
    if ((i.copyAsk || (live && !i.joined)) && !box.dataset.shown) { box.open = true; box.dataset.shown = 1; } if (!i.copyAsk && i.joined) delete box.dataset.shown;
    $('roomName').textContent = T('Room {code}', { code: room.code }); $('roomBody').replaceChildren(...kids);
  }
  /* ---------- saved game files ---------- */
  const post = async (what, body) => { try { return await (await fetch('api/file/' + what, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json(); } catch { return { error: 'Couldn’t reach the server. Try again.' }; } };
  async function giveFile(name, text) {
    const f = new File([text], name, { type: 'application/octet-stream' });
    if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [f] })) try { return await navigator.share({ files: [f] }); } catch (e) { if (e.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    note('Saved to {name}', 'sys', { name });
  }
  let file = null, seek = 0, wanted = 0;
  let shown;
  async function peek(turn) { shown = turn;                                     // show the position at a turn
    const me = ++seek, r = await post('look', { file, turn }); if (me !== seek) return;
    $('loadNote').textContent = T(r.error || ''); $('loadBody').hidden = !!r.error; if (r.error) return;
    wanted = turn === undefined ? null : r.turn;
$('loadAbout').textContent = T(r.game === 'friend' ? 'Friend game, room {code}, saved {date}' : 'Game against the computer, saved {date}', { code: r.code, date: new Date(r.saved).toLocaleString(Lang.dates(), { dateStyle: 'medium', timeStyle: 'short' }) });
    const s = $('turn'); s.max = r.last; if (turn === undefined) s.value = r.last; $('turnText').textContent = T(wanted === null ? 'Turn {n}, exactly as saved' : 'Start of turn {n}', { n: r.turn });
    const box = $('mini'); box.replaceChildren(...r.view.pieces.filter(p => p.alive).map(p => { const el = document.createElement('div'); face(el, p); at(el, p.x, p.y); return el; }));
    for (const b of document.querySelectorAll('#with button')) b.disabled = r.over; $('withSame').hidden = r.game !== 'friend'; $('overNote').hidden = !r.over;
  }
  $('file').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; file = f.size < 1_000_000 ? await f.text() : ''; $('friends').close(); $('loadBody').hidden = true; $('loadNote').textContent = T('Opening…'); $('load').showModal(); peek(undefined); };
  let slide;
  $('turn').oninput = e => { const n = +e.target.value; $('turnText').textContent = T('Start of turn {n}', { n }); clearTimeout(slide); slide = setTimeout(() => peek(n), 120); };
  $('turnBack').onclick = () => { $('turn').value = +$('turn').value - 1; peek(+$('turn').value); }; $('turnOn').onclick = () => { $('turn').value = +$('turn').value + 1; peek(+$('turn').value); }; $('turnEnd').onclick = () => peek(undefined);
  $('bLoadClose').onclick = () => $('load').close(); $('openFile').onclick = () => $('file').click();
  $('with').onclick = async e => {
    const w = e.target.closest('button')?.dataset.with; if (!w) return;
    const r = await post('start', { file, turn: wanted, with: w });
    if (r.ask) { $('loadNote').textContent = T('That game is still running, and a copy would give away where your friend’s pieces are. I’ve asked them. When they agree in the game, open this file again.'); return; }
    if (r.error) { $('loadNote').textContent = T(r.error); return; }
    $('load').close(); if (r.code) return enter(r.code, r.key);
    if (room) { room.close(); room = null; history.replaceState(null, '', location.pathname); }
    if (match && !match.online) match.off = true;
    match = null; log = []; last = null; r.story.forEach(tell); note('Opened from a file.', 'sys'); level = $('loadLevel').value; begin(r.state, level, r.rec, r.notes); save();
  };
  function enter(code, key) {
    const old = drafts.get(code), list = old ? old.list : mode === 'setup' && !room && setup.some(placed) ? fleetList() : HOME;   // bring along what is already placed
    if (room) room.close(); if (match && !match.online) match.off = true;
    match = null; mode = 'setup'; busy = false; log = []; last = null; asking = false; clearBoard(); closePop(); room = new OnlineMatch(code, onEvents, key); tidy(); room.again = !!old?.again; history.replaceState(null, '', '#' + code); useSetup(list); if (sideways.matches && !key) setTimeout(() => { if (room && mode === 'setup' && !room.info.joined) drawer(true); }, 700);
  }
  /* Put the friend game aside and go back to the computer game or the setup. Nothing is lost. */
  function goHome() { if (room) { room.close(); room = null; } match = null; busy = false; log = []; last = null; clearBoard(); closePop(); history.replaceState(null, '', location.pathname); boot(null); loadGames(); }
  function roomGone(text) { goHome(); $('noGames').hidden = true; openFriends(); $('friendNote').textContent = T(text); }
  function roomSetup(left, s, old, mem) {
    const i = room.info, box = document.createElement('div'); box.className = 'friend';
    box.innerHTML = `<strong>${T('Room')} <b id="roomCode"></b></strong>`; box.querySelector('b').textContent = room.code;
    if (!i.joined) box.append(copier('Copy invite link', inviteLink()));
    const p = document.createElement('small'); p.id = 'friendState';
    p.textContent = !room.up ? 'Connecting…' : !i.joined ? 'Send the link, or tell your friend the code. You can place your fleet while you wait.' : !i.friend ? 'Your friend has left the page.' : i.friendReady ? 'Your friend is ready.' : 'Your friend is here and placing their fleet.'; p.textContent = called(T(p.textContent)); box.append(p); if (!store.get('sb-name')) box.append(btn('Add your name', () => { openFriends(); $('name').focus(); }));
    if (i.ready) return status('Fleet ready', i.friend ? 'Waiting for your friend to finish placing their fleet.' : 'Waiting for your friend.', [...bell(), btn('Change my fleet', () => room.push({ t: 'setup', list: null })), ...mem, more(btn('Close', goHome)), more(box)]);
    const fill = btn(left < 51 ? 'Place the rest for me' : 'Place all for me', autoFill); fill.disabled = !left;
    const clear = more(btn('Clear', newSetup)); clear.disabled = left === 51;
    const go = btn('I’m ready', () => { if (!E.checkSetup(ME, setup)) return; sel = null; room.changed = false; const list = fleetList(); store.set('sb-setup', list); room.push({ t: 'setup', list }); }, 'go'); go.disabled = left > 0 || !room.up;
    status(left ? Lang.to.toPlace(left) : 'Fleet placed', s ? about(s.t) : room.changed ? 'Your friend changed the tick boxes. Check them, then press “I’m ready” again.' : 'Place your fleet, then press “I’m ready”.',
      [...mem, fill, ...(left < 51 || !old ? [clear] : []), ...(old && left === 51 ? [more(btn('Use last fleet', () => useSetup(old)))] : []), go, more(btn('Close', goHome)), more(box)]);
  }
  function gather(evs) {                                           // what to mark: squares left, pieces moved, pieces lost
    const n = { from: [], ids: new Set(), lost: [] };
    for (const e of evs) { if (e.from && !n.ids.has(e.id)) n.from.push(e.from); if (e.from || e.e === 'fire') n.ids.add(e.id); if (e.dead) n.lost.push(...e.dead); }
    return n.ids.size || n.lost.length ? n : null;
  }
  const same = list => { const k = l => l.map(p => p.t + p.x + ',' + p.y).sort().join(); return k(list) === k(setup); };
  async function online(m, msg) {                                 // messages from the server, one at a time
    if (m !== room) return;
    if (msg.t === 'room') { const was = m.info; m.info = msg; if (was.ready && !msg.ready && (was.memory !== msg.memory || was.notes !== msg.notes)) { m.changed = true; if (sideways.matches) setTimeout(() => drawer(true), 300); } if (msg.copyAsk && !was.copyAsk) note('Your friend is asking you something. See the room panel below.', 'sys'); if (msg.key) { const k = store.get('sb-keys') || {}; k[m.code] = msg.key; store.set('sb-keys', k); m.keys = [msg.key]; } if (mode === 'setup' && msg.fleet && !same(msg.fleet)) useSetup(msg.fleet); if (mode === 'play' && was.friend && !msg.friend) note('Your friend left the page.', 'sys'); if (!busy) refresh(); }
    else if (msg.t === 'left') { note('Your friend left the room.', 'sys'); if (mode === 'play') { match = null; mode = 'setup'; busy = false; last = null; clearBoard(); closePop(); newSetup(); } }
    else if (msg.t === 'start') { m.v = msg.view; m.notes = msg.notes || null; m.unsent = {}; m.again = false; drafts.set(m.code, null); m.info.ready = m.info.friendReady = false; closePop(); clearBoard(); mode = 'play'; match = m; busy = false; last = null; log = []; note(msg.view.turn === ME ? 'You won the toss and go first.' : 'Your friend won the toss and goes first.', 'sys'); fromMemory(); withNotes(); refresh(); }
    else if (msg.t === 'sync' && mode === 'setup' && !m.info.live && (m.again || m.info.ready)) { m.again = true; save(); refresh(); }   // placing a fleet for the next game: stay there
    else if (msg.t === 'sync') {
      const key = v => v && JSON.stringify([v.n, v.phase, v.pieces.map(p => p.alive ? [p.x, p.y] : 0)]), back = mode !== 'play' || key(m.v) !== key(msg.view);
      if ('notes' in msg) { m.notes = msg.notes; if (m.notes) for (const id in m.unsent) putNote(m.notes, id, m.unsent[id]); sendNotes(); }
      m.v = msg.view; m.again = false; drafts.set(m.code, null); busy = false; closePop(); if (mode !== 'play') { clearBoard(); mode = 'play'; match = m; }
      if (back && msg.story) {                                     // catch up on what happened while away
        log = []; last = null; msg.story.forEach(tell); news = m.v.winner === null ? gather(msg.since || []) : null;
        note(news ? 'You’re back in the game. Marked on the board: what happened since your last move.' : 'You’re back in the game.', 'sys');
      }
      refresh();
    }
    else if (msg.t === 'noted') {                                 // stored, or written on another device of this player
      if (m.unsent[msg.id] === (msg.note?.t || '')) delete m.unsent[msg.id];
      if (m.notes && !(msg.id in m.unsent)) { if (msg.note) m.notes[msg.id] = msg.note; else delete m.notes[msg.id]; els.get(msg.id)?.classList.toggle('noted', !!msg.note); if (noting === msg.id && $('memoText').value.trim() !== (msg.note?.t || '').trim()) $('memoText').value = msg.note?.t || ''; }
    }
    else if (msg.t === 'file') giveFile(msg.name, msg.file);
    else if (msg.t === 'copied') note(msg.ok ? 'Your friend agreed. You can open the file with someone else now.' : 'Your friend said no to a copy with someone else.', 'sys');
    else if (msg.t === 'events' && match === m) { m.v = msg.view; await onEvents(msg.ev); }
  }
  $('bNew').onclick = () => {
    if (room) return goHome();
    if (mode === 'play' && match.view().winner === null && Date.now() - sure > 4000) { sure = Date.now(); $('bNew').textContent = T('Abandon game?'); setTimeout(() => { $('bNew').textContent = T(room ? 'Close' : 'New game'); }, 4000); return; }
    sure = 0; $('bNew').textContent = T('New game'); reset();
  };
  $('memoDone').onclick = () => $('memo').close(); $('memo').onclick = e => { if (e.target === $('memo')) $('memo').close(); };
  $('memo').addEventListener('pointerdown', () => { $('memo').held = true; });      // lifting the finger that opened it is not a press in it
  $('memo').addEventListener('click', e => { if (e.detail && !$('memo').held) { e.stopPropagation(); e.preventDefault(); } }, true);
  $('confirm').checked = !!store.get('sb-confirm'); $('confirm').onchange = e => store.set('sb-confirm', e.target.checked);
  for (const d of ['friends']) { $(d).onclick = e => { if (e.target === $(d)) $(d).close(); }; $('bFriendsClose').onclick = () => $(d).close(); $(d).addEventListener('close', () => { $('friendNote').textContent = ''; }); }
  $('bRules').onclick = () => $('rules').showModal(); $('bClose').onclick = () => $('rules').close();
  $('rules').onclick = e => { if (e.target === $('rules')) $('rules').close(); };

  /* ---------- languages ---------- */
  const fixed = [];                                                // the page's own texts: [element, where, English]
  for (const el of document.querySelectorAll('h1,h2,h3,p,li,button,option,summary,span,th')) { const t = el.innerHTML.trim(); if (t && Lang.TEXT[t]) fixed.push([el, 'html', t]); }
  for (const el of document.querySelectorAll('[aria-label],[placeholder]')) for (const a of ['aria-label', 'placeholder']) if (Lang.TEXT[el.getAttribute(a)]) fixed.push([el, a, el.getAttribute(a)]);
  function speak() {
    for (const [el, where, t] of fixed) if (where === 'html') el.innerHTML = T(t); else el.setAttribute(where, T(t));
    $('roomName').dataset.more = T('Save or return');
    $('ranks').innerHTML = ['BB', 'CR', 'DD', 'FR', 'TB', 'MS', 'SB'].map(t => `<span class="t-${t}">${icon(t)}${E.RANK[t] + 1} ${Name(t)}</span>`).join('');
    for (const m of document.querySelectorAll('.lang')) { m.value = Lang.now; m.setAttribute('aria-label', T('Language')); }
  }
  function switchLang(l) {                                         // everything on the screen changes at once; the game goes on
    Lang.set(l); speak();
    $('bZoom').textContent = T(zoom > 1 ? 'Whole board' : 'Zoom in'); if (document.fullscreenElement) $('bFull').textContent = T('Leave full screen');
    if (!$('startTip').hidden) $('startTip').textContent = T('Turn your phone sideways. For full screen, tap Share, then “Add to Home Screen”, and open the game from there.');
    $('h1')?.remove(); $('h2')?.remove(); els.forEach(e => { e.k = null; }); closePop(); showLog(); bellRow(); loadGames();
    if (mode === 'setup' || (match && !busy)) refresh(); else if (match) { const v = match.view(); fleet(v); draw(v.pieces); status(v.actor === ME ? 'Your turn' : match.online ? 'Friend’s turn' : 'Computer’s turn', '…'); }
    if ($('load').open && !$('loadBody').hidden) peek(shown);
    if (server && pushing() === 'on') pushOn(true);                // notifications follow
  }
  for (const m of document.querySelectorAll('.lang')) { m.innerHTML = Object.entries(Lang.NAMES).map(([l, n]) => `<option value="${l}" lang="${l}">${n}</option>`).join(''); m.onchange = () => switchLang(m.value); }
  speak();

  function boot(d) {
    const g = d && d.mode ? d : store.get('sb-game');
    try {
      if (g && g.mode === 'play') { if (g.state.q?.ids) g.state.q.id = g.state.q.ids[0]; log = g.log || []; last = g.last; showLog(); return begin(g.state, g.level, g.rec, g.notes); }
      if (g && g.v === 2 && TYPES.every(t => g.setup.filter(p => p.t === t).length === E.COUNTS[t])) { note('Place your fleet, then start the game.', 'sys'); return useSetup(g.setup); }
    } catch { }
    reset();
  }
  /* Is there a server behind this page? Then offer friend games and use the latest trained computer. */
  async function findServer() {
    if (!/^http/.test(location.protocol)) return;
    try { const r = await fetch('api/model'); if (!r.ok || !/json/.test(r.headers.get('content-type'))) return; const m = await r.json(); server = true; store.set('sb-server', true); model = m && m.version ? m : null; } catch { return; }
    deliver();
    $('bFriends').hidden = false; await loadGames();                // also renews the cookie that recognises this browser
    if (pushing() === 'on') pushOn(true);
    const open = () => { const m = location.hash.match(/^#([a-z]{5})(?:-([a-z0-9]{16,64}))?$/i); if (m && (m[2] || m[1].toUpperCase() !== room?.code)) { enter(m[1].toUpperCase(), m[2]); return true; } };
    if (!open() && mode === 'setup') refresh();
    addEventListener('hashchange', open);
    document.addEventListener('visibilitychange', () => { if (document.hidden) { sendNotes(); return room?.hide(); } loadGames(); deliver(); room?.wake(); tidy(); });
  }
  if (sideways.matches) $('drawer').prepend(head);
  const hot = window.claude?.hot;
  hot?.snapshot?.(snapshot);
  if (hot?.ready) hot.ready(boot); else boot(hot?.data);
  addEventListener('online', () => { if (!server) return findServer(); deliver(); room?.wake(); });
  findServer();
}
