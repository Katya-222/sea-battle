/* How one side plays, measured from recorded games. Used by the review page for people's games and by test/partner.js
   to check that the practice partner (src/partner.js) really plays like them. */
(function (root) {
  const E = typeof module !== 'undefined' && module.exports ? require('./engine.js') : root.Engine;
  const SHIPS = ['BB', 'CR', 'DD', 'FR', 'TB', 'MS', 'SB'], VAL = { BB: 10, CR: 7, DD: 5, FR: 3.6, TB: 3.4, MS: 3, SB: 3.6, F: 0, A: 7, T: 3, M: 2 };
  const near = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;
  function measure(recs, me = 0) {
    const n = {}, d = {}, hit = (k, yes, w = 1) => { d[k] = (d[k] || 0) + w; if (yes) n[k] = (n[k] || 0) + (yes === true ? w : yes); };
    for (const rec of recs) {
      const foe = 1 - me, up = me ? 1 : -1, home = me ? 0 : 11, depth = p => Math.abs(p.y - home); let lastTeam = null, run = 0, turnMoved = false, asked = false, turnStart = null, cur = -1, dangerBefore = null;
      const first = {}; let crossed = null, contact = null; const alive = (s, o) => s.pieces.filter(p => p.alive && p.o === o && E.isShip(p.t)), worth = (s, o) => alive(s, o).reduce((q, p) => q + VAL[p.t], 0);
      const marks = {};
      const s = E.replay(rec, (s, a) => {
        if (a.k === 'mode' || s.winner !== null) return;
        for (const m of [50, 100, 150, 200, 300]) if (s.n >= m && !marks[m]) { marks[m] = 1; hit('value left at turn ' + m, worth(s, me)); hit('enemy value left at turn ' + m, worth(s, foe)); }
        if (s.phase === 'answer') { if (s.turn === foe) { const q = s.pieces[s.q.target], w = [1, 2, 3].filter(i => i <= s.q.max); if (w.length > 1) hit('answers with the whole group', a.n === s.q.max); } return; }
        if (s.turn !== me) return;
        const p = s.pieces[a.id];
        if (s.n !== cur) { cur = s.n; turnMoved = false; asked = false; }
        if (a.k === 'move') {
          turnMoved = true; hit('moves: ' + p.t, true); for (const t of [...SHIPS, 'A', 'T', 'M']) if (t !== p.t) hit('moves: ' + t, false);
          const g = E.isShip(p.t) ? E.defGroup(s, p).map(q => q.id) : [p.id], team = lastTeam && lastTeam.some(i => g.includes(i) || (s.pieces[i].alive && s.pieces[i].t === p.t && Math.abs(s.pieces[i].x - p.x) + Math.abs(s.pieces[i].y - p.y) <= 3));
          hit('keeps moving the same team', !!team); lastTeam = g; if (E.isShip(p.t)) { hit('group size when moving', g.length); }
          const f = (a.y - p.y) * up; hit('moves forward', f > 0); hit('moves back', f < 0);
          const known = E.side(s, foe).filter(q => q.known && E.isShip(q.t)), ds = q => known.length ? Math.min(...known.map(k => Math.abs(k.x - q.x) + Math.abs(k.y - q.y))) : 99;
          const threat = q => E.isShip(p.t) && known.some(k => E.compare(k.t, E.defGroup(s, k).length, p.t, 1) > 0 && Math.abs(k.x - q.x) + Math.abs(k.y - q.y) <= 2);
          if (threat(p)) hit('steps out of reach when threatened', !threat(a)); else if (known.length) hit('steps into reach of a known stronger ship', threat(a));
          const hid = E.side(s, foe).filter(q => !q.known && !q.fly), close = q => hid.some(k => near(k, q));
          if (E.isShip(p.t) && close(a) && !close(p)) for (const t of SHIPS) hit('goes up to a hidden piece with: ' + t, t === p.t);
        }
        if (a.k === 'move' || a.k === 'end' || a.k === 'ask') {
          /* chances to ask: every hidden or known neighbour of an own ship at a moment when asking was allowed */
          if (a.k !== 'move') for (const u of E.side(s, foe)) if (!u.fly) {
            const o = E.askOptions(s, u); if (!o.length) continue; const best = o.slice().sort((x, y) => E.strength(y.t, y.n) - E.strength(x.t, x.n))[0], kind = u.known ? 'known' : u.moved ? 'hidden, has moved' : 'hidden, never moved';
            const did = a.k === 'ask' && a.target === u.id; if (a.k === 'ask' && !did) continue; hit('takes a chance to ask (' + kind + ')', did); if (!u.known) hit('takes a chance to ask with ' + best.t, did);
          }
        }
        if (a.k === 'ask') {
          asked = true; const u = s.pieces[a.target], g = E.defGroup(s, p).length; if (contact === null) contact = s.n;
          hit('asks per game', true, 0); n['asks per game'] = (n['asks per game'] || 0) + 1; hit('group size when asking', g); hit('asks: with ' + p.t, true); for (const t of SHIPS) if (t !== p.t) hit('asks: with ' + t, false);
          hit('asks a hidden piece', !u.known); if (!u.known) hit('hidden piece asked had moved', u.moved); hit('had moved up this turn', turnMoved);
          const r = E.isShip(u.t) ? E.compare(p.t, g, u.t, E.defGroup(s, u).length) : u.t === 'F' ? 1 : -1; hit('wins the question', r > 0); hit('question hits a mine or torpedo', u.t === 'M' || u.t === 'T');
        }
        if (a.k === 'end') hit('skips', !turnMoved && !asked);
        if (crossed === null && a.k === 'move' && Math.abs(a.y - home) >= 6) { crossed = s.n; }
      });
      hit('turns per game', s.n); hit('first crosses the middle at turn', crossed || s.n); hit('first question at turn', contact || s.n); d['asks per game'] = (d['asks per game'] || 0) + 1;
      const set = E.rebuild(rec, 0).state, mine = E.side(set, me);
      for (const p of mine) { const k = Math.min(3, depth(p)); hit('setup row of ' + p.t, k); }
      for (const p of mine) if (E.isShip(p.t)) hit('setup: group size', E.defGroup(set, p).length);
      for (const f of mine.filter(p => p.t === 'F')) { hit('setup: mines beside a fort', mine.filter(p => p.t === 'M' && near(p, f)).length); hit('setup: ships beside a fort', mine.filter(p => E.isShip(p.t) && near(p, f)).length); }
      hit('wins', s.winner === me);
    }
    const out = {}; for (const k of Object.keys(d).sort()) out[k] = { v: +((n[k] || 0) / d[k]).toFixed(3), n: Math.round(d[k]) }; return out;
  }
  const fleet = (rec, me = 0) => { const rows = [0, 1, 2, 3].map(() => Array(15).fill('.')), C = { BB: 'B', CR: 'C', DD: 'D', FR: 'F', TB: 't', MS: 'm', SB: 's', F: '#', A: 'A', T: 'T', M: 'M' }; rec.init.forEach(([o, t, x, y]) => { if (o === me) rows[me ? 3 - y : y - 8][x] = C[t]; }); return rows.map(r => r.join('')).join('/'); };
  const api = { measure, fleet };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Style = api;
})(typeof self !== 'undefined' ? self : this);
