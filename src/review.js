/* Finds mistakes the computer keeps making. Every saved game against the computer is replayed and each of the
   computer's decisions is checked, using only what the computer could know at that moment. Results are counted per
   version of the computer and level, so a report shows whether a change really cured a habit.
   The losses table is the open-ended part: it says how pieces were lost, whether or not a check below exists for it. */
const E = require('../public/engine.js');
const V = { BB: 10, CR: 7, DD: 5, FR: 3.6, TB: 3.4, MS: 3, SB: 3.6, F: 38, A: 7, T: 3, M: 2 };
const CHECKS = {
  hopeless: 'Asked a group it had already seen to be too strong',
  feeding: 'Lost a third ship (or more) to questions put to the same enemy piece',
  walked: 'Moved a piece within reach of a ship it knew was stronger, and lost it next turn',
  left: 'Left a piece beside a ship it knew was stronger, and lost it next turn',
  missed: 'Ended its turn without asking a ship it was certain to beat',
  mine: 'Lost a battleship or cruiser by asking a piece that had never moved, and it was a mine or torpedo',
  escort: 'Asked the piece beside a minesweeper or torpedo boat it had just identified or sunk, and it was a mine or torpedo',
  subs: 'Ran out of submarines while the player still had a battleship',
  fort: 'Lost a fort to a ship that had been close to it for two turns or more',
  strand: 'Moved a boat away and left its torpedo or mine stuck',
  friendly: 'Hit its own piece with a torpedo',
  wasted: 'Fired a torpedo that hit nothing',
  bomb: 'Set off its bomb and lost more than it destroyed',
  fuse: 'The player set off its bomb, and it lost more than it destroyed',
  runner: 'Sent its bomb forward alone, three turns in a row or more',
  bait: 'Asked a hidden piece that had just come up to its ship, and it was a torpedo or mine',
  crowd: 'Asked the bomb with three or more of its own other ships in the blast',
  shuffle: 'Moved a piece back to where it had just come from',
  skipped: 'Skipped its turn although it could have moved'
};
const LEVELS = ['easy', 'mid', 'hard'], dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const beside = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) < 2;

/* The group around d, counting only ships whose type the computer has seen. */
function seenGroup(s, d) {
  const g = [d];
  for (const q of g) for (const r of s.pieces) if (g.length < 3 && r.alive && r.known && r.o === d.o && r.t === d.t && !g.includes(r) && E.near(r, q)) g.push(r);
  return g.length;
}
const shot = s => s.pieces.filter(p => p.alive).map(p => [p.o, p.t, p.x, p.y, p.known ? 1 : 0, p.moved ? 1 : 0]);

/* Replays one game. Returns { ai, level, over, won, turns, found: [{id, n, at, from, note, board}], losses: {how: count} } */
function review(rec, me = 1) {
  const found = [], losses = {}, foe = 1 - me, killedBy = {}, load = {}, close = {}, trail = {}; let last = null, before = null, q0 = null, acted = false, reach = {}, turnEnd = null, n = 1, theirTurn = null, run = { id: -1, n: 0 }, came = {};
  const add = (id, s, at, from, note, board) => found.push({ id, n: s.n, at, from, note, board: board || shot(s) });
  const lose = (how, d) => { const k = how + '|' + d.t; losses[k] = (losses[k] || 0) + 1; };
  const xy = p => [p.x, p.y];
  const end = E.replay(rec, (s, a) => {
    before = null; theirTurn = s.turn === foe || a.k === 'end' ? shot(s) : null; if (a.k === 'mode') return;
    if (s.turn === me && s.phase !== 'answer') {
      const p = s.pieces[a.id];
      if (a.k === 'ask') {
        const d = s.pieces[a.target], n = E.defGroup(s, p).length; before = { t: p.t, n, moved: d.moved, known: d.known, board: shot(s), from: xy(p) };
        if (d.known && E.isShip(d.t) && E.compare(p.t, n, d.t, seenGroup(s, d)) < 0) add('hopeless', s, xy(d), xy(p), [p.t, n, d.t, seenGroup(s, d)]);
      } else if (a.k === 'move') {
        before = { board: shot(s), from: xy(p) }; const t = trail[a.id];
        if (t && t.x === a.x && t.y === a.y && s.n - t.n <= 6 && !t.dead) add('shuffle', s, [a.x, a.y], xy(p), [p.t]);
        trail[a.id] = { x: p.x, y: p.y, n: s.n, dead: false };
        /* a bomb on its own beyond the home rows, moving turn after turn, gives itself away */
        const deep = q => me ? q.y : E.H - 1 - q.y; run = p.t === 'A' && run.id === a.id ? { id: a.id, n: run.n + 1 } : { id: p.t === 'A' ? a.id : -1, n: 1 };
        if (p.t === 'A' && run.n === 3 && deep(a) > 3 && !s.pieces.some(q => q !== p && q.alive && q.o === me && q.moved && deep(q) >= deep(a) - 1 && Math.abs(q.x - a.x) < 6)) add('runner', s, [a.x, a.y], xy(p), []);
        const boat = p.t === 'TB' ? 'T' : p.t === 'MS' ? 'M' : null;
        if (boat) { const mine = E.side(s, me), q = mine.find(q => q.t === boat && !q.fly && beside(q, p) && !beside(q, a) && !mine.some(z => z !== p && z.t === p.t && beside(q, z))); if (q) add('strand', s, xy(q), xy(p), [q.t]); }
      } else if (a.k === 'end') {
        if (!acted && E.side(s, me).some(p => E.movesFor(s, p).length)) add('skipped', s, null, null, []);
        for (const d of E.side(s, foe)) if (d.known && E.isShip(d.t) && !d.fly) {
          const seen = seenGroup(s, d), o = E.askOptions(s, d).find(o => E.compare(o.t, o.n, d.t, Math.min(3, seen + 1)) > 0 && E.compare(o.t, o.n, d.t, 1) > 0);
          if (o) { add('missed', s, xy(d), xy(s.pieces[o.id]), [o.t, o.n, d.t, seen]); break; }
        }
      } else if (a.k === 'bomb') before = { board: shot(s), from: xy(p) };
      acted = a.k !== 'end' && (acted || a.k === 'move' || a.k === 'ask' || a.k === 'fire' || a.k === 'bomb');
      if (a.k === 'move') last = a.id; else if (a.k !== 'end') last = null;
    } else if (s.turn === foe && a.k === 'ask') { const p = s.pieces[a.id]; reach = { id: a.id, known: p.known, t: p.t, n: E.defGroup(s, p).length, board: shot(s), from: xy(p) }; }
  }, (s, a, evs) => {
    for (const e of evs) {
      const dead = e.dead || [], ours = dead.filter(d => d.o === me), theirs = dead.filter(d => d.o === foe);
      const left = (o, t) => s.pieces.some(p => p.alive && p.o === o && p.t === t), sub = ours.find(d => d.t === 'SB');
      if (sub && !left(me, 'SB') && left(foe, 'BB')) add('subs', s, xy(sub), null, []);
      if (dead.length) for (const k in trail) trail[k].dead = true;
      for (const d of theirs) if (d.t === 'MS' || d.t === 'TB') for (const p of s.pieces) if (p.o === foe && !p.known && p.id !== d.id && beside(p, d)) load[p.id] = d.t === 'MS' ? 'M' : 'T';   // stood beside a boat when it sank
      if (e.e === 'move' && e.o === foe) came[e.id] = s.pieces.some(q => q.alive && q.o === me && dist(q, e) < 3) ? n : 0;
      if (e.e === 'ask' && e.o === me) {
        for (const d of ours) lose(e.r === 'mine' ? 'its question hit a mine or torpedo' : e.r === 'equal' ? 'its question, equal strength' : 'its question, too weak', d);
        const q = s.pieces.find(p => p.x === e.x && p.y === e.y && (p.alive || theirs.some(d => d.id === p.id))), b = before || q0;
        if (e.r === 'lose' && q) { const k = killedBy[q.id] = (killedBy[q.id] || 0) + 1; if (k >= 3) add('feeding', s, [e.x, e.y], b && b.from, [ours[0].t, 1, e.t, e.n, k], b && b.board); }
        if (e.r === 'mine' && b && q && (load[q.id] === e.t || s.pieces.some(z => z.alive && z.known && z.o === foe && z.t === (e.t === 'M' ? 'MS' : 'TB') && beside(z, q)))) add('escort', s, [e.x, e.y], b.from, [ours[0].t, 1, e.t, 1], b.board);
        if (e.r === 'mine' && b && q && !b.known && came[q.id] && s.n - came[q.id] <= 3 && ours.some(d => V[d.t] >= 5)) add('bait', s, [e.x, e.y], b.from, [ours[0].t, 1, e.t, 1], b.board);
        if (e.r === 'mine' && b && !b.moved && ours.some(d => d.t === 'BB' || d.t === 'CR')) add('mine', s, [e.x, e.y], b.from, [ours[0].t, 1, e.t, 1], b.board);
      } else if (e.e === 'ask' && e.o === foe) {
        for (const d of ours) {
          lose(e.r === 'mine' ? 'the player asked its mine or torpedo' : e.r === 'equal' ? 'the player’s question, equal strength' : 'the player’s question', d);
          if (!E.isShip(d.t) || e.r !== 'win' || !turnEnd) continue;
          const was = turnEnd.pieces[d.id], by = turnEnd.pieces[reach.id];
          if (was && by && by.known && d.x === e.x && d.y === e.y) { if (turnEnd.last === d.id && dist(was, by) <= 2) add('walked', s, xy(d), reach.from, [reach.t, reach.n, d.t, ours.length], reach.board); else if (dist(was, by) === 1) add('left', s, xy(d), reach.from, [reach.t, reach.n, d.t, ours.length], reach.board); }
        }
        if (ours.some(d => d.t === 'F') && close[reach.id] >= 2) add('fort', s, [e.x, e.y], reach.from, [reach.t, reach.n, 'F', 1, close[reach.id]], reach.board);
      } else if (e.e === 'torphit') {
        for (const d of ours) lose(e.o === me ? 'its own torpedo' : 'the player’s torpedo', d);
        if (e.o === me && ours.length) add('friendly', s, [e.x, e.y], xy(e.from), [ours[0].t]);
      } else if (e.e === 'torpgone' && e.o === me) add('wasted', s, [e.x, e.y], xy(e.from), []);
      else if (e.e === 'boom') {
        for (const d of ours) if (d.t !== 'A') lose(e.o === me ? 'its own bomb' : 'the player’s bomb', d);
        if (e.o === foe && e.asked && before && ours.filter(d => E.isShip(d.t)).length > 3) add('crowd', s, [e.x, e.y], before.from, [ours.length], before.board);
        const sum = l => l.reduce((n, d) => n + V[d.t], 0);
        if (e.o === me && !e.asked && !e.chain && sum(ours) > sum(theirs)) add('bomb', s, [e.x, e.y], null, [Math.round(sum(ours)), Math.round(sum(theirs))], before && before.board);
        else if (e.o === me && (e.asked || e.chain) && theirTurn && sum(ours) > sum(theirs)) add('fuse', s, [e.x, e.y], null, [Math.round(sum(ours)), Math.round(sum(theirs))], theirTurn);
      }
    }
    if (a.k === 'ask' && s.phase === 'answer') q0 = before; else if (a.k === 'answer') q0 = null;
    if (s.n !== n) {                                       // a turn has just passed
      n = s.n; acted = false;
      if (s.turn === foe) {
        turnEnd = { last, pieces: s.pieces.map(p => p.alive ? { x: p.x, y: p.y, known: p.known } : null) }; last = null;
        const forts = E.side(s, me).filter(p => p.t === 'F');
        for (const p of E.side(s, foe)) if (E.isShip(p.t)) close[p.id] = forts.some(f => dist(f, p) <= 2) ? (close[p.id] || 0) + 1 : 0;
      }
    }
  });
  return { ai: Number.isInteger(rec.ai) && rec.ai > 0 && rec.ai < 1000 ? rec.ai : 1, level: LEVELS.includes(rec.level) ? rec.level : 'mid', over: end.winner !== null, won: end.winner === me, turns: end.n, found, losses };
}

/* ---------- running totals ---------- */
const KEEP = 4;                                             // examples per habit and version
function tally(book, r) {
  const b = book.sums[r.ai + '|' + r.level] ??= { games: 0, over: 0, won: 0, turns: 0, n: {}, in: {}, losses: {} };
  b.games++; b.turns += r.turns; if (r.over) b.over++; if (r.won) b.won++;
  for (const f of r.found) b.n[f.id] = (b.n[f.id] || 0) + 1;
  for (const id of new Set(r.found.map(f => f.id))) {
    b.in[id] = (b.in[id] || 0) + 1; const list = book.shots[r.ai + '|' + id] ??= [], f = r.found.find(f => f.id === id);   // one example per game
    list.push({ level: r.level, n: f.n, at: f.at, from: f.from, note: f.note, board: f.board }); if (list.length > KEEP) list.shift();
  }
  for (const k in r.losses) b.losses[k] = (b.losses[k] || 0) + r.losses[k];
  return book;
}
const VERSION = 5;                                          // raise when the checks change: all games are then looked at again
module.exports = { VERSION, review, tally, CHECKS, newBook: () => ({ v: VERSION, after: 0, bad: 0, sums: {}, shots: {} }) };
