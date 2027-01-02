/* Computer opponent. It is given only view(state, player): hidden enemy pieces have t === null,
   so it reasons from what a human in its seat would know. */
(function (root) {
  const E = typeof module !== 'undefined' && module.exports ? require('./engine.js') : root.Engine;
  const { W, H, COUNTS, DIRS, isShip, strength, compare } = E;
  const TYPES = Object.keys(COUNTS);
  const V = { BB: 10, CR: 7, DD: 5, FR: 3.6, TB: 3.4, MS: 3, SB: 3.6, F: 38, A: 7, T: 3, M: 2 };
  const BASE = {
    worlds: 48, replies: 12, wide: 40, noise: .1, askNoise: 0, forget: 0,     // effort and mistakes
    // strategy weights, found by playing thousands of games against earlier versions and against src/partner.js
    pull: 1.94, danger: 2.01, min: -0.443, tempo: 1.837, info: 1.586, know: 0.297, stale: 0.011, kin: 0.05, kv: 0.555, g2: 0.399, g3: 1.106, soft: 2,
    rest: 0.844, guard: 4.551, fort: 22.111, home: 0.946, idle: 1.577, shot: 1, shy: -0.574, via: 0.841, eager: 0.728, lone: -0.383, solo: 0.3, join: 0.205, gather: 3.46, buddy: 2.5, escort: 20, keep: 7, spent: 1.2, bold: .85, patient: 70, nerve: .5, wait: 0, hold: 0, line: 6, bb: 10, cr: 7, fuse: 1.5, cloak: 2, cast: 1.5, smell: 3, dread: 1, near: .25, leave: .02, bait: 10, meek: .2, hunter: .6, twice: 1, chain: .5      // solo, join, gather: working in groups, see `field` and `mates`; buddy, escort: mines beside their boats, see watch(); keep, spent: submarines, see `worth`; bold, patient, nerve: see danger() and `calm`
  };
  const VERSION = 9;                                     // raise by one whenever the computer's play changes: reports are kept per version
  const LEVELS = {
    easy: { ...BASE, worlds: 6, noise: 14, askNoise: 12, danger: 0, guard: 0, fuse: 0, cloak: 0, cast: 0, smell: 1, bait: 1, meek: 1, twice: 0, chain: 0 },
    mid: { ...BASE, worlds: 12, noise: 5, askNoise: 6, danger: .2, replies: 4, fuse: .5, cloak: .4, cast: .3, smell: 1.5, bait: 3, meek: .6, twice: .5 },
    hard: { ...BASE }
  };

  /* Different ways to play well. One is drawn for each game, so two games rarely feel the same. */
  const STYLES = [
    {},
    { pull: 3.689, danger: 3.3, min: -0.172, tempo: 1.39, info: 2.058, know: 0.255, kin: 0.126, kv: 0.42, g2: 0.44, g3: 0.863, rest: 0.656, guard: 5.84, fort: 10, home: 0.72, idle: 1.3, shot: 0.93, shy: .2, via: 0.89, eager: 1.09, lone: -0.377, solo: 1, join: 0, gather: 3 },
    { pull: 2.629, danger: 2.23, min: -0.072, tempo: 2.604, info: 1.56, know: 0.318, stale: 0.012, kin: 0.361, kv: 0.422, g2: 0.44, g3: 1.074, soft: 1.395, rest: 0.675, guard: 5.524, fort: 22.004, shot: 1.355, shy: 0.855, via: 0.783, eager: 0.49, lone: -1, solo: 0.248, join: 0.403, gather: 2.594 }
  ];
  /* What training on saved games may replace: { version, ai, styles, place, moved }. Styles only count for the version they were trained for. */
  const MOVED_AT = [40, 90, 160];                        // turn limits for the `moved` tables

  /* ---------- starting arrangement ---------- */
  /* `fixed` pieces stay where they are and the rest of the fleet is arranged around them. */
  function arrange(owner, rnd = Math.random, fixed = [], vary = 0) {
    const cells = new Array(60).fill(null), rest = [];  // depth 0 = back row, 3 = front row
    const locked = new Set(fixed.map(p => { const i = (owner === 0 ? H - 1 - p.y : p.y) * W + p.x; cells[i] = p.t; return i; }));
    for (const t of TYPES) for (let i = fixed.filter(p => p.t === t).length; i < COUNTS[t]; i++) rest.push(t);
    const free = cells.map((_, i) => i).filter(i => !locked.has(i));
    while (rest.length < free.length) rest.push(null);
    for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
    free.forEach((c, i) => { cells[c] = rest[i]; });
    const nb = i => { const x = i % W, d = Math.floor(i / W), r = []; if (x) r.push(i - 1); if (x < W - 1) r.push(i + 1); if (d) r.push(i - W); if (d < 3) r.push(i + W); return r; };
    const NB = cells.map((_, i) => nb(i));
    const taste = { BB: [0, 1.5, 1.5, .5], CR: [0, .5, 1, 1.5], DD: [0, .5, 1, 1], FR: [.4, .6, .8, .8], TB: [0, .8, 1, .4], MS: [.3, .5, .8, 1], SB: [0, .5, 1.2, 1.2], F: [12, 3, -4, -12], A: [-1, 1, 2, -1], T: [0, .8, 1, -.5], M: [1.4, 1.2, 0, -2], _: [-1.5, 0, 1, 1.6] };
    let cover = 2.2;                                     // how much mines like to sit beside forts
    if (vary) {                                          // change the plan from game to game
      for (const t in taste) taste[t] = taste[t].map(x => x + (rnd() + rnd() - 1) * 1.6 * vary);
      cover = [2.2, .6, -.8][Math.floor(rnd() * 3)];
      if (rnd() < .3) taste.F = [6, 5, -3, -12];
    }
    const score = () => {
      let s = 0; const forts = [];
      cells.forEach((t, i) => {
        const x = i % W, d = Math.floor(i / W), n = NB[i];
        s += taste[t || '_'][d];
        const has = q => n.filter(j => cells[j] === q).length;
        if (t === 'F') { forts.push(i); s += cover * has('M') + (n.some(j => isShip(cells[j])) ? 1 : 0) - 4 * n.filter(j => !cells[j]).length; }
        else if (t === 'T') s += has('TB') ? 4 : 0;
        else if (t === 'M') s += has('MS') ? 1 : 0;
        else if (t === 'A') cells.forEach((q, j) => { if (q === 'F' && Math.abs(j % W - x) < 3 && Math.abs(Math.floor(j / W) - d) < 3) s -= 6; });
        else if (t) s += Math.min(2, has(t)) * 0.7;
      });
      s += Math.min(6, Math.abs(forts[0] % W - forts[1] % W)) * 0.7;
      return s;
    };
    let best = score();
    for (let k = 0; k < 2600; k++) {
      const i = Math.floor(rnd() * 60), j = Math.floor(rnd() * 60);
      if (cells[i] === cells[j] || locked.has(i) || locked.has(j)) continue;
      [cells[i], cells[j]] = [cells[j], cells[i]];
      const s = score();
      if (s >= best) best = s; else [cells[i], cells[j]] = [cells[j], cells[i]];
    }
    const out = [];
    cells.forEach((t, i) => { if (t) { const d = Math.floor(i / W); out.push({ t, x: i % W, y: owner === 0 ? H - 1 - d : d }); } });
    return out;
  }

  /* ---------- what each hidden enemy piece might be ---------- */
  function beliefs(v, forget, stale = 0, model = null, hints = null) {
    const lazy = Math.exp(-stale * (v.n || 0));          // ships that never move become less and less likely
    const foe = 1 - v.me, pool = { ...COUNTS }, B = {}, un = [];
    for (const p of v.pieces) if (p.o === foe) {
      const seen = p.t && (!p.alive || p.fly || !forget.has(p.id));
      if (seen) { pool[p.t]--; if (p.alive) B[p.id] = { [p.t]: 1 }; } else un.push(p);
    }
    const depthW = { F: [6, 1.5, .3, .1], M: [1.4, 1.2, .8, .5], T: [1, 1, 1, .7], A: [.8, 1, 1.2, .8] };
    const place = model && model.place, seenMoved = model && model.moved && model.moved[MOVED_AT.filter(n => v.n > n).length];
    const rows = un.map(p => {
      const d = foe === 0 ? H - 1 - p.y : p.y, r = {};
      for (const t of TYPES) {
        let w = pool[t] > 0 ? 1 : 0;
        if (p.far && t !== 'TB' && t !== 'SB') w = 0;
        if (seenMoved) {                                 // habits learned from real games
          const m = seenMoved[t]; w *= p.moved ? m : (1 - m) * (place ? place[t][Math.min(3, d)] : 1);
        } else if (p.moved) { if (t === 'F') w = 0; else if (t === 'M') w *= .15; else if (t === 'T') w *= .3; }
        else if (depthW[t]) w *= depthW[t][Math.min(3, d)];
        else w *= lazy;
        if (p.beat) w *= isShip(t) ? (strength(t, 3) < p.beat ? 0 : strength(t, 1) <= p.beat ? .3 : 1) : 0;
        r[t] = w;
      }
      const h = hints && hints[p.id]; if (h) for (const t in h) r[t] *= h[t];      // see watch()
      return r;
    });
    for (let k = 0; k < 6; k++) {
      for (const t of TYPES) { let s = 0; rows.forEach(r => s += r[t]); if (s > 0) rows.forEach(r => r[t] *= Math.max(0, pool[t]) / s); }
      rows.forEach(r => { let s = 0; for (const t of TYPES) s += r[t]; if (s > 0) for (const t of TYPES) r[t] /= s; });
    }
    un.forEach((p, i) => { B[p.id] = rows[i]; });
    return B;
  }

  /* ---------- thinking ----------
     1. Work out how likely each hidden enemy piece is to be each type (beliefs).
     2. Deal those odds into many complete "possible enemy fleets" (worlds).
     3. Score every move by: the best question it allows, progress toward good targets,
        and the best reply the enemy would have in those worlds, given what the enemy knows about us. */
  const N = TYPES.length, SHIPS = 7, IDX = {}; TYPES.forEach((t, i) => { IDX[t] = i; });     // BB..SB = 0..6, then F A T M
  const [, , , , TB, MS, SB, F, A, T, M] = TYPES.map((_, i) => i);
  const VAL = TYPES.map(t => V[t]), CELLS = W * H;
  const NB = [], NB8 = [];
  for (let i = 0; i < CELLS; i++) {
    const x = i % W, y = (i - x) / W; NB.push([]); NB8.push([]);
    for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) if ((dx || dy) && E.inside(x + dx, y + dy)) { const k = (y + dy) * W + x + dx; NB8[i].push(k); if (!dx || !dy) NB[i].push(k); }
  }
  const CMP = new Int8Array(SHIPS * 4 * SHIPS * 4);
  for (let a = 0; a < SHIPS; a++) for (let n = 1; n < 4; n++) for (let d = 0; d < SHIPS; d++) for (let m = 1; m < 4; m++) CMP[((a * 4 + n) * SHIPS + d) * 4 + m] = compare(TYPES[a], n, TYPES[d], m);
  const cmp = (a, n, d, m) => CMP[((a * 4 + n) * SHIPS + d) * 4 + m];

  function create(level = 'hard', rnd = Math.random, model = null) {
    const styles = model && model.ai === VERSION && model.styles && model.styles.length ? model.styles : STYLES;
    const L = typeof level !== 'string' ? { ...BASE, ...level } : level !== 'hard' ? LEVELS[level] : { ...BASE, ...styles[Math.floor(rnd() * styles.length)], loose: .25 }, trail = [], forget = new Set(), judged = new Set();

    /* Mines travel with minesweepers and torpedoes with torpedo boats, and they can only move beside them. So:
       a hidden piece beside such a boat is suspect, also after the boat has been sunk, and
       a hidden piece that moved with nothing beside it that could be its boat is neither a mine nor a torpedo. */
    const seenAt = {}, widow = {}, loner = new Set(), trips = {}, mate = {}, steps = {}, sly = {}, dared = {};    // trips: how often two pieces moved and stayed side by side
    const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    function watch(v) {
      const foe = 1 - v.me, ring = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) === 1, LOAD = { MS: 'M', TB: 'T' };
      const them = v.pieces.filter(p => p.o === foe), was = p => seenAt[p.id] || p, boat = q => !q.t || q.t === 'MS' || q.t === 'TB', hints = {};
      for (const p of them) if (p.alive && !p.t && seenAt[p.id] && !loner.has(p.id)) {
        const a = was(p); if (a.x === p.x && a.y === p.y) continue;
        if (!them.some(q => q.id !== p.id && boat(q) && [was(q), q].some(c => ring(c, a)) && [was(q), q].some(c => ring(c, p)))) loner.add(p.id);
      }
      const live = them.filter(p => p.alive && seenAt[p.id]), moved = p => was(p).x !== p.x || was(p).y !== p.y;
      for (const p of live) if (moved(p)) for (const q of live) if (q !== p && ring(was(p), was(q)) && ring(p, q)) for (const k of [p.id + ' ' + q.id, q.id + ' ' + p.id]) trips[k] = (trips[k] || 0) + 1;
      const paired = (p, q) => (trips[p.id + ' ' + q.id] || 0) > 2 && p.moved && q.moved;
      for (const q of them) if (!q.alive && LOAD[q.t] && seenAt[q.id] && seenAt[q.id].alive) for (const p of them) if (p.alive && !p.t && (ring(was(p), was(q)) || ring(p, q))) { (widow[p.id] ??= new Set()).add(LOAD[q.t]); if (paired(p, q)) mate[p.id] = LOAD[q.t]; }
      for (const p of them) if (p.alive && !p.t) {
        const load = new Set(widow[p.id]); for (const q of them) if (q.alive && LOAD[q.t] && ring(p, q)) { load.add(LOAD[q.t]); if (paired(p, q)) mate[p.id] = LOAD[q.t]; }
        if (loner.has(p.id)) hints[p.id] = { M: 0, T: 0 }; else if (load.size) hints[p.id] = Object.fromEntries([...load].map(t => [t, L.buddy * (mate[p.id] === t ? L.escort : 1)]));   // travelled with its boat: the most suspicious of all
      }
      /* A hidden piece that keeps marching forward with nobody beside it may well be a bomb. */
      const depth = p => foe ? p.y : H - 1 - p.y, busy = p => (steps[p.id] || []).filter(n => n > v.n - 14).length;
      for (const p of live) if (moved(p)) (steps[p.id] ??= []).push(v.n);
      for (const p of them) if (p.alive && !p.t && !p.far && depth(p) > 3 && busy(p) > 2 && !them.some(q => q !== p && q.alive && dist(q, p) < 4 && busy(q))) (hints[p.id] ??= {}).A = L.smell;
      /* A hidden piece that comes up to a strong ship they have already seen is bait, a torpedo, a mine or the bomb, or else a
         ship that can take it: a submarine for a battleship, otherwise an equal or stronger one. A weaker ship would stay away. */
      for (const p of live) if (!p.t && moved(p)) {
        let top = 0, r = 9;
        for (const q of v.pieces) if (q.o === v.me && q.alive) { const d = dist(p, q); if (q.known && d < 3 && dist(was(p), q) > d && (q.t === 'BB' || q.t === 'CR' || q.t === 'DD')) { top = Math.max(top, d < 2 ? 1 : .6); r = Math.min(r, IDX[q.t]); } }
        if (top) { sly[p.id] = Math.max((sly[p.id] || 1) * .5, 1 + top * (L.bait - 1)); dared[p.id] = r; } else { delete sly[p.id]; delete dared[p.id]; }
      }
      for (const p of them) if (p.alive && !p.t && sly[p.id] > 1) { const h = hints[p.id] ??= {}; for (const t of ['T', 'M', 'A']) h[t] = (h[t] ?? 1) * sly[p.id]; }
      for (const p of them) if (p.alive && !p.t && p.id in dared) { const h = hints[p.id] ??= {}; if (!dared[p.id] && sly[p.id] > 1) h.SB = (h.SB ?? 1) * (1 + (sly[p.id] - 1) * L.hunter); for (let i = dared[p.id] + 1; i < SHIPS; i++) if (dared[p.id] || i !== SB) h[TYPES[i]] = (h[TYPES[i]] ?? 1) * L.meek; }      // a weaker ship would not have come this close
      for (const p of them) seenAt[p.id] = { x: p.x, y: p.y, alive: p.alive };
      return hints;
    }

    function choose(v, out = null) {
      const me = v.me, foe = 1 - me, s = { pieces: v.pieces }, hints = watch(v);
      for (const p of v.pieces) if (p.o === foe && p.known && p.alive && !judged.has(p.id)) { judged.add(p.id); if (rnd() < L.forget) forget.add(p.id); }
      const B = beliefs(v, forget, L.stale, model, hints);
      const mine = E.side(s, me), foes = E.side(s, foe);
      /* what the enemy can tell about our pieces */
      const mirror = beliefs({ me: foe, n: v.n, pieces: v.pieces.map(p => p.o === me && p.alive && !p.known ? { ...p, t: null } : p) }, new Set());
      const forts = o => COUNTS.F - v.pieces.filter(p => p.o === o && !p.alive && p.t === 'F').length;
      const fortVal = [0, 1].map(o => forts(o) < 2 ? L.fort * 3.5 : L.fort);
      /* Submarines are the only ships that beat battleships on their own: the fewer are left while the other side still has
         battleships, the more each one is worth, on both sides. Once the battleships are gone they are just the weakest ship. */
      const worth = [0, 1].map(o => {
        const w = VAL.slice(), gone = t => v.pieces.filter(p => !p.alive && p.t === t), big = COUNTS.BB - gone('BB').filter(p => p.o !== o).length, subs = COUNTS.SB - gone('SB').filter(p => p.o === o).length;
        w[SB] += big ? L.keep * Math.min(2, ((big + 1) / Math.max(1, subs)) ** 2) : -L.spent; if (o === me) { w[0] = L.bb; w[1] = L.cr; } return w;
      }), MV = worth[me], FV = worth[foe];
      const val = (t, o) => t === F ? fortVal[o] : worth[o][t];
      const grid = new Int16Array(CELLS).fill(-1), pos = {}, type = {};
      for (const p of v.pieces) if (p.alive) { const c = p.y * W + p.x; grid[c] = p.id; pos[p.id] = c; if (p.o === me) type[p.id] = IDX[p.t]; }
      const isFoe = v.pieces.map(p => p.o === foe);

      /* ---- worlds ---- */
      const known = [], hidden = [];
      for (const p of foes) { let k = null; for (const t in B[p.id]) if (B[p.id][t] > .999) k = t; (k ? known : hidden).push(k ? [p.id, IDX[k]] : p.id); }
      const pool = new Array(N).fill(0); for (const id of hidden) for (const t in B[id]) pool[IDX[t]] += B[id][t];
      const nWorlds = v.phase === 'ask' || v.phase === 'answer' ? 40 : L.worlds, worlds = [];
      for (let w = 0; w < nWorlds; w++) {
        const ty = new Int8Array(v.pieces.length).fill(-1), left = pool.map(Math.round);
        for (const [id, t] of known) ty[id] = t;
        const order = hidden.slice(); for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
        const we = new Array(N);
        for (const id of order) {
          let sum = 0; const b = B[id];
          for (let t = 0; t < N; t++) {
            let x = left[t] > 0 ? (b[TYPES[t]] || 0) * left[t] / Math.max(.5, pool[t]) : 0;
            if (x && t < SHIPS) for (const c of NB[pos[id]]) if (grid[c] >= 0 && ty[grid[c]] === t) { x *= 1.8; break; }   // people keep groups together
            we[t] = x; sum += x;
          }
          let r = rnd() * sum, t = 0; if (sum > 0) { while (t < N - 1 && (r -= we[t]) > 0) t++; } else { t = left.findIndex(n => n > 0); if (t < 0) t = SB; }
          ty[id] = t; left[t]--;
        }
        worlds.push(ty);
      }
      const seen = new Int8Array(v.pieces.length).fill(99); for (const [id, t] of known) seen[id] = t;     // enemy pieces we have identified
      const E1 = {}; for (const p of foes) { let e = 0; for (const t in B[p.id]) e += B[p.id][t] * val(IDX[t], foe); E1[p.id] = e; }

      /* size of the group around cell c for type t; typeAt gives the type of a piece id for that side */
      const buf = new Int16Array(3);
      function group(c, t, foeSide, ty, skip) {
        buf[0] = c; let n = 1;
        for (let i = 0; i < n && n < 3; i++) for (const k of NB[buf[i]]) {
          const id = grid[k]; if (id < 0 || k === skip || n > 2 || isFoe[id] !== foeSide || (foeSide ? ty[id] : type[id]) !== t) continue;
          if (k !== buf[0] && (n < 2 || k !== buf[1])) buf[n++] = k;   // buf[1] is left over from the last call until n is 2
        }
        return n;
      }
      const blastValue = c => {
        const x = c % W, y = (c - x) / W; let e = 0;
        for (let b = Math.max(0, y - 2); b <= Math.min(H - 1, y + 2); b++) for (let a = Math.max(0, x - 2); a <= Math.min(W - 1, x + 2); a++) { const id = grid[b * W + a]; if (id >= 0) e += isFoe[id] ? E1[id] : -val(type[id], me); }
        return e;
      };

      /* ---- value of asking: our ship of type t backed by a group of n asks piece u ---- */
      const evc = new Map();
      function askEV(t, n, u) {
        const key = (u * 8 + t) * 4 + n; let r = evc.get(key); if (r !== undefined) return r;
        r = 0;
        /* A piece we have already identified: there is nothing left to learn from it, its owner will use the whole group again,
           and if the ships we have seen are enough to beat us, asking is simply throwing a ship away. */
        const face = seen[u], sure = face < SHIPS ? group(pos[u], face, true, seen, -1) : 0;
        if (sure && cmp(t, n, face, sure) < 0) { evc.set(key, -99); return -99; }
        for (const ty of worlds) {
          const k = ty[u];
          if (k === M || k === T) r += t === MS ? FV[k] + L.tempo : FV[k] - MV[t];
          else if (k === A) r += blastValue(pos[u]);
          else if (k === F) r += fortVal[foe] + L.tempo;
          else {
            const m = group(pos[u], k, true, ty, -1); let lo = 1e9, sum = 0;
            for (let i = 1; i <= m; i++) { const q = cmp(t, n, k, i), x = q > 0 ? FV[k] * i + L.tempo : q === 0 ? FV[k] * i - MV[t] * n : -MV[t] + (sure ? 0 : L.info) + L.know * FV[k] * Math.max(0, i - sure); sum += x; if (x < lo) lo = x; }
            r += sure ? lo : .6 * lo + .4 * sum / m;     // they answer well more often than not
          }
        }
        r = r / worlds.length - (n < 2 && worlds[0][u] >= 0 && !v.pieces[u].t ? L.lone : 0); evc.set(key, r); return r;
      }
      const running = new Set(foes.filter(p => p.fly).map(p => p.id));
      function bestAsk() {
        let best = null;
        for (const p of mine) {
          const t = type[p.id]; if (t >= SHIPS) continue;
          const c = pos[p.id]; let n = 0;
          for (const k of NB[c]) { const u = grid[k]; if (u < 0 || !isFoe[u] || running.has(u)) continue; if (!n) n = group(c, t, false, null, -1); const e = askEV(t, n, u); if (!best || e > best.ev) best = { ev: e, id: p.id, u }; }
        }
        return best;
      }

      /* ---- how tempting one of our pieces looks to an enemy group ---- */
      const temptC = new Map();
      function tempt(t, n, id) {
        const key = (id * 8 + t) * 4 + n; let r = temptC.get(key); if (r !== undefined) return r;
        let e = 0; const b = mirror[id];
        for (const k in b) {
          const q = b[k], i = IDX[k]; if (q < 1e-3) continue;
          if (i === M || i === T) e += q * (t === MS ? MV[i] + 1.5 : MV[i] - FV[t]);
          else if (i === A) e -= q * 8; else if (i === F) e += q * fortVal[me];
          else { const x = m => { const z = cmp(t, n, i, m); return z > 0 ? MV[i] * m + L.eager : z === 0 ? MV[i] * m - FV[t] * n : -FV[t]; }; e += q * (.7 * x(1) + .3 * x(2)); }
        }
        r = 1 / (1 + Math.exp(-(e - L.shy) / 1.5)); temptC.set(key, r); return r;
      }
      /* what we lose if an enemy group (t, n) asks our piece id and we answer as well as we can */
      function lossTo(t, n, id, m) {
        const k = type[id];
        if (k === M || k === T) return t === MS ? MV[k] + 1 : MV[k] - FV[t];
        if (k === F) return fortVal[me]; if (k === A) return L.fuse ? -blastValue(pos[id]) : 4;
        let best = 1e9;
        for (let i = 1; i <= m; i++) { const z = cmp(t, n, k, i), x = z > 0 ? MV[k] * i + L.tempo : z === 0 ? MV[k] * i - FV[t] * n : -FV[t]; if (x < best) best = x; }
        return best;
      }

      if (v.phase === 'answer') {
        const id = v.q.target, k = type[id], c = pos[id]; let best = { sc: 1e9, n: 1 };
        for (let i = 1; i <= v.q.max; i++) {
          let sc = 0, w = 0;
          for (const ty of worlds) for (const nb of NB[c]) {
            const u = grid[nb]; if (u < 0 || !isFoe[u]) continue;
            const t = ty[u]; if (t >= SHIPS) continue;
            const n = group(nb, t, true, ty, -1), q = tempt(t, n, id) + .05, z = cmp(t, n, k, i);
            w += q; sc += q * (z > 0 ? MV[k] * i : z === 0 ? MV[k] * i - FV[t] * n : -FV[t] + .25 * i);
          }
          sc = (w ? sc / w : i) + (rnd() - .5) * L.askNoise;
          if (sc < best.sc) best = { sc, n: i };
        }
        return { k: 'answer', n: best.n };
      }
      const now = bestAsk(), askAct = b => ({ k: 'ask', id: b.id, target: b.u });

      if (out) out.worlds = worlds;
      if (out && v.phase === 'ask' && now) out.list = [{ sc: now.ev, a: askAct(now) }, { sc: L.min, a: { k: 'end' } }];
      if (v.phase === 'ask') return now && now.ev + (rnd() - .5) * L.askNoise > L.min ? askAct(now) : { k: 'end' };

      /* ---- the enemy's best reply ---- */
      const swift = new Set(foes.filter(p => !p.fly && (B[p.id].SB || 0) + (B[p.id].TB || 0) > .05).map(p => p.id));      // may be a submarine or torpedo boat, which move two squares
      const hot = new Uint8Array(CELLS);                 // squares an enemy piece could ask next turn
      for (const p of foes) { const c = pos[p.id]; for (const a of NB[c]) { hot[a] = 1; for (const b of NB[a]) { hot[b] = 1; if (L.twice && swift.has(p.id)) for (const d of NB[b]) hot[d] = 1; } } }
      const dw = worlds.slice(0, L.replies);
      /* whoever wins a question may go on: weaker ships standing beside the first one are lost with it */
      function next(t, n, id) {
        const at = pos[id]; let sum = 0;
        for (const k of NB[at]) { const u = grid[k]; if (u < 0 || isFoe[u] || type[u] >= SHIPS || type[u] === type[id]) continue; const g = group(k, type[u], false, null, -1); if (cmp(t, n, type[u], g) > 0) sum += MV[type[u]]; }
        return sum * L.chain;
      }
      function danger() {
        let total = 0; const front = [], chains = new Map();
        const loss = (t, n, id, m) => { const l = lossTo(t, n, id, m); if (l <= 0 || !L.chain || type[id] >= SHIPS) return l; const key = (id * 8 + t) * 4 + n; let c = chains.get(key); if (c === undefined) chains.set(key, c = next(t, n, id)); return l + c; };
        for (const p of mine) if (hot[pos[p.id]] && !p.fly) { const t = type[p.id]; front.push(p.id, pos[p.id], t < SHIPS ? group(pos[p.id], t, false, null, -1) : 1); }
        for (const ty of dw) {
          let top = 0, rest = 0;
          for (let i = 0; i < front.length; i += 3) {
            const id = front[i], m = front[i + 2]; let worst = -99;
            for (const c of NB[front[i + 1]]) {
              const u = grid[c];
              if (u >= 0) {
                if (!isFoe[u]) continue; const t = ty[u]; if (t >= SHIPS) continue;
                const n = group(c, t, true, ty, -1), l = loss(t, n, id, m), x = (l > 0 && seen[u] < SHIPS ? Math.max(L.bold, tempt(t, n, id)) : tempt(t, n, id)) * l; if (x > worst) worst = x;
              } else for (const d of NB[c]) {
                const q = grid[d];
                if (q < 0) {
                  if (L.twice) for (const e of NB[d]) {
                    const q = grid[e]; if (q < 0 || !isFoe[q] || e === c || !swift.has(q)) continue; const t = ty[q]; if (t !== SB && t !== TB) continue;
                    const n = group(c, t, true, ty, e), l = loss(t, n, id, m), x = L.twice * L.via * (l > 0 && seen[q] < SHIPS ? Math.max(L.bold, tempt(t, n, id)) : tempt(t, n, id)) * l; if (x > worst) worst = x;
                  }
                  continue;
                }
                if (!isFoe[q]) continue; const t = ty[q]; if (t >= SHIPS) continue;
                const n = group(c, t, true, ty, d), l = loss(t, n, id, m), x = L.via * (l > 0 && seen[q] < SHIPS ? Math.max(L.bold, tempt(t, n, id)) : tempt(t, n, id)) * l; if (x > worst) worst = x;
              }
            }
            if (worst === -99) continue;
            if (worst > top) { rest += top; top = worst; } else rest += worst > 0 ? worst : worst * .5;
          }
          total += top + rest * L.rest;
        }
        return total / dw.length;
      }

      /* ---- bombs ----
         Ours may be hit by a torpedo, and then it takes our own ships around it along: keep it out of the line of fire and away
         from good ships. A piece that marches forward alone and fast looks like a bomb, so weaker ships should go along with it, outside the blast.
         Theirs may go off beside our good ships: the more a hidden piece looks like a bomb, the more distance pays. */
      const deepIn = c => me ? (c - c % W) / W : H - 1 - (c - c % W) / W, bombs = mine.filter(p => p.t === 'A'), feared = foes.filter(p => (B[p.id].A || 0) > .015);
      const recent = id => trail.reduce((n, q, i) => n + (q.id === id && i >= trail.length - 7 ? 1 : 0), 0);
      const flat = (a, b) => Math.abs(a % W - b % W), company = b => mine.filter(q => q.t !== 'A' && q.moved && !q.fly && deepIn(pos[q.id]) >= deepIn(pos[b]) - 1 && flat(pos[q.id], pos[b]) < 6).length;
      const aimed = new Map(), callers = foes.filter(p => !p.fly && (p.t ? E.isShip(p.t) : p.moved));
      const aim = u => { let n = aimed.get(u); if (n === undefined) { n = 0; for (const ty of worlds) if (ty[u] === T && NB[pos[u]].some(k => grid[k] >= 0 && isFoe[grid[k]] && ty[grid[k]] === TB)) n++; n /= worlds.length; aimed.set(u, n); } return n; };
      function fuse() {
        let sum = 0;
        for (const b of bombs) {
          const c = pos[b.id], x = c % W, y = (c - x) / W, cost = -blastValue(c); if (cost <= 0) continue;
          let q = 0;
          for (const [dx, dy] of DIRS) for (let i = 1; i < 9 && E.inside(x + dx * i, y + dy * i); i++) { const u = grid[(y + dy * i) * W + x + dx * i]; if (u < 0) continue; if (isFoe[u]) q += aim(u) * (i < 5 ? 1 : .35); break; }
          const loud = recent(b.id); sum += cost * L.fuse * (Math.min(1, q) * Math.min(1, .3 + .2 * loud) + (deepIn(c) > 3 && loud ? .02 * loud : 0)
            + (deepIn(c) < 4 ? L.leave : 0) + L.near * .6 ** Math.max(0, callers.reduce((m, p) => Math.min(m, Math.abs(p.x - x) + Math.abs(p.y - y)), 99) - 2));   // a bomb still at home when the enemy arrives is the worst of all
        }
        for (const p of feared) { const e = blastValue(pos[p.id]); if (e < 0) sum -= e * B[p.id].A * L.dread; }
        return sum;
      }
      const fuse0 = L.fuse ? fuse() : 0;

      /* ---- where each type wants to go ---- */
      const myForts = mine.filter(p => p.t === 'F'), field = {}, kinds = [...new Set(mine.map(p => type[p.id]))].filter(t => t !== F && t !== M);
      kinds.forEach(t => { field[t] = [1, 2, 3].map(() => new Float64Array(CELLS)); });
      const size = {}; for (const p of mine) { const t = type[p.id]; if (t < SHIPS) size[t] = Math.max(size[t] || 1, group(pos[p.id], t, false, null, -1)); }
      for (const p of foes) {
        const u = p.id; if (p.fly) continue;
        let guard = 0; for (const f of myForts) { const d = Math.abs(f.x - p.x) + Math.abs(f.y - p.y); if (d < 7) guard = Math.max(guard, (7 - d) * L.guard); }
        const want = {}; let any = false;
        for (const t of kinds) {
          /* what a ship in a group of 1, 2 or 3 wants; a ship on its own feels only part of what its group could do */
          const e = [0, 0, 0]; if (t >= SHIPS) e.fill(t === A ? blastValue(pos[u]) * .5 : E1[u] - VAL[T]);
          else {
            const a1 = askEV(t, 1, u), a2 = size[t] > 1 ? askEV(t, 2, u) * L.g2 : 0, a3 = size[t] > 2 ? askEV(t, 3, u) * L.g3 : 0;
            e[0] = Math.max(a1, a2 * L.solo, a3 * L.solo); e[1] = Math.max(a1, a2, a3 * L.solo); e[2] = Math.max(a1, a2, a3);
            for (let n = 0; n < 3; n++) if (e[n] > 0) e[n] += guard;
          }
          want[t] = e; if (e[2] > .2) any = true;
        }
        if (!any) continue;
        const dist = new Float64Array(CELLS).fill(99), q = [pos[u]]; dist[pos[u]] = 0;
        for (let h = 0; h < q.length; h++) { const c = q[h]; for (const k of NB[c]) { const z = dist[c] + (grid[k] < 0 ? 1 : isFoe[grid[k]] ? 4 : 2); if (z < dist[k]) { dist[k] = z; q.push(k); } } }
        for (const t of kinds) for (let n = 0; n < 3; n++) if (want[t][n] > .2) { const f = field[t][n], e = want[t][n]; for (let k = 0; k < CELLS; k++) { const z = e * 1.6 / (dist[k] + L.soft); if (z > f[k]) f[k] = z; } }
      }

      /* ---- compare the moves ---- */
      const kin = (id, c) => { const t = type[id]; return t < SHIPS ? (group(c, t, false, null, -1) - 1) * L.kin * (L.kv + VAL[t] / 6) : 0; };
      /* ships of a kind draw together until they stand in threes */
      const mates = (id, t, c) => {
        if (!L.join || t >= SHIPS) return 0; const x = c % W, y = (c - x) / W; let best = 0, second = 0;
        for (const q of mine) if (q.id !== id && type[q.id] === t) { const r = 1 / (Math.max(0, Math.abs(q.x - x) + Math.abs(q.y - y) - 1) + L.gather); if (r > best) { second = best; best = r; } else if (r > second) second = r; }
        return (best + second) * L.gather * L.join * (L.kv + VAL[t] / 6);
      };
      /* the longer nothing is lost, the bolder it gets, so games don't stall */
      const calm = v.quiet > L.patient ? Math.max(.08, 1 - (v.quiet - L.patient) / 60) : 1, care = L.danger * Math.max(L.nerve, calm), pull = L.pull / Math.max(.3, calm);
      const base = care ? danger() : 0;
      let best = { sc: (now ? Math.max(0, now.ev) : 0) - L.idle / calm, a: now && now.ev > L.min ? askAct(now) : { k: 'end' } };
      const close = [best], consider = (sc, a, plan = 0) => { sc += (rnd() - .5) * L.noise; if (L.loose || out) close.push({ sc, a, plan }); if (sc > best.sc) best = { sc, a }; };
      const list = [];
      for (const p of mine) {
        const id = p.id, t = type[id], c0 = pos[id];
        if (t === F || p.fly) continue;
        const k0 = kin(id, c0), f = field[t] && field[t][t < SHIPS ? group(c0, t, false, null, -1) - 1 : 0], m0 = mates(id, t, c0);
        for (const c of E.movesFor(s, p)) {
          const c1 = c.y * W + c.x; let sc = f ? (f[c1] - f[c0]) * pull : -.8;
          grid[c0] = -1; grid[c1] = id; pos[id] = c1;
          sc += kin(id, c1) - k0 + mates(id, t, c1) - m0;
          const a = bestAsk(); if (a && a.ev > L.min) sc += a.ev;
          let plan = L.fuse ? fuse0 - fuse() : 0;
          if (t === A) { if (deepIn(c1) > 3) plan -= L.cloak * recent(id) / (1 + 2 * company(id)); }
          else if (t > 2 && t < SHIPS && deepIn(c1) > deepIn(c0)) for (const b of bombs) if (recent(b.id) && deepIn(pos[b.id]) > 2 && flat(pos[b.id], c1) < 6 && deepIn(c1) >= deepIn(pos[b.id]) - 1 && deepIn(c1) < deepIn(pos[b.id]) + 3 && company(b.id) < 3) { plan += L.cast * (p.known ? .3 : 1) * (flat(pos[b.id], c1) > 2 ? 1 : .2); break; }
          sc += plan;
          grid[c1] = -1; grid[c0] = id; pos[id] = c0;
          if (Math.abs(c.x - p.x) + Math.abs(c.y - p.y) > 1) sc -= .15;
          if (v.n < L.wait) { const d = y => me ? y : H - 1 - y; if (d(c.y) >= L.line && d(c.y) > d(p.y)) sc -= L.hold; }   // let the enemy come first
          if (!p.moved && p.y === (me ? 0 : H - 1)) sc -= L.home;   // keep the back row from giving the forts away
          for (const q of trail) if (q.id === id && q.x === c.x && q.y === c.y) sc -= 2.5;
          if (t === TB || t === MS) {                    // leaving a torpedo or mine without a boat strands it
            const by = (q, z) => Math.max(Math.abs(q.x - z.x), Math.abs(q.y - z.y)) < 2;
            for (const q of mine) if (q.t === (t === TB ? 'T' : 'M') && !q.fly && by(q, p) && !by(q, c) && !mine.some(z => z !== p && z.t === p.t && by(q, z))) sc -= t === TB ? .6 : .15;
          }
          list.push({ sc, plan, id, c0, c1, a: { k: 'move', id, x: c.x, y: c.y } });
        }
        if (t === T) for (const d of E.fireDirs(s, p)) for (let i = 1; i < 12; i++) {
          const x = p.x + DIRS[d][0] * i, y = p.y + DIRS[d][1] * i; if (!E.inside(x, y)) break;
          const h = grid[y * W + x]; if (h < 0) continue;
          if (isFoe[h]) consider((E1[h] + (B[h].A || 0) * blastValue(grid.indexOf(h)) - VAL[T]) * (i <= 4 ? 1 : .3) - L.shot, { k: 'fire', id, dir: d });
          break;
        }
        if (t === A) consider(blastValue(c0) - 6 + (now && now.ev > 0 ? -3 : 0), { k: 'bomb', id });
      }
      list.sort((a, b) => b.sc - a.sc);
      list.slice(0, L.wide).forEach(m => {
        let sc = m.sc;
        if (L.danger) { grid[m.c0] = -1; grid[m.c1] = m.id; pos[m.id] = m.c1; sc += (base - danger()) * care; grid[m.c1] = -1; grid[m.c0] = m.id; pos[m.id] = m.c0; }
        consider(sc, m.a, m.plan);
      });
      if (out) { out.list = close.sort((a, b) => b.sc - a.sc); return best.a; }
      if (L.loose && best.a.k === 'move') {              // equally good moves: pick any
        const near = close.filter(c => c.a.k === 'move' && c.sc > best.sc - L.loose); best = near[Math.floor(rnd() * near.length)];
      }
      note(v, best.a);
      return best.a;
    }
    function note(v, a) { if (a.k === 'move') { const p = v.pieces[a.id]; trail.push({ id: p.id, x: p.x, y: p.y }); if (trail.length > 10) trail.shift(); } }
    return { choose, note };
  }

  /* ---------- thinking ahead ----------
     Takes the most promising moves and plays each of them on for a few turns, against many enemy fleets that fit what is
     known, with a quick version of itself playing both sides. The move that turns out best on average is played. */
  /* A fast, simplified game: numbers in arrays, and a simple player for both sides that knows only what that side could
     know (types of hidden pieces only as odds). Torpedoes are not fired and bombs only go off when asked. */
  const SV = VAL.slice(); SV[F] = 38;
  const S = { t: new Int8Array(102), o: new Int8Array(102), c: new Int16Array(102), kn: new Uint8Array(102), mv: new Uint8Array(102), g: new Int16Array(CELLS), list: [new Int16Array(51), new Int16Array(51)], len: [0, 0], forts: [0, 0], N: 0,
    odds: [0, 1].map(() => new Float64Array(SHIPS * 3 * 3)) };
  const NB2 = NB.map((n, c) => { const r = new Set(); for (const a of n) for (const b of NB[a]) if (b !== c && !n.includes(b)) r.add(b); return [...r]; });
  const gb = new Int16Array(3);
  function sgroup(c, t, o, seenOnly) {                       // cells of the group end up in gb
    gb[0] = c; let n = 1;
    for (let i = 0; i < n && n < 3; i++) { const nb = NB[gb[i]]; for (let j = 0; j < nb.length && n < 3; j++) { const k = nb[j], id = S.g[k]; if (id < 0 || S.o[id] !== o || S.t[id] !== t || (seenOnly && !S.kn[id]) || k === gb[0] || (n > 1 && k === gb[1])) continue; gb[n++] = k; } }
    return n;
  }
  function load(pieces) {
    S.g.fill(-1); S.len[0] = S.len[1] = 0; S.forts[0] = S.forts[1] = 0; S.N = pieces.length;
    for (const p of pieces) { const id = p.id; S.o[id] = p.o; if (!p.alive || p.fly) { S.c[id] = -1; continue; } const c = p.y * W + p.x; S.t[id] = IDX[p.t]; S.c[id] = c; S.kn[id] = p.known ? 1 : 0; S.mv[id] = p.moved ? 1 : 0; S.g[c] = id; S.list[p.o][S.len[p.o]++] = id; if (S.t[id] === F) S.forts[p.o]++; }
    /* what a question to a hidden piece is worth: [0] it has moved, [1] it stands still, [2] it stands still in the back row */
    for (let o = 0; o < 2; o++) {
      const e = 1 - o, cnt = [new Float64Array(N), new Float64Array(N), new Float64Array(N)]; let any = [0, 0, 0];
      for (let i = 0; i < S.len[e]; i++) { const id = S.list[e][i]; if (S.kn[id]) continue; const y = (S.c[id] / W) | 0, k = S.mv[id] ? 0 : y === (e ? 0 : H - 1) ? 2 : 1; cnt[k][S.t[id]]++; any[k]++; }
      for (let k = 0; k < 3; k++) for (let t = 0; t < SHIPS; t++) for (let n = 1; n < 4; n++) {
        let r = 0; if (any[k]) for (let d = 0; d < N; d++) { const q = cnt[k][d]; if (!q) continue; let x;
          if (d === M || d === T) x = t === MS ? SV[d] + 1.4 : SV[d] - SV[t]; else if (d === F) x = 39; else if (d === A) x = -6;
          else { const one = m => { const z = cmp(t, n, d, m); return z > 0 ? SV[d] * m + 1.4 : z === 0 ? SV[d] * m - SV[t] * n : -SV[t] + 1; }; x = .55 * one(1) + .45 * Math.min(one(1), one(2)); }
          r += q * x; }
        S.odds[o][(k * SHIPS + t) * 3 + n - 1] = any[k] ? r / any[k] : 0;
      }
    }
  }
  function drop(id) { S.g[S.c[id]] = -1; S.c[id] = -1; S.kn[id] = 1; const o = S.o[id], l = S.list[o]; for (let i = 0; i < S.len[o]; i++) if (l[i] === id) { l[i] = l[--S.len[o]]; break; } if (S.t[id] === F) S.forts[o]--; }
  function sblast(c0) { const x0 = c0 % W, y0 = (c0 / W) | 0, more = []; for (let y = Math.max(0, y0 - 2); y <= Math.min(H - 1, y0 + 2); y++) for (let x = Math.max(0, x0 - 2); x <= Math.min(W - 1, x0 + 2); x++) { const id = S.g[y * W + x]; if (id < 0) continue; const c = S.c[id]; if (S.t[id] === A && c !== c0) more.push(c); drop(id); } for (const c of more) sblast(c); }
  function askWorth(o, t, n, u) {                             // for a ship of type t in a group of n
    const d = S.t[u];
    if (!S.kn[u]) { const e = 1 - o, y = (S.c[u] / W) | 0, k = S.mv[u] ? 0 : y === (e ? 0 : H - 1) ? 2 : 1; return S.odds[o][(k * SHIPS + t) * 3 + n - 1]; }
    if (d >= SHIPS) return d === F ? 39 : d === A ? -6 : t === MS ? SV[d] + 1.4 : SV[d] - SV[t];
    const m = sgroup(S.c[u], d, 1 - o, true), z = cmp(t, n, d, m); return z > 0 ? SV[d] + 1.4 : z === 0 ? SV[d] * m - SV[t] * n : -SV[t];
  }
  let bU = -1, bE = 0;
  function bestFor(id, c) {                                   // best question for piece id standing on c
    const o = S.o[id], t = S.t[id]; bU = -1; bE = .3; if (t >= SHIPS) return; let n = 0; const nb = NB[c];
    for (let j = 0; j < nb.length; j++) { const u = S.g[nb[j]]; if (u < 0 || S.o[u] === o) continue; if (!n) n = sgroup(c, t, o, false); const e = askWorth(o, t, n, u); if (e > bE) { bE = e; bU = u; } }
  }
  function threat(o, t, c) {                                  // an identified stronger ship could ask here next turn
    if (t >= SHIPS) return false; const e = 1 - o;
    for (let r = 0; r < 2; r++) { const l = r ? NB2[c] : NB[c]; for (let j = 0; j < l.length; j++) { const u = S.g[l[j]]; if (u >= 0 && S.o[u] === e && S.kn[u] && S.t[u] < SHIPS && cmp(S.t[u], 1, t, 1) > 0) return true; } }
    return false;
  }
  function question(id, u, rnd) {                             // returns true when the asker may go on
    const o = S.o[id], t = S.t[id], d = S.t[u];
    if (d === A) { sblast(S.c[u]); return false; }
    if ((d === M || d === T) && t !== MS) { drop(u); drop(id); return false; }
    if (d >= SHIPS) { drop(u); return true; }
    const n = sgroup(S.c[id], t, o, false), mine = [gb[0], gb[1], gb[2]], full = sgroup(S.c[u], d, 1 - o, false), m = full > 1 && rnd() < .2 ? 1 : full, z = cmp(t, n, d, m), theirs = [gb[0], gb[1], gb[2]];
    if (z >= 0) for (let i = 0; i < m; i++) drop(S.g[theirs[i]]); else for (let i = 0; i < m; i++) S.kn[S.g[theirs[i]]] = 1;
    if (z === 0) for (let i = 0; i < n; i++) drop(S.g[mine[i]]); if (z < 0) drop(id);
    return z > 0;
  }
  function sturn(o, rnd) {
    const up = o ? W : -W, l = S.list[o];
    for (let again = 0; again < 6; again++) {
      const len = S.len[o]; if (!len) return; let bs = .3, bid = -1, bc = -1, bu = -1;
      for (let i = 0; i < len; i++) { const id = l[i]; if (S.t[id] >= SHIPS) continue; bestFor(id, S.c[id]); if (bU >= 0 && bE > bs) { bs = bE; bid = id; bc = S.c[id]; bu = bU; } }
      for (let i = 0; i < 16; i++) {
        const id = l[(rnd() * len) | 0], t = S.t[id]; if (t === F || t === M || t === T) continue;
        const c0 = S.c[id], x = c0 % W, r = rnd(); let c = r < .5 ? c0 + up : r < .68 ? (x ? c0 - 1 : -1) : r < .86 ? (x < W - 1 ? c0 + 1 : -1) : c0 - up; if (c < 0 || c >= CELLS || S.g[c] >= 0) continue;
        S.g[c0] = -1; S.g[c] = id; bestFor(id, c); let sc = bU >= 0 ? bE : 0; const u = bU;
        sc += (threat(o, t, c0) ? SV[t] * .6 : 0) - (threat(o, t, c) ? SV[t] * .6 : 0) + (r < .5 ? .25 : 0) + rnd() * .3; S.g[c] = -1; S.g[c0] = id;
        if (sc > bs) { bs = sc; bid = id; bc = c; bu = u; }
      }
      if (bid < 0) return;
      if (bc !== S.c[bid]) { S.g[S.c[bid]] = -1; S.c[bid] = bc; S.g[bc] = bid; S.mv[bid] = 1; }
      if (bu < 0 || !question(bid, bu, rnd) || !S.forts[0] || !S.forts[1]) return;
    }
  }
  function sscore(o, known) { let e = !S.forts[1 - o] ? 100 : 0; if (!S.forts[o]) e -= 100; for (let q = 0; q < 2; q++) { const l = S.list[q], sg = q === o ? 1 : -1; for (let i = 0; i < S.len[q]; i++) { const id = l[i], t = S.t[id]; e += sg * SV[t] * (S.kn[id] && t < SHIPS ? 1 - known : 1); } } return e; }

  function deep(level = 'hard', rnd = Math.random, model = null, o = {}) {
    const D = { ms: 600, games: 1e9, wide: 8, turns: 16, prior: .5, known: .2, gap: 5, sure: 1, plan: .5, ...o }, me = create(level, rnd, model), clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    /* begin() returns the thinking as { step(ms), pick() }, so a page can do it in slices without freezing */
    function begin(v) {
      const out = {}, plain = me.choose(v, out), only = a => ({ done: true, step() { }, pick() { me.note(v, a); return a; } });
      if (v.phase === 'answer') return { done: true, step() { }, pick: () => plain };
      if (!out.list || out.list.length < 2) return only(plain);
      const c = out.list.filter(x => x.sc > out.list[0].sc - D.gap).slice(0, D.wide).map(x => ({ ...x, sum: 0, sq: 0, n: 0 }));
      if (c.length < 2) return only(c[0].a);
      const top = c[0].sc; let w = 0;
      return {
        done: false,
        step(ms, games = 1e9) {                               // every move is tried in the same possible world, so luck cancels out
          const t0 = clock(); let played = 0;
          while (played < games && clock() - t0 < ms) {
            const ty = out.worlds[w % out.worlds.length]; w++; let ref = 0;
            for (let i = 0; i < c.length; i++) {
              const x = c[i], s = { pieces: v.pieces.map(p => ({ ...p, t: p.t || TYPES[ty[p.id]] })), turn: v.turn, phase: v.phase, q: null, winner: null, why: null, quiet: v.quiet, n: v.n, rules: 2, polite: false };
              E.apply(s, x.a); if (s.phase === 'answer') E.apply(s, { k: 'answer', n: E.defGroup(s, s.pieces[s.q.target]).length });
              load(s.pieces);
              if (s.winner === null) { let turn = s.turn; if (turn === v.me) { if (s.phase === 'move') sturn(turn, rnd); turn = 1 - turn; } for (let k = 0; k < D.turns && S.forts[0] && S.forts[1]; k++) { sturn(turn, rnd); turn = 1 - turn; } }
              const r = sscore(v.me, D.known); if (!i) ref = r; const d = r - ref; x.sum += d; x.sq += d * d; x.n++; played++;
            }
          }
          return played;
        },
        pick() {                                              // the first choice is only given up for a move that is clearly better
          let best = c[0], bz = 0;
          for (const x of c.slice(1)) if (x.n > 7) { const m = x.sum / x.n, se = Math.sqrt(Math.max(1e-6, x.sq / x.n - m * m) / x.n), g = m - D.sure * se + D.prior * (x.sc - top) + D.plan * ((x.plan || 0) - (c[0].plan || 0)); if (g > bz) { bz = g; best = x; } }
          me.note(v, best.a); return best.a;
        }
      };
    }
    return {
      begin,
      choose(v) { const t = begin(v); if (!t.done) t.step(D.ms, D.games); return t.pick(); },
      async think(v, ms = D.ms) { const t = begin(v), end = clock() + ms; while (!t.done && clock() < end) { t.step(12); await new Promise(r => setTimeout(r, 0)); } return t.pick(); }
    };
  }

  const api = { deep, VERSION, arrange, create, beliefs, LEVELS, BASE, STYLES, MOVED_AT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.AI = api;
})(typeof self !== 'undefined' ? self : this);
