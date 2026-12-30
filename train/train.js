/* Learns from the games people played, then makes the computer stronger. Run daily by .github/workflows/train.yml.
     1. Fetch every saved game and replay it. Games that don't replay exactly are ignored.
     2. Learn habits: where people put each piece, and which pieces they tend to move early.
     3. Evolve the strategy. Half the practice games start from positions out of people's real games,
        with extra weight on the ones where the computer lost. The others use people's real starting fleets.
     4. The new strategy replaces the current one only if it wins a separate match against it.
   Env: SITE (https://...), TRAIN_KEY, MINUTES (default 20), DRY=1 to skip saving. */
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const E = require('../public/engine.js'), A = require('../public/ai.js');

/* what evolution may change, with limits */
const RANGE = {
  pull: [.5, 12], danger: [.1, 5], min: [-.5, 3], tempo: [0, 5], info: [0, 3], know: [0, .5], stale: [0, .02], kin: [.05, 2], kv: [0, 1],
  g2: [.2, 1.3], g3: [.2, 1.4], soft: [.4, 4], rest: [0, 1.2], guard: [0, 9], fort: [10, 100], home: [0, 2.5], idle: [0, 4], shot: [-1, 3],
  shy: [-3, 3], via: [.3, 1.1], eager: [0, 5], lone: [-1, 3]
};
const pick = a => a[Math.floor(Math.random() * a.length)];

/* ---------- one practice game: score of `me` against `foe` ---------- */
function battle(me, foe, model, start, seat) {
  let s;
  if (start.state) s = structuredClone(start.state);
  else {
    const rows = o => A.arrange(o, Math.random, [], 1), sets = [rows(0), rows(1)];
    if (start.setup) sets[1 - seat] = start.setup.map(([t, x, y]) => seat ? { t, x: E.W - 1 - x, y: E.H - 1 - y } : { t, x, y });   // a person's fleet, for the opponent
    s = E.newGame(sets[0], sets[1], Math.random() < .5 ? 0 : 1);
  }
  s.polite = false;
  const ai = []; ai[seat] = A.create(me, Math.random, model); ai[1 - seat] = A.create(foe, Math.random, model);
  for (let k = 0; s.winner === null && k < 1600 && !E.stuck(s); k++) { const o = E.actor(s); E.apply(s, ai[o].choose(E.view(s, o))); }
  return s.winner === null || s.winner === 'draw' ? .5 : s.winner === seat ? 1 : 0;
}
if (!isMainThread) {
  const { model, starts } = workerData;
  parentPort.on('message', j => parentPort.postMessage({ i: j.i, r: battle(j.me, j.foe, model, j.start < 0 ? {} : starts[j.start], j.seat) }));
  return;
}

/* ---------- learning from the saved games ---------- */
function study(games) {
  const T = E.TYPES, place = {}, moved = [0, 1, 2, 3].map(() => ({})), starts = [], rep = { games: 0, ignored: 0, cpu: 0, cpuWins: 0, lostTo: {} };
  const hints = { F: [6, 1.5, .3, .1], M: [1.4, 1.2, .8, .5], T: [1, 1, 1, .7], A: [.8, 1, 1.2, .8] };
  for (const t of T) {                                    // begin with sensible guesses worth about 12 fleets
    const h = hints[t] || [1, 1, 1, 1], sum = h.reduce((a, b) => a + b); place[t] = h.map(x => x / sum * 12 * E.COUNTS[t]);
    moved.forEach((m, i) => { const q = t === 'F' ? 0 : t === 'M' ? .08 : t === 'T' ? .15 : [.25, .4, .55, .7][i]; m[t] = [q * 30, 30]; });
  }
  for (const text of games) {
    let rec; const shots = [];
    try {
      rec = JSON.parse(text); const people = rec.kind === 'pvp' ? [0, 1] : [0]; let next = 30 + Math.floor(Math.random() * 40); const seen = new Set();
      const lost = {}, end = E.replay(rec, (s, a) => {
        if (s.phase !== 'move') return;
        if (s.n >= next) { next += 50 + Math.floor(Math.random() * 40); shots.push(structuredClone(s)); }
        [30, 70, 125, 190].forEach((n, i) => { if (s.n >= n && !seen.has(i)) { seen.add(i); for (const p of s.pieces) if (p.alive && !p.known && people.includes(p.o)) (lost.m ||= []).push([i, p.t, p.moved]); } });
      });
      /* how the computer lost its pieces: what to look at when it keeps losing */
      if (rec.kind === 'cpu') {
        const s = E.newGame(rec.init.filter(p => !p[0]).map(([o, t, x, y]) => ({ t, x, y })), rec.init.filter(p => p[0]).map(([o, t, x, y]) => ({ t, x, y })), rec.first);
        s.pieces.forEach((p, i) => { const [o, t, x, y] = rec.init[i]; Object.assign(p, { o, t, x, y }); });
        for (const a of rec.acts) for (const e of E.apply(s, a)) for (const d of e.dead || []) if (d.o === 1) { const why = e.e === 'ask' ? (e.o === 1 ? 'its own question' : 'your question') : e.e === 'boom' ? 'atomic bomb' : 'torpedo'; rep.lostTo[why] = (rep.lostTo[why] || 0) + 1; }
        if (end.winner !== null) { rep.cpu++; if (end.winner === 1) rep.cpuWins++; }
      }
      rep.games++;
      for (const [i, t, m] of lost.m || []) { moved[i][t][1]++; if (m) moved[i][t][0]++; }
      for (const o of people) {
        const fleet = rec.init.filter(p => p[0] === o).map(([, t, x, y]) => o ? [t, E.W - 1 - x, E.H - 1 - y] : [t, x, y]);
        for (const [t, , y] of fleet) place[t][E.H - 1 - y]++;
        starts.push({ setup: fleet.map(([t, x, y]) => [t, E.W - 1 - x, E.H - 1 - y]) });     // stored as the top player's
      }
      const weight = rec.kind === 'cpu' && end.winner === 0 ? 3 : 1;
      for (const state of shots) for (let k = 0; k < weight; k++) starts.push({ state });
    } catch { rep.ignored++; }
  }
  for (const t of T) { const m = place[t].reduce((a, b) => a + b) / 4; place[t] = place[t].map(x => +(x / m).toFixed(3)); }
  return { place, moved: moved.map(m => Object.fromEntries(T.map(t => [t, +(t === 'F' ? 0 : m[t][0] / m[t][1]).toFixed(3)]))), starts: starts.slice(-1500), rep };
}

async function main() {
  const site = process.env.SITE?.replace(/\/$/, ''), key = { authorization: 'Bearer ' + process.env.TRAIN_KEY }, until = Date.now() + (Number(process.env.MINUTES) || 20) * 6e4;
  if (!site || !process.env.TRAIN_KEY) throw new Error('Set SITE and TRAIN_KEY');
  const get = async path => { const r = await fetch(site + path, { headers: key }); if (!r.ok) throw new Error(path + ' ' + r.status); return r.json(); };
  const old = await get('/api/model'), games = [];
  for (let after = 0; ;) { const page = await get('/api/games?after=' + after); if (!page.length) break; games.push(...page.map(g => g.game)); after = page.at(-1).id; }
  if (!games.length) return console.log('No games saved yet.');
  if (old.seen === games.length) return console.log('No new games since the last training.');
  const { place, moved, starts, rep } = study(games);
  console.log('Studied', rep, 'practice starts', starts.length);
  if (!rep.games) return console.log('No usable games.');
  const model = { place, moved }, styles = old.styles?.length ? old.styles : A.STYLES, full = s => ({ ...A.BASE, ...s }), champs = styles.map(full);

  const workers = Array.from({ length: require('os').availableParallelism() }, () => new Worker(__filename, { workerData: { model, starts } }));
  const run = jobs => new Promise((ok, bad) => {
    const out = []; let at = 0, open = jobs.length; if (!open) return ok(out);
    for (const w of workers) { w.removeAllListeners(); w.on('error', bad); const next = () => { if (at < jobs.length) { w.postMessage({ ...jobs[at], i: at }); at++; } }; w.on('message', m => { out[m.i] = m.r; if (--open === 0) ok(out); else next(); }); next(); }
  });
  /* every start is played twice with the seats swapped, so a lucky position helps nobody */
  const match = async (list, from, to) => {
    const jobs = [], who = [];
    for (const c of list) for (let i = from(c); i < to; i++) { const pair = i >> 1; c.plan[pair] ??= { foe: pick(champs), start: pair % 4 ? Math.floor(Math.random() * starts.length) : -1 }; jobs.push({ me: c.w, ...c.plan[pair], seat: i & 1 }); who.push(c); }
    (await run(jobs)).forEach((r, i) => { who[i].s += r; who[i].n++; });
  };
  const fresh = w => ({ w, s: 0, n: 0, plan: [] }), rate = c => c.s / c.n, safe = c => rate(c) - .6 * Math.sqrt(.25 / c.n);
  const child = (a, b) => { const w = { ...full({}) }; for (const k in RANGE) { const [lo, hi] = RANGE[k]; let v = Math.random() < .5 ? a[k] : b[k]; if (Math.random() < .3) v += (hi - lo) * .18 * (Math.random() + Math.random() - 1); w[k] = +Math.min(hi, Math.max(lo, v)).toFixed(4); } return w; };
  let pool = [...champs.map(fresh), ...Array.from({ length: 13 }, () => fresh(child(pick(champs), pick(champs))))], gen = 0;
  while (Date.now() < until - 6e4 * .35 * (Number(process.env.MINUTES) || 20)) {
    await match(pool, c => c.n, 12); pool.sort((a, b) => rate(b) - rate(a)); pool.length = Math.min(pool.length, 7);
    await match(pool, c => c.n, 40); pool.sort((a, b) => safe(b) - safe(a)); await match(pool.slice(0, 3), c => c.n, 40 + 40 * Math.min(5, ++gen)); pool.sort((a, b) => safe(b) - safe(a));
    console.log('round', gen, pool.slice(0, 3).map(c => `${(100 * rate(c)).toFixed(0)}% of ${c.n}`).join(', '));
    const top = pool.slice(0, 5); pool = [...top, ...Array.from({ length: 11 }, () => fresh(child(pick(top).w, pick(top).w)))];
  }
  /* the deciding match uses new games only, because the winner of a search always looks better than it is */
  const best = pool.filter(c => c.n >= 40).sort((a, b) => safe(b) - safe(a))[0], final = best && fresh(best.w);
  if (final) for (let n = 40; n <= 400 && (n <= 200 || Date.now() < until); n += 40) await match([final], c => c.n, n);
  const good = final && final.n >= 200 && rate(final) - 1.64 * Math.sqrt(.25 / final.n) > .5;
  console.log('final match', final ? `${(100 * rate(final)).toFixed(1)}% of ${final.n}` : 'not played', good ? 'ACCEPTED' : 'kept the current strategy');
  const lean = w => Object.fromEntries(Object.keys(RANGE).map(k => [k, w[k]]));
  const next = { version: (old.version || 0) + 1, seen: games.length, place, moved, styles: good ? [lean(final.w), ...styles.slice(0, 2)] : styles, report: { ...rep, finalMatch: final && { wins: +rate(final).toFixed(3), games: final.n, accepted: good } } };
  workers.forEach(w => w.terminate());
  if (process.env.DRY) return console.log(JSON.stringify(next));
  const r = await fetch(site + '/api/model', { method: 'POST', headers: key, body: JSON.stringify(next) }); if (!r.ok) throw new Error('save ' + r.status);
  console.log('Saved computer version', next.version);
}
main().catch(e => { console.error(e); process.exit(1); });
