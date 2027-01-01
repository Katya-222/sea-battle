// Every Russian text must belong to an English one that is really used, letter for letter, with the same {values}. Run: node test/text.js
const fs = require('fs'), R = f => fs.readFileSync(__dirname + '/../' + f, 'utf8'), as = require('assert');
global.Engine = require('../public/engine.js'); global.location = { pathname: '/ru' }; global.localStorage = { getItem: () => null, setItem() { } }; global.document = { documentElement: {} };
const Lang = new Function(R('public/text.js') + ';return Lang')(), src = (R('public/game.js') + R('public/index.html') + R('src/worker.js')).replace(/\\u2019/g, '’');
const built = /^(Fire (the torpedo )?(up|right|down|left)\??|It can’t move now\.|(The computer|Your friend) is asking|The computer|Your friend )/;   // put together in the code
let bad = [];
for (const [en, ru] of Object.entries(Lang.TEXT)) {
  if (!src.includes(en) && !built.test(en)) bad.push('not used: ' + en);
  if ((en.match(/\{\w+\}/g) || []).sort().join() !== (ru.match(/\{\w+\}/g) || []).sort().join()) bad.push('values differ: ' + en);
  if (/[a-z]{3}/i.test(ru.replace(/<\/?strong>|\{\w+\}|iPhone|iPad|Enter/g, ''))) bad.push('Latin letters: ' + ru);
}
for (const m of R('public/game.js').matchAll(/\b(?:T|btn|copier|pop|note|status)\('((?:[^'\\]|\\.)+)'/g)) if (!Lang.TEXT[m[1]] && m[1] !== 'Fire ') bad.push('no Russian: ' + m[1]);
const ru = Lang.to;   // grammar
for (const [a, b] of [[ru.say('SB', 1), 'одна подводная лодка'], [ru.say('TB', 3), 'три торпедных катера'], [ru.say('M', 1), 'мина'], [ru.whichAsks('SB'), 'Кто спросит эту подводную лодку?'], [ru.whichAsks('DD'), 'Кто спросит этот эсминец?'],
  [ru.tell({ e: 'boom', dead: [] }, true, '', o => o ? [['SB', 1], ['TB', 2], ['FR', 5]] : []), 'Ваша атомная бомба взорвалась. Ваши потери: нет. Потери противника: 1 подводная лодка, 2 торпедных катера, 5 сторожевиков.'],
  [ru.tell({ e: 'ask', r: 'lose', t: 'DD', n: 2, by: { t: 'SB', n: 1 } }, true), '«Два эсминца». Не берёт: вы потеряли одну подводную лодку.'], [ru.called('Ходит ваш друг', 'Катя'), 'Ходит Катя']]) if (a !== b) bad.push(a + ' ≠ ' + b);
if (bad.length) { console.log(bad.join('\n')); process.exit(1); } console.log('texts ok:', Object.keys(Lang.TEXT).length);
