/* Ask and Sink: rules engine. No DOM, no randomness except newGame().
   The same file can run in the browser (vs computer) and later on a server (two players):
   the server keeps `state`, sends each player only view(state, player), and accepts apply() actions.
   Player 0 sits at the bottom (rows 8-11), player 1 at the top (rows 0-3). */
(function (root) {
  const W = 15, H = 12, ZONE = 4;
  const COUNTS = { BB: 2, CR: 6, DD: 6, FR: 6, TB: 6, MS: 6, SB: 6, F: 2, A: 1, T: 4, M: 6 };
  const RANK = { BB: 6, CR: 5, DD: 4, FR: 3, TB: 2, MS: 1, SB: 0 };   // ships only
  const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const RULES = 2;                                                  // 2: a bomb also goes off when a torpedo or the other bomb hits it
  const isShip = t => t in RANK;
  /* Each rank is worth 1.6 of the one below. That single number gives every group rule on the page:
     2 beat 1 a rank higher, 3 beat 1 two ranks higher, 2 beat 3 a rank lower. */
  const strength = (t, n) => n * Math.pow(1.6, RANK[t]);
  const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const near = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;
  const homeRows = o => o === 0 ? [8, 9, 10, 11] : [0, 1, 2, 3];

  function grid(pieces) {
    const g = new Array(W * H).fill(null);
    for (const p of pieces) if (p.alive !== false) g[p.y * W + p.x] = p;
    return g;
  }

  /* 1 = attacker wins, 0 = equal, -1 = attacker loses */
  function compare(at, an, dt, dn) {
    if (at === 'SB' && dt === 'BB') return an >= dn ? 1 : -1;
    if (at === 'BB' && dt === 'SB') return dn >= an ? -1 : 1;
    if (at === dt && an === dn) return 0;
    return strength(at, an) > strength(dt, dn) ? 1 : -1;
  }

  function checkSetup(owner, list) {
    const n = {}, seen = new Set(), rows = homeRows(owner);
    for (const p of list) {
      if (!(p.t in COUNTS) || !Number.isInteger(p.x) || p.x < 0 || p.x >= W || !rows.includes(p.y)) return false;
      const k = p.y * W + p.x;
      if (seen.has(k)) return false;
      seen.add(k); n[p.t] = (n[p.t] || 0) + 1;
    }
    return Object.keys(COUNTS).every(t => n[t] === COUNTS[t]);
  }

  function newGame(setup0, setup1, first = 0, rnd = Math.random) {
    if (!checkSetup(0, setup0) || !checkSetup(1, setup1)) throw new Error('bad setup');
    const all = [...setup0.map(p => ({ ...p, o: 0 })), ...setup1.map(p => ({ ...p, o: 1 }))];
    for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
    return {                                                        // ids are shuffled so they give nothing away
      pieces: all.map((p, id) => ({ id, o: p.o, t: p.t, x: p.x, y: p.y, alive: true, moved: false, far: false, known: false, fly: null, beat: 0 })),
      turn: first, phase: 'move', q: null, winner: null, why: null, quiet: 0, n: 1, rules: RULES
    };
  }

  const side = (s, o) => s.pieces.filter(p => p.alive && p.o === o);

  function movesFor(s, p) {                                         // cells this piece may move to
    if (!p.alive || p.fly || p.t === 'F') return [];
    const g = grid(s.pieces), out = [], seen = new Set([p.y * W + p.x]);
    let edge = [[p.x, p.y]];
    const steps = p.t === 'TB' || p.t === 'SB' ? 2 : 1;
    for (let i = 0; i < steps; i++) {
      const next = [];
      for (const [x, y] of edge) for (const [dx, dy] of DIRS) {
        const a = x + dx, b = y + dy, k = b * W + a;
        if (!inside(a, b) || g[k] || seen.has(k)) continue;
        seen.add(k); next.push([a, b]); out.push({ x: a, y: b });
      }
      edge = next;
    }
    const boat = p.t === 'T' ? 'TB' : p.t === 'M' ? 'MS' : null;    // moves only from one of the 8 squares around a boat to another square around that same boat
    if (!boat) return out;
    const by = (q, c) => Math.max(Math.abs(q.x - c.x), Math.abs(q.y - c.y)) === 1;
    const boats = side(s, p.o).filter(q => q.t === boat && (s.old || by(q, p)));   // s.old: see redo()
    return out.filter(c => boats.some(q => by(q, c)));
  }

  function fireDirs(s, p) {                                         // directions a torpedo may be fired in
    if (!p.alive || p.t !== 'T' || p.fly) return [];
    const mine = side(s, p.o);
    if (!mine.some(q => q.t === 'TB' && near(q, p))) return [];
    return [0, 1, 2, 3].filter(d => {
      const x = p.x + DIRS[d][0], y = p.y + DIRS[d][1];
      return inside(x, y) && !mine.some(q => q.x === x && q.y === y);
    });
  }

  function defGroup(s, p) {                                         // the group (1-3) a ship belongs to
    const out = [p];
    for (let i = 0; i < out.length && out.length < 3; i++)
      for (const q of side(s, p.o)) if (out.length < 3 && q.t === p.t && !out.includes(q) && near(q, out[i])) out.push(q);
    return out;
  }

  /* Every way the owner of ship p can answer: sets of 1 to 3 ships that touch side to side and include p, smallest first. */
  function namings(s, p) {
    const out = [[p]], seen = new Set(), kin = side(s, p.o).filter(q => q.t === p.t && q !== p);
    for (let i = 0; i < out.length; i++) if (out[i].length < 3) for (const q of kin) {
      if (out[i].includes(q) || !out[i].some(r => near(q, r))) continue;
      const set = [...out[i], q], key = set.map(r => r.id).sort((a, b) => a - b).join();
      if (!seen.has(key)) { seen.add(key); out.push(set); }
    }
    return out;
  }

  /* The ships that can ask this target: [{id, t, n}]. One ship asks, and n is the size of the group backing it. */
  const askOptions = (s, target) => target.fly ? [] : side(s, 1 - target.o)
    .filter(p => isShip(p.t) && near(p, target)).map(p => ({ id: p.id, t: p.t, n: defGroup(s, p).length }));
  /* The answer to an open question when its owner has nothing to choose: a fort, mine, torpedo, bomb or a ship on its own. */
  const onlyAnswer = s => s.phase === 'answer' && s.winner === null && (!isShip(s.pieces[s.q.target].t) || defGroup(s, s.pieces[s.q.target]).length < 2) ? { k: 'answer', n: 1 } : null;
  /* who has to act now: normally the player on turn, but the other one while answering a question */
  const actor = s => s.phase === 'answer' ? 1 - s.turn : s.turn;
  const targets = (s, o) => side(s, 1 - o).filter(q => !q.fly && side(s, o).some(p => isShip(p.t) && near(p, q)));

  /* ---------- applying an action. Returns a list of events for the log and animations. ---------- */
  function apply(s, a) {
    if (s.winner !== null) throw new Error('game over');
    const me = s.turn, ev = [];
    const own = id => { const p = s.pieces[id]; if (!p || !p.alive || p.o !== me) throw new Error('not your piece'); return p; };
    const kill = p => { p.alive = false; p.known = true; s.quiet = 0; return { id: p.id, o: p.o, t: p.t, x: p.x, y: p.y }; };
    const blast = (c, asked, chain) => {
      const dead = s.pieces.filter(q => q.alive && Math.abs(q.x - c.x) < 3 && Math.abs(q.y - c.y) < 3).map(kill);
      ev.push({ e: 'boom', o: c.o, x: c.x, y: c.y, asked, dead, ...(chain ? { chain } : {}) });
      if (s.rules >= 2) for (const d of dead) if (d.t === 'A' && d.id !== c.id) blast(d, false, true);   // a bomb caught in the blast goes off too
    };
    const run = p => {
      const from = { x: p.x, y: p.y }, [dx, dy] = DIRS[p.fly - 1];
      for (let i = 0; i < 4; i++) {
        const x = p.x + dx, y = p.y + dy;
        if (!inside(x, y)) { kill(p); ev.push({ e: 'torpgone', id: p.id, o: p.o, from, x: p.x, y: p.y }); return; }
        const hit = s.pieces.find(q => q.alive && q.x === x && q.y === y);
        if (hit) { const h = kill(hit); kill(p); ev.push({ e: 'torphit', id: p.id, o: p.o, from, x, y, dead: [h] }); if (h.t === 'A' && s.rules >= 2) blast(h, false, true); return; }
        p.x = x; p.y = y;
      }
      ev.push({ e: 'torprun', id: p.id, o: p.o, from, x: p.x, y: p.y });
    };
    const judge = () => {
      if (s.winner !== null) return;
      const forts = [0, 1].map(o => side(s, o).filter(p => p.t === 'F').length);
      const end = (w, why) => { s.winner = w; s.why = why; ev.push({ e: 'over', winner: w, why }); };
      if (!forts[0] && !forts[1]) end('draw', 'forts');              // one blast can take the last forts of both sides
      else if (!forts[0] || !forts[1]) end(forts[0] ? 0 : 1, 'forts');
    };
    const pass = () => {
      judge(); if (s.winner !== null) return;
      s.turn = 1 - s.turn; s.phase = 'move'; s.n++; s.quiet++;
      for (const p of side(s, s.turn)) if (p.alive && p.fly) run(p);   // torpedoes that missed keep going
      judge();
    };
    if ((s.phase === 'answer') !== (a.k === 'answer')) throw new Error('waiting for an answer');
    if (a.k !== 'answer' && a.k !== 'ask' && a.k !== 'end' && s.phase !== 'move') throw new Error('already moved');

    if (a.k === 'move') {
      const p = own(a.id);
      if (!movesFor(s, p).some(c => c.x === a.x && c.y === a.y)) throw new Error('illegal move');
      const from = { x: p.x, y: p.y };
      if (Math.abs(p.x - a.x) + Math.abs(p.y - a.y) > 1) p.far = true;
      p.x = a.x; p.y = a.y; p.moved = true; s.phase = 'ask';
      ev.push({ e: 'move', id: p.id, o: me, from, x: p.x, y: p.y });
    } else if (a.k === 'fire') {
      const p = own(a.id);
      if (!fireDirs(s, p).includes(a.dir)) throw new Error('illegal shot');
      p.fly = a.dir + 1; p.known = true; p.moved = true; s.phase = 'ask';
      ev.push({ e: 'fire', id: p.id, o: me, x: p.x, y: p.y });
      run(p); judge();
    } else if (a.k === 'bomb') {
      const p = own(a.id);
      if (p.t !== 'A') throw new Error('not a bomb');
      s.phase = 'ask'; blast(p, false); judge();
    } else if (a.k === 'end') {
      pass();
    } else if (a.k === 'ask' || a.k === 'answer') {
      const ask = a.k === 'ask' ? a : s.q, p = own(ask.id), d = s.pieces[ask.target];
      if (!d || !d.alive || d.o === me || d.fly || !isShip(p.t) || !near(p, d)) throw new Error('illegal question');
      const g = defGroup(s, p);                                      // one ship asks, backed by its group
      const full = isShip(d.t) ? defGroup(s, d) : [d];
      if (a.k === 'ask' && (full.length > 1 || s.polite)) {                        // the owner chooses how to answer; in games between two people (`polite`) the server answers when there is nothing to choose, see onlyAnswer()
        s.phase = 'answer'; s.q = { id: p.id, target: d.id };
        ev.push({ e: 'question', o: me, x: d.x, y: d.y });
        return ev;
      }
      const n = a.k === 'answer' ? a.n : 1;
      if (!Number.isInteger(n) || n < 1 || n > full.length) throw new Error('illegal answer');
      let named = full.slice(0, n);
      if (a.with !== undefined) {                                    // the owner chose which ships
        named = isShip(d.t) && Array.isArray(a.with) && namings(s, d).find(l => l.length === n && a.with.length === n && l.every(q => a.with.includes(q.id)));
        if (!named) throw new Error('illegal answer');
      }
      s.q = null; s.phase = 'ask';
      const base = { e: 'ask', o: me, x: d.x, y: d.y, t: d.t, n, by: { t: p.t, n: 1 } };
      let won = false;
      if (d.t === 'A') { ev.push({ ...base, r: 'boom', dead: [], showBy: false }); blast(d, true); }
      else if ((d.t === 'M' || d.t === 'T') && p.t !== 'MS') ev.push({ ...base, r: 'mine', dead: [kill(d), kill(p)], showBy: true }); else if (!isShip(d.t)) { won = true; ev.push({ ...base, r: 'win', dead: [kill(d)], showBy: d.t !== 'F' }); }
      else {
        const dg = named, r = compare(p.t, g.length, d.t, n);   // only the ships named are at stake
        if (r > 0) {
          const cand = side(s, me).filter(p => near(p, d));          // what the other player can work out
          if (cand.length === 1 && d.t !== 'BB') cand[0].beat = Math.max(cand[0].beat, strength(d.t, n));
          won = true; ev.push({ ...base, r: 'win', dead: dg.map(kill), showBy: false });
        } else if (r === 0) ev.push({ ...base, r: 'equal', by: { t: p.t, n: g.length }, dead: [...dg.map(kill), ...g.map(kill)], showBy: true });
        else { dg.forEach(p => { p.known = true; }); ev.push({ ...base, r: 'lose', dead: [kill(p)], showBy: true }); }
      }
      judge();
      if (s.winner === null) { if (won) s.phase = 'move'; else pass(); }   // a successful question gives another turn
    } else throw new Error('unknown action');
    return ev;
  }

  /* What one player is allowed to see. */
  function view(s, o) {
    return {
      me: o, memory: !!s.memory, turn: s.turn, phase: s.phase, winner: s.winner, why: s.why, n: s.n, quiet: s.quiet,
      actor: actor(s), q: s.phase === 'answer' ? { target: s.q.target, max: actor(s) !== o ? null : isShip(s.pieces[s.q.target].t) ? defGroup(s, s.pieces[s.q.target]).length : 1 } : null,
      pieces: s.pieces.map(p => p.o === o || p.known || s.winner !== null ? { ...p } : { ...p, t: null })
    };
  }
  /* What a person sees. In a game played from memory nothing is remembered for them: living enemy pieces lie face down again
     after an answer, and nothing says what has moved or which of their own pieces the enemy has seen. */
  function shown(s, o) {
    const v = view(s, o); if (!s.memory || s.winner !== null) return v;
    v.pieces.forEach(p => { if (!p.alive || p.fly) return; p.known = false; if (p.o !== o) Object.assign(p, { t: null, moved: false, far: false, beat: 0 }); });
    return v;
  }
  /* Events one player is allowed to see: who asked stays secret when the asker wins. */
  const viewEvents = (ev, o) => ev.map(e => e.e === 'ask' && e.o !== o && !e.showBy ? { ...e, by: null } : e);

  /* The same view, events and actions seen from the other side of the board, so every player sits at the bottom. */
  const other = o => typeof o === 'number' ? 1 - o : o, spin = p => ({ ...p, x: W - 1 - p.x, y: H - 1 - p.y });
  const flipView = v => ({ ...v, me: 1 - v.me, turn: 1 - v.turn, actor: 1 - v.actor, winner: other(v.winner), pieces: v.pieces.map(p => ({ ...spin(p), o: 1 - p.o, fly: p.fly ? (p.fly + 1) % 4 + 1 : null })) });
  const flipEvents = ev => ev.map(e => {
    const r = 'x' in e ? spin(e) : { ...e };
    if ('o' in e) r.o = 1 - e.o; if ('winner' in e) r.winner = other(e.winner);
    if (e.from) r.from = spin(e.from); if (e.dead) r.dead = e.dead.map(d => ({ ...spin(d), o: 1 - d.o }));
    return r;
  });
  const flipAction = a => ({ ...('x' in a ? spin(a) : a), ...('dir' in a ? { dir: (a.dir + 2) % 4 } : {}) });
  /* No ships, bombs or running torpedoes on either side: nobody can take another fort. */
  const stuck = s => !s.pieces.some(p => p.alive && (isShip(p.t) || p.t === 'A' || p.fly));

  /* ---------- game records: the starting pieces and every action, enough to replay the game exactly ---------- */
  const record = (s, kind, extra) => ({ v: 1, rules: s.rules || 1, kind, ...extra, first: s.turn, init: s.pieces.map(p => [p.o, p.t, p.x, p.y]), acts: [], winner: null });
  function origin(rec) {                                            // the first position of a recorded game
    if (!rec || rec.v !== 1 || !Array.isArray(rec.init) || !Array.isArray(rec.acts) || rec.acts.length > 20000 || rec.init.length !== 102) throw new Error('bad record');
    const list = rec.init.map(([o, t, x, y]) => ({ o, t, x, y })), of = o => list.filter(p => p.o === o);
    const s = newGame(of(0), of(1), rec.first === 1 ? 1 : 0);
    s.pieces.forEach((p, id) => Object.assign(p, list[id])); s.rules = rec.rules || 1; if (rec.kind === 'pvp') s.polite = true; if (rec.memory) s.memory = true;
    return s;
  }
  /* Bring a game that was started under older rules up to date, and note it in its record so that it still replays. */
  function upgrade(s, rec) {
    if (!s || s.winner !== null || (s.rules || 1) >= RULES) return s;
    s.rules = RULES; if (rec) { s.polite = !!s.polite; rec.acts.push({ k: 'mode', polite: s.polite, rules: RULES }); }
    return s;
  }
  /* 'mode' is written into a record when a game moves between a friend and the computer, which changes who must answer, or gets newer rules. */
  const redo = (s, a) => { if (a.k === 'mode') { s.polite = !!a.polite; if (a.rules) s.rules = a.rules; return []; } s.old = true; try { return apply(s, a); } finally { delete s.old; } };
  /* s.old: until 31 December 2026 a mine or torpedo could also rejoin a boat from outside. Games recorded then must still replay. */
  function replay(rec, each, after) {
    const s = origin(rec);
    for (const a of rec.acts) { if (each) each(s, a); const ev = redo(s, a); if (after) after(s, a, ev); }
    if (s.winner !== rec.winner) throw new Error('wrong winner');
    return s;
  }
  /* Rebuild a game up to an action. `turns` lists where each turn began; `story` is what one player saw happen,
     `since` the part of it after the last move or question of their own. */
  function rebuild(rec, upto = rec.acts.length, seat = null) {
    const s = origin(rec), turns = [{ n: 1, at: 0 }], story = []; let since = [];
    rec.acts.forEach((a, i) => {
      if (i >= upto) return;
      const own = a.k !== 'mode' && a.k !== 'answer' && actor(s) === seat, ev = redo(s, a); if (own) since = []; else if (seat !== null) since.push(...viewEvents(ev, seat));
      if (seat !== null) story.push(...viewEvents(ev, seat).filter(e => e.e !== 'move' && e.e !== 'question' && e.e !== 'torprun'));
      if (s.n > turns[turns.length - 1].n) turns.push({ n: s.n, at: i + 1 });
    });
    return { state: s, turns, story: seat === 1 ? flipEvents(story) : story, since: seat === 1 ? flipEvents(since) : since };
  }
  const flipRecord = r => ({ ...r, first: 1 - r.first, winner: other(r.winner), init: r.init.map(([o, t, x, y]) => [1 - o, t, W - 1 - x, H - 1 - y]), acts: r.acts.map(flipAction) });

  const api = { W, H, ZONE, COUNTS, TYPES: Object.keys(COUNTS), RANK, DIRS, isShip, strength, compare, inside, near, homeRows, grid, checkSetup, newGame, side, movesFor, fireDirs, defGroup, namings, shown, actor, askOptions, targets, apply, view, viewEvents, flipView, flipEvents, flipAction, stuck, upgrade, onlyAnswer, record, replay, rebuild, flipRecord };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Engine = api;
})(typeof self !== 'undefined' ? self : this);
