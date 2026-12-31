/* node test/baseline.js [games]: how often each habit shows up when the computer plays itself. Rerun after raising VERSION in public/ai.js. */
const E = require('../public/engine.js'), A = require('../public/ai.js'), R = require('../src/review.js'), games = +process.argv[2] || 30, only = process.argv[3], out = {};
for (const level of only ? [only] : ['easy', 'mid', 'hard']) {
  const book = R.newBook();
  for (let g = 0; g < games; g++) {
    const s = E.newGame(A.arrange(0, Math.random, [], 1), A.arrange(1, Math.random, [], 1), g & 1), rec = E.record(s, 'cpu', { level, ai: A.VERSION }), ai = [A.create(level), A.create(level)];
    for (let k = 0; k < 1600 && s.winner === null && !E.stuck(s); k++) { const o = E.actor(s), a = ai[o].choose(E.view(s, o)); E.apply(s, a); rec.acts.push(a); }
    rec.winner = s.winner; if (s.winner !== null) R.tally(book, R.review(JSON.parse(JSON.stringify(rec))));
  }
  const b = Object.values(book.sums)[0], per = o => Object.fromEntries(Object.entries(o).map(([k, n]) => [k, +(n / b.games).toFixed(2)])), by = {};
  for (const k in b.losses) { const h = k.split('|')[0]; by[h] = (by[h] || 0) + b.losses[k]; }
  out[level] = { ai: A.VERSION, games: b.games, n: per(b.n), losses: per(by) };
}
console.log(JSON.stringify(out));
