// Every Russian text must belong to an English one that is really used, letter for letter, with the same {values}. Run: node test/text.js
const fs = require('fs'), R = f => fs.readFileSync(__dirname + '/../' + f, 'utf8'), as = require('assert');
global.Engine = require('../public/engine.js'); global.location = { pathname: '/ru' }; global.localStorage = { getItem: () => null, setItem() { } }; global.document = { documentElement: {} };
const Lang = new Function(R('public/text.js') + ';return Lang')(), src = (R('public/game.js') + R('public/index.html') + R('src/worker.js')).replace(/\\u2019/g, '’');
const built = /^(Fire (the torpedo )?(up|right|down|left)\??|It can’t move now\.|(The computer|Your friend) is asking|The computer|Your friend )/;   // put together in the code
let bad = [];
as.deepEqual(Object.keys(Lang.LISTS.uk), Object.keys(Lang.LISTS.ru));
for (const [l, other] of [['ru', /[іїєґ]/i], ['uk', /[ыэъё]/i]]) for (const [en, ru] of Object.entries(Lang.LISTS[l])) {
  if (other.test(ru)) bad.push('letters of the other language: ' + ru);
  if (!src.includes(en) && !built.test(en)) bad.push('not used: ' + en);
  if ((en.match(/\{\w+\}/g) || []).sort().join() !== (ru.match(/\{\w+\}/g) || []).sort().join()) bad.push('values differ: ' + en);
  if (/[a-z]{3}/i.test(ru.replace(/<\/?strong>|\{\w+\}|iPhone|iPad|Enter|\bN\b/g, ''))) bad.push('Latin letters: ' + ru);
}
for (const m of R('public/game.js').matchAll(/\b(?:T|btn|copier|pop|note|status)\('((?:[^'\\]|\\.)+)'/g)) if (!Lang.TEXT[m[1]] && m[1] !== 'Fire ') bad.push('no Russian: ' + m[1]);
const ru = Lang.to;   // grammar
for (const [a, b] of [[ru.say('SB', 1), 'одна подводная лодка'], [ru.say('TB', 3), 'три торпедных катера'], [ru.say('M', 1), 'мина'], [ru.whichAsks('SB'), 'Кто спросит эту подводную лодку?'], [ru.whichAsks('DD'), 'Кто спросит этот эсминец?'],
  [ru.tell({ e: 'boom', dead: [] }, true, '', o => o ? [['SB', 1], ['TB', 2], ['FR', 5]] : []), 'Ваша атомная бомба взорвалась. Ваши потери: нет. Потери противника: 1 подводная лодка, 2 торпедных катера, 5 сторожевиков.'],
  [ru.tell({ e: 'ask', r: 'lose', t: 'DD', n: 2, by: { t: 'SB', n: 1 } }, true), '«Два эсминца». Не берёт: вы потеряли одну подводную лодку.'], [ru.called('Ходит ваш друг', 'Катя'), 'Ходит Катя']]) if (a !== b) bad.push(a + ' ≠ ' + b);
Lang.set('uk'); const uk = Lang.to;
for (const [a, b] of [[uk.say('SB', 2), 'два підводні човни'], [uk.whichAsks('M'), 'Хто запитає цю міну?'], [uk.tell({ e: 'boom', dead: [] }, false, '', o => o ? [] : [['DD', 1], ['SB', 2], ['T', 1]]), 'Атомна бомба противника вибухнула. Ваші втрати: 1 есмінець, 2 підводні човни, 1 торпеда. Втрати противника: немає.'],
  [uk.tell({ e: 'torphit', dead: [{ o: 0, t: 'SB' }] }, false), 'Торпеда противника влучила у ваш підводний човен.'], [uk.called('Ходить ваш друг', 'Олена'), 'Ходить Олена']]) if (a !== b) bad.push(a + ' ≠ ' + b);
if (/[ыэъё]/i.test(Object.values(uk).join(''))) bad.push('Russian letters in the Ukrainian grammar');
if (bad.length) { console.log(bad.join('\n')); process.exit(1); } console.log('texts ok:', Object.keys(Lang.TEXT).length);
