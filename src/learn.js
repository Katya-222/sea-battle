/* What the nightly training does, one small piece at a time (src/worker.js calls these).
     1. learn()    replays a saved game and notes where people put pieces, which ones they move, and positions worth practising.
     2. search     evolves the strategy: candidates play the current computer, and every third pair of games a partner that
                   fights with groups of three like many people do (src/partner.js); most start from real fleets and positions,
                   with extra weight on games the computer lost. The best ones have "children" with small changes.
     3. final      the best candidate plays a fresh match and replaces the current strategy only if it clearly wins. */
const E = require('../public/engine.js'), A = require('../public/ai.js'), P = require('./partner.js');

const RANGE = {
  pull: [.5, 12], danger: [.1, 5], min: [-.5, 3], tempo: [0, 5], info: [0, 3], know: [0, .5], stale: [0, .02], kin: [.05, 2], solo: [0, 1], join: [0, 2], gather: [1, 6], buddy: [1, 8], escort: [1, 40], keep: [0, 15], spent: [0, 3], bold: [0, 1], patient: [30, 120], nerve: [.08, 1], kv: [0, 1],
  g2: [.2, 1.3], g3: [.2, 1.4], soft: [.4, 4], rest: [0, 1.2], guard: [0, 9], fort: [10, 100], home: [0, 2.5], idle: [0, 4], shot: [-1, 3],
  shy: [-3, 3], via: [.3, 1.1], eager: [0, 5], lone: [-1, 3]
};
const T = E.TYPES, pick = a => a[Math.floor(Math.random() * a.length)], full = s => ({ ...A.BASE, ...s });

/* ---------- 1. habits ---------- */
function newStats() {                                     // begin with sensible guesses, worth about 12 fleets
  const hints = { F: [6, 1.5, .3, .1], M: [1.4, 1.2, .8, .5], T: [1, 1, 1, .7], A: [.8, 1, 1.2, .8] }, place = {}, moved = [{}, {}, {}, {}];
  for (const t of T) {
    const h = hints[t] || [1, 1, 1, 1], sum = h.reduce((a, b) => a + b); place[t] = h.map(x => x / sum * 12 * E.COUNTS[t]);
    moved.forEach((m, i) => { m[t] = [(t === 'F' ? 0 : t === 'M' ? .08 : t === 'T' ? .15 : [.25, .4, .55, .7][i]) * 30, 30]; });
  }
  return { v: 2, place, moved, games: 0, ignored: 0, cpu: 0, cpuWins: 0, lostTo: {} };
}
function learn(st, text) {                                // returns positions and fleets to practise from
  const starts = [], seenAt = [], shots = []; let rec, end;
  try {
    rec = JSON.parse(text); if (rec.winner === null) return []; const people = rec.kind === 'pvp' ? [0, 1] : [0], done = new Set(); let next = 30 + Math.floor(Math.random() * 40);
    end = E.replay(rec, s => {                            // a game that doesn't replay exactly throws, and is ignored
      if (s.phase !== 'move') return;
      if (s.n >= next && shots.length < 6) { next += 50 + Math.floor(Math.random() * 40); shots.push(JSON.stringify({ state: s })); }
      [30, 70, 125, 190].forEach((n, i) => { if (s.n >= n && !done.has(i)) { done.add(i); for (const p of s.pieces) if (p.alive && !p.known && people.includes(p.o)) seenAt.push([i, p.t, p.moved]); } });
    }, (s, a, ev) => { if (rec.kind === 'cpu') for (const e of ev) for (const d of e.dead || []) if (d.o === 1) shots.lost = (shots.lost || []).concat(e.e === 'ask' ? e.o === 1 ? 'its own question' : 'your question' : e.e === 'boom' ? 'atomic bomb' : 'torpedo'); });
    for (const o of people) {
      const fleet = rec.init.filter(p => p[0] === o).map(([, t, x, y]) => o ? [t, x, y] : [t, E.W - 1 - x, E.H - 1 - y]);   // as seen at the top
      for (const [t, , y] of fleet) st.place[t][y]++;
      starts.push(JSON.stringify({ setup: fleet }));
    }
  } catch { st.ignored++; return []; }
  st.games++; for (const why of shots.lost || []) st.lostTo[why] = (st.lostTo[why] || 0) + 1;
  if (rec.kind === 'cpu' && end.winner !== null) { st.cpu++; if (end.winner === 1) st.cpuWins++; }
  for (const [i, t, m] of seenAt) { st.moved[i][t][1]++; if (m) st.moved[i][t][0]++; }
  const copies = rec.kind === 'cpu' && end.winner === 0 ? 2 : 1;
  for (let i = 0; i < copies; i++) starts.push(...shots);
  return starts;
}
const tables = st => ({
  place: Object.fromEntries(T.map(t => { const m = st.place[t].reduce((a, b) => a + b) / 4; return [t, st.place[t].map(x => +(x / m).toFixed(3))]; })),
  moved: st.moved.map(m => Object.fromEntries(T.map(t => [t, +(t === 'F' ? 0 : m[t][0] / m[t][1]).toFixed(3)])))
});

/* ---------- one practice game: score of `me` against `foe`, and how many decisions it took ---------- */
function battle(me, foe, model, start, seat) {
  let s;
  if (start?.state) { s = structuredClone(start.state); s.rules = 2; }
  else {
    const sets = [A.arrange(0, Math.random, [], 1), A.arrange(1, Math.random, [], 1)]; if (foe === 'partner') sets[1 - seat] = P.fleet(1 - seat);
    if (start?.setup) sets[1 - seat] = start.setup.map(([t, x, y]) => seat ? { t, x: E.W - 1 - x, y: E.H - 1 - y } : { t, x, y });   // a person's fleet, for the opponent
    s = E.newGame(sets[0], sets[1], Math.random() < .5 ? 0 : 1);
  }
  s.polite = false;
  const ai = []; ai[seat] = A.create(me, Math.random, model); ai[1 - seat] = foe === 'partner' ? P.create() : A.create(foe, Math.random, model);
  let k = 0; for (; s.winner === null && k < 1600 && !E.stuck(s); k++) { const o = E.actor(s); E.apply(s, ai[o].choose(E.view(s, o))); }
  return { r: s.winner === null || s.winner === 'draw' ? .5 : s.winner === seat ? 1 : 0, k };
}

/* ---------- 2 and 3. the search, as plain data that can be saved between steps ---------- */
const fresh = w => ({ w, s: 0, n: 0, plan: [] }), rate = c => c.s / c.n, safe = c => rate(c) - .6 * Math.sqrt(.25 / c.n);
const child = (a, b) => { const w = full({}); for (const k in RANGE) { const [lo, hi] = RANGE[k]; let v = Math.random() < .5 ? a[k] : b[k]; if (Math.random() < .3) v += (hi - lo) * .18 * (Math.random() + Math.random() - 1); w[k] = +Math.min(hi, Math.max(lo, v)).toFixed(4); } return w; };
function newSearch(styles, rounds, last) {
  const champs = styles.map(full);
  return { champs, rounds, last, round: 1, stage: 'all', played: 0, pool: [...champs.map(fresh), ...Array.from({ length: 13 }, () => fresh(child(pick(champs), pick(champs))))] };
}
function nextGame(q, nStarts) {                           // { c, me, foe, start, seat }, or null when finished
  for (;;) {
    const list = q.stage === 'top' ? q.pool.slice(0, 3) : q.stage === 'final' ? [q.final] : q.pool;
    const target = q.stage === 'all' ? 12 : q.stage === 'half' ? 40 : q.stage === 'top' ? 40 + 40 * q.round : q.last;
    const c = list.find(c => c.n < target);
    if (c) {                                              // every start is played twice with the seats swapped, so luck helps nobody
      const pair = c.n >> 1; c.plan[pair] ??= { foe: q.stage !== 'final' && pair % 3 === 2 ? -1 : Math.floor(Math.random() * q.champs.length), start: nStarts && pair % 4 ? Math.floor(Math.random() * nStarts) : -1 };
      return { c, me: c.w, foe: q.champs[c.plan[pair].foe] || 'partner', start: c.plan[pair].start, seat: c.n & 1 };
    }
    if (q.stage === 'all') { q.pool.sort((a, b) => rate(b) - rate(a)); q.pool.length = 7; q.stage = 'half'; }
    else if (q.stage === 'half') { q.pool.sort((a, b) => safe(b) - safe(a)); q.stage = 'top'; }
    else if (q.stage === 'top') {
      q.pool.sort((a, b) => safe(b) - safe(a));
      if (q.round >= q.rounds) { q.final = fresh(q.pool[0].w); q.stage = 'final'; q.pool = []; }   // new games only: a search winner always looks better than it is
      else { const top = q.pool.slice(0, 5); q.pool = [...top, ...Array.from({ length: 11 }, () => fresh(child(pick(top).w, pick(top).w)))]; q.round++; q.stage = 'all'; }
    } else return null;
  }
}
const score = (q, job, r) => { job.c.s += r; job.c.n++; q.played++; };
const verdict = q => ({ wins: +rate(q.final).toFixed(3), games: q.final.n, accepted: rate(q.final) - 1.64 * Math.sqrt(.25 / q.final.n) > .5, style: Object.fromEntries(Object.keys(RANGE).map(k => [k, q.final.w[k]])) });
const total = q => { let n = 0; for (let r = 1; r <= q.rounds; r++) n += (r === 1 ? 16 * 12 : 11 * 12) + 7 * 28 + 3 * 40 * r; return n + q.last; };

module.exports = { AI: A.VERSION, newStats, learn, tables, battle, newSearch, nextGame, score, verdict, total, STYLES: A.STYLES };
