/* Screen and turn flow. The screen only ever talks to a "match" object:
     match.view()          what this player may see
     match.send(action)    play an action
     onEvents(events)      called after every change
   LocalMatch plays against the computer in the browser. OnlineMatch plays against a friend through
   the server (src/worker.js), which holds the real game. Where there is no server, only the computer is offered. */
{
  const E = Engine, ME = 0, $ = id => document.getElementById(id), sea = $('sea');
  const NAME = { BB: ['battleship', 'battleships'], CR: ['cruiser', 'cruisers'], DD: ['destroyer', 'destroyers'], FR: ['frigate', 'frigates'], TB: ['torpedo boat', 'torpedo boats'], MS: ['minesweeper', 'minesweepers'], SB: ['submarine', 'submarines'], F: ['fort', 'forts'], A: ['atomic bomb', 'atomic bombs'], T: ['torpedo', 'torpedoes'], M: ['mine', 'mines'] };
  const TIP = {
    BB: 'Beats every single ship except a submarine.', CR: 'Beats single destroyers and everything below.', DD: 'Beats single frigates and everything below.',
    FR: 'Beats torpedo boats, minesweepers and submarines.', TB: 'Can move two squares. Escorts and launches torpedoes.', MS: 'Clears mines safely and escorts your own.',
    SB: 'Can move two squares. The weakest ship, but it beats a battleship.', F: 'Never moves. Lose both and you lose the game.',
    A: 'Destroys everything in a 5×5 square, including your own pieces.', T: 'Must end its move on one of the 8 squares around a torpedo boat. To fire it, a side must touch the boat.', M: 'Must end its move on one of the 8 squares around a minesweeper.'
  };
  const TYPES = Object.keys(NAME), num = ['', 'one', 'two', 'three'], cap = s => s[0].toUpperCase() + s.slice(1);
  const say = (t, n) => E.isShip(t) ? num[n] + ' ' + NAME[t][n > 1 ? 1 : 0] : (/^a/.test(NAME[t][0]) ? 'an ' : 'a ') + NAME[t][0];
  const icon = t => `<svg viewBox="0 0 48 30" aria-hidden="true"><use href="#${t}"/></svg>`;
  const chip = t => `<span class="chip${E.isShip(t) ? ' t-' + t : ''}">${icon(t)}</span>`;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } } };

  class LocalMatch {
    constructor(state, level, onEvents, rec) { this.s = state; this.level = level; this.on = onEvents; this.ai = AI.create(level, Math.random, model); this.off = false; this.rec = rec || null; }
    apply(a) { const ev = E.apply(this.s, a); if (this.rec) { this.rec.acts.push(a); if (this.s.winner !== null) this.keep(); } return ev; }
    keep() {                                                       // send the game to the server for training, once
      const r = this.rec; if (!r || !server || r.acts.length < 40) return; this.rec = null; r.winner = this.s.winner;
      fetch('api/game', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(r) }).catch(() => { });
    }
    view() { return E.view(this.s, ME); }
    async send(a) {
      const asked = a.k === 'ask', ev = this.apply(a);
      if (asked && ev[0].e !== 'question') await wait(900);       // same pause either way, so timing never hints at a group
      if (this.off) return;
      await this.on(E.viewEvents(ev, ME)); this.run();
    }
    async run() {
      while (!this.off && this.s.winner === null && E.actor(this.s) !== ME) {
        const ph = this.s.phase;
        await wait(ph === 'ask' ? 250 : ph === 'answer' ? 900 : 650);
        if (this.off) return;
        const ev = this.apply(this.ai.choose(E.view(this.s, 1)));
        await this.on(E.viewEvents(ev, ME));
      }
    }
  }

  class OnlineMatch {                                             // one friend room; stays connected across rematches
    constructor(code, onEvents) {
      this.online = true; this.code = code; this.on = onEvents; this.v = null; this.off = false; this.queue = Promise.resolve(); this.info = { friend: false }; this.up = false; this.tries = 0;
      let t = store.get('sb-token'); if (!t) { t = [...crypto.getRandomValues(new Uint8Array(16))].map(n => n.toString(16).padStart(2, '0')).join(''); store.set('sb-token', t); }
      this.token = t; this.connect(); this.beat = setInterval(() => this.push({ t: 'ping' }), 45000);
    }
    connect() {
      const ws = this.ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/api/room/' + this.code);
      ws.onopen = () => { this.up = true; this.tries = 0; this.push({ t: 'hello', token: this.token }); };
      ws.onmessage = e => { const m = JSON.parse(e.data); if (m.t !== 'pong') this.queue = this.queue.then(() => this.off ? 0 : online(this, m)).catch(e => console.error(e)); };
      ws.onclose = e => {
        if (this.off) return; this.up = false;
        if (e.code === 4001 || e.code === 4004) return roomGone(e.code === 4001 ? 'That room already has two players.' : 'That room doesn’t exist any more.');
        if (++this.tries > 3 && !this.v && !this.info.code) return roomGone('Couldn’t reach that room. Check the code.');
        this.queue.then(() => { if (!busy) refresh(); }); setTimeout(() => { if (!this.off) this.connect(); }, Math.min(8000, 500 * 2 ** this.tries));
      };
    }
    push(m) { if (this.ws.readyState === 1) { this.ws.send(JSON.stringify(m)); return true; } return false; }
    view() { return this.v; }
    send(a) { if (!this.push({ t: 'act', a })) busy = false; }
    close(leave) { if (leave) this.push({ t: 'leave' }); this.off = true; clearInterval(this.beat); this.ws.close(1000); }
  }

  let server = false, model = null, room = null;                  // room: the OnlineMatch, also while setting up
  let mode = 'setup', setup = [], match = null, log = [], sel = null, busy = false, cur = null, els = new Map(), last = null;
  let level = store.get('sb-level') || 'mid';

  /* ---------- drawing ---------- */
  const at = (el, x, y) => { el.style.setProperty('--x', x); el.style.setProperty('--y', y); };
  function draw(pieces, opt = {}) {
    const alive = new Set();
    for (const p of pieces) {
      let el = els.get(p.id);
      if (p.alive === false) { if (el && !el.dying) { face(el, p); el.dying = true; el.classList.add('sunk'); setTimeout(() => { el.remove(); els.delete(p.id); }, 950); } continue; }
      alive.add(p.id);
      if (!el) { el = document.createElement('div'); sea.append(el); els.set(p.id, el); }
      face(el, p); at(el, p.x, p.y);
      el.classList.toggle('sel', sel === p.id);
      el.classList.toggle('tgt', !!opt.targets && opt.targets.has(p.id));
    }
    for (const [id, el] of els) if (!alive.has(id) && !el.dying) { el.remove(); els.delete(id); }
  }
  function face(el, p) {
    const k = p.o + (p.t || '?') + (p.moved ? 'm' : '') + (p.fly || '');
    if (el.k === k) return; el.k = k;
    el.className = 'pc' + (p.o !== ME ? ' foe' : '') + (p.t ? E.isShip(p.t) ? ' ship t-' + p.t : '' : ' hid') + (p.moved ? ' mv' : '') + (p.t === 'F' ? ' fort' : '') + (p.fly ? ' torp' : '');
    el.innerHTML = `<i>${p.t ? icon(p.t) : ''}${E.isShip(p.t) ? `<b>${E.RANK[p.t] + 1}</b>` : ''}</i>`;
  }
  function marks(cells) {
    sea.querySelectorAll('.mk').forEach(m => m.remove());
    const add = (c, cls) => { const m = document.createElement('div'); m.className = 'mk ' + cls; at(m, c.x, c.y); sea.append(m); };
    if (last) add(last, 'was');
    (cells || []).forEach(c => add(c, 'to')); if (cur) add(cur, 'cur');
  }
  function place(el, x, y) {                                       // keep pop-ups inside the board
    sea.append(el);
    const c = sea.clientWidth / 15, w = el.offsetWidth, h = el.offsetHeight;
    el.style.left = Math.max(0, Math.min(sea.clientWidth - w, (x + .5) * c - w / 2)) + 'px';
    el.style.top = (y >= 6 ? y * c - h - 8 : (y + 1) * c + 8) + 'px';
  }
  function bubble(text, x, y, ms) { const b = document.createElement('div'); b.className = 'say'; b.textContent = text; place(b, x, y); setTimeout(() => b.remove(), ms); }
  function boom(x, y, r) { const b = document.createElement('div'); b.className = 'boom'; const c = 100 / 15, d = 100 / 12; b.style.cssText = `left:${(x - r) * c}%;top:${(y - r) * d}%;width:${(2 * r + 1) * c}%;height:${(2 * r + 1) * d}%`; sea.append(b); setTimeout(() => b.remove(), 1000); }
  const closePop = () => { const p = $('pop'); if (p) p.remove(); };
  function pop(x, y, text, opts, cancel) {
    closePop();
    const d = document.createElement('div'); d.id = 'pop'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', text);
    const p = document.createElement('p'); p.textContent = text; d.append(p);
    const ring = (ids, on) => ids.forEach(i => els.get(i)?.classList.toggle('grp', on));
    for (const o of opts) {
      const b = document.createElement('button'); b.textContent = o.label; if (o.t) b.insertAdjacentHTML('afterbegin', chip(o.t));
      b.onmouseenter = b.onfocus = () => ring(o.ids, true); b.onmouseleave = b.onblur = () => ring(o.ids, false);
      b.onclick = () => { ring(o.ids, false); closePop(); o.go(); sea.focus({ preventScroll: true }); }; d.append(b);
    }
    if (cancel) { const b = document.createElement('button'); b.textContent = 'Cancel'; b.onclick = () => { closePop(); sea.focus({ preventScroll: true }); }; d.append(b); }
    place(d, x, y);
    const c = sea.clientWidth / 15;                                // on a wide board sit beside the piece, so its neighbours stay visible
    if (c > 38) { d.style.left = (x < 8 ? (x + 2.15) * c : (x - 1.15) * c - d.offsetWidth) + 'px'; d.style.top = Math.max(0, Math.min(sea.clientHeight - d.offsetHeight, (y + .5) * c - d.offsetHeight / 2)) + 'px'; }
    d.querySelector('button').focus({ preventScroll: true });
  }
  function status(h, t, acts = []) {
    $('sHead').textContent = h; $('sText').textContent = t; $('acts').replaceChildren(...acts);
  }
  const btn = (label, go, cls = '') => { const b = document.createElement('button'); b.textContent = label; b.className = cls; b.onclick = go; return b; };
  function fleet(v) {
    const left = (o, t) => mode === 'setup' ? setup.filter(p => p.t === t && placed(p) === (o === 1)).length : E.COUNTS[t] - v.pieces.filter(p => p.o === o && !p.alive && p.t === t).length;
    const setupNow = mode === 'setup'; $('log').hidden = setupNow;
    const heads = $('fleet').tHead.rows[0].cells;
    [heads[0].textContent, heads[1].textContent, heads[2].textContent] = setupNow ? ['Your fleet', 'In tray', 'Placed'] : ['Pieces left', 'You', 'Enemy'];
    const list = setupNow ? setup : v.pieces, pick = !setupNow && v.phase === 'answer' && v.actor === ME ? v.q.target : sel;
    const on = pick !== null ? list.find(p => p.id === pick)?.t : null;       // type of the selected piece
    $('fleet').tBodies[0].innerHTML = TYPES.map(t => { const a = left(0, t), b = left(1, t); return `<tr${t === on ? ' class="on" aria-current="true"' : ''}><td>${chip(t)}<span>${cap(NAME[t][0])}</span></td><td class="${a ? '' : 'no'}">${a}</td><td class="${b ? '' : 'no'}">${b}</td></tr>`; }).join('');
  }
  function note(text, who) { log.push([text, who]); if (log.length > 300) log.shift(); showLog(); }
  function showLog() { $('log').replaceChildren(...log.map(([t, w]) => { const li = document.createElement('li'); li.className = w; li.textContent = t; return li; })); $('log').scrollTop = 1e6; }
  const save = () => { if (match?.online) return; const g = snapshot(); store.set('sb-game', g); };
  const snapshot = () => mode === 'setup' ? { mode, v: 2, setup, level } : { mode, state: match.s, level: match.level, rec: match.rec, log, last };

  /* ---------- the current situation ---------- */
  function refresh() {
    if (mode === 'setup') {
      const s = sel !== null && setup.find(p => p.id === sel), old = store.get('sb-setup'), left = setup.filter(p => !placed(p)).length;
      const open = []; if (s) for (let y = 8; y < 12; y++) for (let x = 0; x < 15; x++) if (!setup.some(p => p.x === x && p.y === y)) open.push({ x, y });
      draw(setup); marks(open); fleet(); hints(left);
      const lv = document.createElement('select'); lv.id = 'level'; lv.setAttribute('aria-label', 'Computer level');
      lv.innerHTML = [['easy', 'Easy computer'], ['mid', 'Medium computer'], ['hard', 'Hard computer']].map(([k, n]) => `<option value="${k}"${k === level ? ' selected' : ''}>${n}</option>`).join('');
      lv.onchange = () => { level = lv.value; store.set('sb-level', level); };
      if (room) return roomSetup(left, s, old);
      const go = btn('Start game', start, 'go'); go.disabled = left > 0;
      status(left ? `${left} piece${left > 1 ? 's' : ''} to place` : 'Fleet ready', s ? `${cap(NAME[s.t][0])}: ${TIP[s.t]} Click a square in your four rows to put it there.${placed(s) ? ' Click the tray to take it back.' : ''}` : left ? 'Drag pieces from the tray to your four rows, or click a piece and then a square.' : 'You can still move or swap pieces. Start the game when you’re happy.',
        [lv, ...(left ? [btn(left < 51 ? 'Place the rest for me' : 'Place all for me', autoFill)] : []), ...(left < 51 ? [btn('Clear', newSetup)] : []), ...(old && left === 51 ? [btn('Use last fleet', () => { useSetup(old); })] : []), go, ...(server ? [friendBox()] : [])]);
      return;
    }
    const v = match.view(), my = v.actor === ME && !busy && v.winner === null;
    const tg = my && v.phase !== 'answer' ? E.targets(v, ME) : [], s = sel !== null && v.pieces[sel].alive ? v.pieces[sel] : null;
    if (!s) sel = null;
    draw(v.pieces, { targets: new Set(tg.map(p => p.id)) }); fleet(v);
    marks(my && s && v.phase === 'move' ? E.movesFor(v, s) : []);
    if (v.winner !== null) {
      const t = { forts: v.winner === 'draw' ? 'All four forts are gone.' : v.winner === ME ? 'Both enemy forts are destroyed.' : 'Both of your forts are destroyed.' }.forts;
      return status(v.winner === 'draw' ? 'It’s a draw' : v.winner === ME ? 'You win!' : `${cap(foe())} wins`, t + ' All pieces are now face up.' + friendNote(), again());
    }
    if (match.online && !match.up) return status('Reconnecting…', 'The connection dropped. Your game is safe on the server.');
    if (match.online && !match.info.friend && !my) return status('Friend’s turn', 'Your friend has left the page. The game waits until they open the link again.');
    const fleetLeft = o => E.TYPES.filter(t => E.isShip(t) || t === 'A').some(t => v.pieces.filter(p => p.o === o && !p.alive && p.t === t).length < E.COUNTS[t]) || v.pieces.some(p => p.o === o && p.alive && p.fly);
    if (!fleetLeft(ME) && !fleetLeft(1) && !busy) return status('Stalemate', 'Neither side has a ship or bomb left, so no more forts can be taken. Nobody wins this one.' + friendNote(), again());
    if (my && !fleetLeft(ME)) {
      const m = match; setTimeout(() => m === match && !busy && act({ k: 'end' }), 500);   // nothing can move, so pass for the player
      return status('Your turn', 'You have no ships left, so your turns are skipped.');
    }
    if (!my) return status(v.actor === ME ? 'Your turn' : match.online ? 'Friend’s turn' : 'Computer’s turn', '…');
    if (v.phase === 'answer') {
      const d = v.pieces[v.q.target], g = E.defGroup(v, d).slice(0, v.q.max);
      status('“Who are you?”', g.length > 1 ? `${cap(foe())} is asking one of your grouped ships. Choose how many ships to name. Only those are at stake.` : `${cap(foe())} is asking one of your pieces.`);
      if (!$('pop')) pop(d.x, d.y, 'Answer as:', g.map((_, i) => ({ t: d.t, label: cap(say(d.t, i + 1)), ids: g.slice(0, i + 1).map(p => p.id), go: () => act({ k: 'answer', n: i + 1 }) })));
      return;
    }
    if (v.phase === 'ask') return status('Ask or end turn', 'Click a flashing enemy piece to ask it, or end your turn.', [btn('End turn', () => act({ k: 'end' }), 'go')]);
    const acts = [btn('Skip turn', () => act({ k: 'end' }))];
    if (s && s.t === 'T') E.fireDirs(v, s).forEach(d => acts.unshift(btn('Fire ' + ['up', 'right', 'down', 'left'][d], () => act({ k: 'fire', id: s.id, dir: d }), 'fire')));
    if (s && s.t === 'A') acts.unshift(btn('Detonate', () => act({ k: 'bomb', id: s.id }), 'fire'));
    let text = tg.length ? 'Move a piece, or click a flashing enemy piece to ask it.' : 'Click one of your pieces, then a marked square.';
    if (s) { text = `${cap(NAME[s.t][0])}: ${TIP[s.t]}`; if (s.fly) text = 'This torpedo is running. It moves by itself.'; else if (s.t !== 'F' && !E.movesFor(v, s).length) text += ' It can’t move from here now.'; }
    status('Your turn', text, acts);
  }

  /* ---------- telling the story ---------- */
  function tell(e) {
    const mine = e.o === ME, who = mine ? '' : 'foe', dead = d => { const c = {}; d.forEach(p => { const k = p.o + p.t; c[k] = (c[k] || 0) + 1; }); const l = o => Object.keys(c).filter(k => +k[0] === o).map(k => `${c[k]} ${NAME[k.slice(1)][c[k] > 1 ? 1 : 0]}`).join(', '); return `You lost: ${l(0) || 'nothing'}. Enemy lost: ${l(1) || 'nothing'}.`; };
    if (e.e === 'ask') {
      const a = say(e.t, e.n), it = e.n > 1 ? 'them' : 'it';
      if (e.r === 'win') return note(mine ? (e.t === 'M' || e.t === 'T' ? `You cleared a ${NAME[e.t][0]}. You go again.` : `“${cap(a)}.” You destroyed ${it} and go again.`) : `The enemy asked and destroyed your ${NAME[e.t][e.n > 1 ? 1 : 0]}${e.n > 1 ? ` (${e.n})` : ''}, and goes again.`, who);
      if (e.r === 'equal') return note(`“${cap(a)}.” Equal strength, so both sides lose ${a}.`, who);
      if (e.r === 'lose') return note(mine ? `“${cap(a)}.” Too strong: you lost ${say(e.by.t, e.by.n)}.` : `Your ${a} held. The enemy lost ${say(e.by.t, e.by.n)}.`, who);
      if (e.r === 'mine') return note(mine ? `A ${NAME[e.t][0]}! It exploded and you lost ${say(e.by.t, 1)}.` : `Your ${NAME[e.t][0]} exploded and destroyed an enemy ${NAME[e.by.t][0]}.`, who);
    }
    if (e.e === 'boom') return note(`${e.o === ME ? 'Your' : 'The enemy’s'} atomic bomb exploded. ${dead(e.dead)}`, e.o === ME ? '' : 'foe');
    if (e.e === 'fire') return note(mine ? 'You fired a torpedo.' : 'The enemy fired a torpedo.', who);
    if (e.e === 'torphit') return note(`${mine ? 'Your' : 'The enemy’s'} torpedo hit ${e.dead[0].o === ME ? 'your' : 'an enemy'} ${NAME[e.dead[0].t][0]}.`, who);
    if (e.e === 'torpgone') return note(`${mine ? 'Your' : 'The enemy’s'} torpedo left the board.`, who);
    if (e.e === 'over') return note(e.winner === 'draw' ? 'The game is a draw.' : e.winner === ME ? 'You won the game.' : `${cap(foe())} won the game.`, 'sys');
  }
  async function onEvents(evs) {
    const m = match; if (!m) return; busy = true; closePop();
    for (const e of evs) {
      if (e.e === 'question') { if (e.o !== ME) { bubble('Who are you?', e.x, e.y, 700); await wait(700); } tell(e); continue; }
      if (e.e === 'ask') {
        if (e.o !== ME && e.n === 1 && !match.online) { bubble('Who are you?', e.x, e.y, 700); await wait(750); }
        bubble(cap(say(e.t, e.n)) + (e.t === 'A' || e.t === 'M' || e.t === 'T' ? '!' : ''), e.x, e.y, 1300); await wait(1000);
      }
      if (m !== match) return;
      if (e.e === 'move' || e.e === 'torprun') last = e.from;
      tell(e); 
      const v = match.view(); draw(v.pieces);
      marks();
      if (e.e === 'boom') { boom(e.x, e.y, 2); await wait(700); } else if (e.dead) { e.dead.forEach(d => boom(d.x, d.y, 0)); await wait(500); } else if (/torp|fire/.test(e.e)) await wait(600);
    }
    if (m !== match) return;
    busy = false; save();
    const v = match.view();
    if (v.winner === null && v.actor === ME && v.phase === 'ask' && !E.targets(v, ME).length) return setTimeout(() => m === match && !busy && act({ k: 'end' }), 200);
    refresh();
  }
  function act(a) {
    if (busy || match.view().actor !== ME || (match.online && !match.up)) return;
    sel = null; closePop();
    if (a.k === 'ask') { const d = match.view().pieces[a.target]; bubble('Who are you?', d.x, d.y, 850); }
    busy = true; marks(); $('acts').replaceChildren(); return match.send(a);
  }

  /* ---------- input ---------- */
  /* Setup: rows 0-3 are the tray, rows 8-11 are the player's own. */
  const placed = p => p.y >= 8, HOME = ['BB,BB,CR,CR,CR,CR,CR,CR,,DD,DD,DD,DD,DD,DD', 'FR,FR,FR,FR,FR,FR,,TB,TB,TB,TB,TB,TB', 'MS,MS,MS,MS,MS,MS,,SB,SB,SB,SB,SB,SB', 'F,F,,A,T,T,T,T,,M,M,M,M,M,M'].flatMap((r, y) => r.split(',').map((t, x) => ({ t, x, y }))).filter(c => c.t);
  const at2 = (x, y) => setup.find(p => p.x === x && p.y === y);
  const toTray = p => Object.assign(p, (({ x, y }) => ({ x, y }))(HOME.find(c => c.t === p.t && !at2(c.x, c.y))));
  function hints(left) {
    if ($('h1')) { $('h1').hidden = !left; return; }
    [['h1', 4, 'Tray: your pieces'], ['h2', 7, 'Place your fleet below']].forEach(([id, y, t]) => { const d = document.createElement('div'); d.id = id; d.className = 'hint'; d.textContent = t; d.style.top = (y + .28) * 100 / 12 + '%'; sea.append(d); });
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
    const v = match.view(); if (v.actor !== ME || v.winner !== null || v.phase === 'answer') return;
    closePop();
    const p = v.pieces.find(p => p.alive && p.x === x && p.y === y), s = sel !== null ? v.pieces[sel] : null;
    if (p && p.o !== ME) {
      const opts = E.askOptions(v, p); if (!opts.length) return;
      const go = id => act({ k: 'ask', id, target: p.id });
      if (opts.length === 1) return go(opts[0].id);                // only one ship can ask, so just ask
      return pop(x, y, p.t ? `Which ship asks this ${NAME[p.t][0]}?` : 'Which ship asks?', opts.map(o => {
        const q = v.pieces[o.id], side = q.y < p.y ? 'above' : q.y > p.y ? 'below' : q.x < p.x ? 'on the left' : 'on the right';
        return { t: o.t, label: `${cap(NAME[o.t][0])} ${side}${o.n > 1 ? `, in a group of ${o.n}` : ''}`, ids: E.defGroup(v, q).map(g => g.id), go: () => go(o.id) };
      }), true);
    }
    if (v.phase !== 'move') return;
    if (p) sel = p.id === sel && !drag ? null : p.id;
    else if (s && E.movesFor(v, s).some(c => c.x === x && c.y === y)) return act({ k: 'move', id: s.id, x, y });
    else sel = null;
    refresh();
  }
  const cell = e => { const r = sea.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / r.width * 15), y = Math.floor((e.clientY - r.top) / r.height * 12); return E.inside(x, y) ? { x, y } : null; };
  let down = null, before = null;
  addEventListener('pointermove', e => {                           // the picked-up piece follows the pointer
    if (!down || sel === null) return;
    const s = (mode === 'setup' ? setup : match.view().pieces).find(p => p.id === sel), el = els.get(sel);
    if (!el || s.x !== down.x || s.y !== down.y || s.o !== ME) return;
    const dx = e.clientX - down.px, dy = e.clientY - down.py;
    if (down.live || Math.hypot(dx, dy) > 5) { down.live = el; el.classList.add('drag'); el.style.transform = `translate(${dx}px,${dy}px)`; }
  });
  addEventListener('pointercancel', () => { if (down?.live) { down.live.classList.remove('drag'); down.live.style.transform = ''; } down = null; });
  sea.addEventListener('pointerdown', e => {
    if (e.target.closest('#pop') || e.button) return;
    const c = cell(e); if (!c) return;
    const had = cur; cur = null; down = { ...c, px: e.clientX, py: e.clientY }; if (had && !busy) refresh();
    if (mode === 'setup') { before = sel; const p = at2(c.x, c.y); if (p) { sel = p.id; refresh(); } }   // decided on release: click or drag
    else press(c.x, c.y);
  });
  addEventListener('pointerup', e => {
    const d = down; down = null; if (!d) return;
    const c = cell(e), same = c && c.x === d.x && c.y === d.y, el = d.live;
    if (el) { el.style.transform = ''; setTimeout(() => el.classList.remove('drag'), 30); }
    if (mode === 'setup') {
      if (same) { if (!el) setupClick(c.x, c.y, before); return; }
      const s = at2(d.x, d.y); if (s && c) drop(s, c.x, c.y, true);
      return;
    }
    if (!c || same || sel === null) return;
    const s = match.view().pieces.find(p => p.id === sel);
    if (s && s.x === d.x && s.y === d.y) press(c.x, c.y, true);     // dragged from one square to another
  });
  sea.addEventListener('keydown', e => {
    if (e.target !== sea) { if (e.key === 'Escape' && mode === 'play' && match.view().phase !== 'answer') { closePop(); sea.focus(); } return; }
    const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
    if (d) { e.preventDefault(); cur = cur ? { x: Math.max(0, Math.min(14, cur.x + d[0])), y: Math.max(0, Math.min(11, cur.y + d[1])) } : { x: 7, y: 8 }; if (!busy) refresh(); else marks(); }
    else if ((e.key === 'Enter' || e.key === ' ') && cur) { e.preventDefault(); press(cur.x, cur.y); }
    else if (e.key === 'Escape') { sel = null; if (!busy) refresh(); }
  });

  /* ---------- games ---------- */
  const useSetup = list => { sel = null; setup = list.map((p, i) => ({ id: i, o: ME, t: p.t, x: p.x, y: p.y })); els.forEach(e => e.remove()); els.clear(); save(); refresh(); };
  const newSetup = () => useSetup(HOME);
  function reset() {
    if (room) { room.close(true); room = null; history.replaceState(null, '', location.pathname); }
    if (match && !match.online) { match.off = true; match.keep(); }
    match = null; mode = 'setup'; busy = false; log = []; last = null; closePop(); sea.querySelectorAll('.say,.boom').forEach(b => b.remove()); showLog(); note('Place your fleet, then start the game.', 'sys'); newSetup(); }
  const clearBoard = () => { els.forEach(e => e.remove()); els.clear(); $('h1')?.remove(); $('h2')?.remove(); sel = null; };
  function begin(state, lv, rec) { clearBoard(); mode = 'play'; busy = false; match = new LocalMatch(state, lv, onEvents, rec); refresh(); match.run(); }
  function start() {
    if (!E.checkSetup(ME, setup)) return;
    const mine = setup.map(({ t, x, y }) => ({ t, x, y })), first = Math.random() < .5 ? 0 : 1;
    store.set('sb-setup', mine); log = []; last = null;
    note(first ? 'The computer won the toss and goes first.' : 'You won the toss and go first.', 'sys');
    const s = E.newGame(mine, AI.arrange(1, Math.random, [], level === 'easy' ? 0 : 1), first);
    begin(s, level, E.record(s, 'cpu', { level, model: model?.version || 0 })); save();
  }

  /* ---------- playing a friend ---------- */
  const foe = () => match?.online ? 'your friend' : 'the computer';
  const friendNote = () => match?.online ? match.info.friendReady ? ' Your friend is ready for another game.' : '' : '';
  const again = () => match.online ? [btn('Play again', () => { match = null; mode = 'setup'; busy = false; log = []; last = null; clearBoard(); newSetup(); }, 'go'), btn('Leave', reset)] : [btn('New game', reset, 'go')];
  function friendBox() {
    const d = document.createElement('form'); d.className = 'friend';
    d.innerHTML = '<strong>Play a friend</strong><button type="button" id="invite">Create invite link</button><span class="join"><input id="code" maxlength="5" placeholder="Room code" aria-label="Room code" autocomplete="off" autocapitalize="characters" spellcheck="false"><button>Join</button></span><small>Finished games are saved without names, and the computer trains on them.</small>';
    d.querySelector('#invite').onclick = async e => { e.target.disabled = true; try { const r = await fetch('api/room', { method: 'POST' }); enter((await r.json()).code); } catch { e.target.disabled = false; e.target.textContent = 'Try again'; } };
    d.onsubmit = e => { e.preventDefault(); const c = d.querySelector('#code').value.trim().toUpperCase(); if (/^[A-Z]{5}$/.test(c)) enter(c); };
    return d;
  }
  function enter(code) {
    if (!code) throw new Error('no room');
    if (room) room.close(true); if (match && !match.online) match.off = true;
    match = null; mode = 'setup'; busy = false; room = new OnlineMatch(code, onEvents); history.replaceState(null, '', '#' + code); refresh();
  }
  function roomGone(text) { const r = room; room = null; if (r) r.close(); history.replaceState(null, '', location.pathname); reset(); status('Room closed', text, [btn('OK', refresh, 'go')]); }
  function roomSetup(left, s, old) {
    const i = room.info, link = location.origin + '/#' + room.code, box = document.createElement('div'); box.className = 'friend';
    box.innerHTML = '<strong>Room <b id="roomCode"></b></strong>'; box.querySelector('b').textContent = room.code;
    if (!i.joined) { const c = btn('Copy invite link', async () => { try { await navigator.clipboard.writeText(link); c.textContent = 'Link copied'; } catch { c.textContent = link; } }); box.append(c); }
    const p = document.createElement('small'); p.id = 'friendState';
    p.textContent = !room.up ? 'Connecting…' : !i.joined ? 'Send the link, or tell your friend the code. You can place your fleet while you wait.' : !i.friend ? 'Your friend has left the page.' : i.friendReady ? 'Your friend is ready.' : 'Your friend is here and placing their fleet.'; box.append(p);
    if (i.ready) return status('Fleet ready', i.friend ? 'Waiting for your friend to finish placing their fleet.' : 'Waiting for your friend.', [btn('Change my fleet', () => room.push({ t: 'setup', list: null })), btn('Leave', reset), box]);
    const go = btn('I’m ready', () => { if (!E.checkSetup(ME, setup)) return; sel = null; const list = setup.map(({ t, x, y }) => ({ t, x, y })); store.set('sb-setup', list); room.push({ t: 'setup', list }); }, 'go'); go.disabled = left > 0 || !room.up;
    status(left ? `${left} piece${left > 1 ? 's' : ''} to place` : 'Fleet placed', s ? `${cap(NAME[s.t][0])}: ${TIP[s.t]}` : 'Place your fleet, then press “I’m ready”.',
      [...(left ? [btn(left < 51 ? 'Place the rest for me' : 'Place all for me', autoFill)] : []), ...(left < 51 ? [btn('Clear', newSetup)] : []), ...(old && left === 51 ? [btn('Use last fleet', () => useSetup(old))] : []), go, btn('Leave', reset), box]);
  }
  async function online(m, msg) {                                 // messages from the server, one at a time
    if (m !== room) return;
    if (msg.t === 'room') { const was = m.info; m.info = msg; if (mode === 'play' && was.friend && !msg.friend) note('Your friend left the page.', 'sys'); if (!busy) refresh(); }
    else if (msg.t === 'left') { note('Your friend left the room.', 'sys'); if (mode === 'play') { match = null; mode = 'setup'; busy = false; last = null; clearBoard(); closePop(); newSetup(); } }
    else if (msg.t === 'start') { m.v = msg.view; m.info.ready = m.info.friendReady = false; closePop(); clearBoard(); mode = 'play'; match = m; busy = false; last = null; log = []; note(msg.view.turn === ME ? 'You won the toss and go first.' : 'Your friend won the toss and goes first.', 'sys'); refresh(); }
    else if (msg.t === 'sync') { m.v = msg.view; busy = false; closePop(); if (mode !== 'play') { clearBoard(); mode = 'play'; match = m; note('You’re back in the game.', 'sys'); } refresh(); }
    else if (msg.t === 'events' && match === m) { m.v = msg.view; await onEvents(msg.ev); }
  }
  let sure = 0;
  $('bNew').onclick = () => {
    if (mode === 'play' && match.view().winner === null && Date.now() - sure > 4000) { sure = Date.now(); $('bNew').textContent = 'Abandon game?'; setTimeout(() => { $('bNew').textContent = 'New game'; }, 4000); return; }
    sure = 0; $('bNew').textContent = 'New game'; reset();
  };
  $('bRules').onclick = () => $('rules').showModal(); $('bClose').onclick = () => $('rules').close();
  $('rules').onclick = e => { if (e.target === $('rules')) $('rules').close(); };
  $('ranks').innerHTML = ['BB', 'CR', 'DD', 'FR', 'TB', 'MS', 'SB'].map(t => `<span class="t-${t}">${icon(t)}${E.RANK[t] + 1} ${cap(NAME[t][0])}</span>`).join('');

  function boot(d) {
    const g = d && d.mode ? d : store.get('sb-game');
    try {
      if (g && g.mode === 'play') { if (g.state.q?.ids) g.state.q.id = g.state.q.ids[0]; log = g.log || []; last = g.last; showLog(); return begin(g.state, g.level, g.rec); }
      if (g && g.v === 2 && TYPES.every(t => g.setup.filter(p => p.t === t).length === E.COUNTS[t])) { note('Place your fleet, then start the game.', 'sys'); return useSetup(g.setup); }
    } catch { }
    reset();
  }
  /* Is there a server behind this page? Then offer friend games and use the latest trained computer. */
  async function findServer() {
    if (!/^http/.test(location.protocol)) return;
    try { const r = await fetch('api/model'); if (!r.ok || !/json/.test(r.headers.get('content-type'))) return; const m = await r.json(); server = true; model = m && m.version ? m : null; } catch { return; }
    const code = location.hash.slice(1).toUpperCase();
    if (/^[A-Z]{5}$/.test(code)) enter(code); else if (mode === 'setup') refresh();
    addEventListener('hashchange', () => { const c = location.hash.slice(1).toUpperCase(); if (/^[A-Z]{5}$/.test(c) && c !== room?.code) enter(c); });
  }
  const hot = window.claude?.hot;
  hot?.snapshot?.(snapshot);
  if (hot?.ready) hot.ready(boot); else boot(hot?.data);
  findServer();
}
