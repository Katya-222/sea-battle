/* Languages. English is written directly in the code and the page; its sentences are the keys of the Russian list below.
   Sentences about pieces need real grammar (cases, genders, plurals), so each language builds those itself: see EN and RU.
   T('text', { x }) gives a text in the chosen language. Terms follow the original Russian rules of the game. */
const Lang = (() => {
  const E = Engine, SHIP = E.isShip, cap = s => s[0].toUpperCase() + s.slice(1);

  /* ---------- English ---------- */
  const EN = (() => {
    const N = { BB: ['battleship', 'battleships'], CR: ['cruiser', 'cruisers'], DD: ['destroyer', 'destroyers'], FR: ['frigate', 'frigates'], TB: ['torpedo boat', 'torpedo boats'], MS: ['minesweeper', 'minesweepers'], SB: ['submarine', 'submarines'], F: ['fort', 'forts'], A: ['atomic bomb', 'atomic bombs'], T: ['torpedo', 'torpedoes'], M: ['mine', 'mines'] };
    const num = ['', 'one', 'two', 'three'], name = t => N[t][0];
    const say = (t, n) => SHIP(t) ? num[n] + ' ' + N[t][n > 1 ? 1 : 0] : (/^a/.test(name(t)) ? 'an ' : 'a ') + name(t);
    const list = l => l.map(([t, n]) => `${n} ${N[t][n > 1 ? 1 : 0]}`).join(', ') || 'nothing';
    return {
      name, say,
      tell(e, mine, foe, lost) {
        if (e.e === 'ask') {
          const a = say(e.t, e.n);
          if (e.r === 'win') return mine ? (e.t === 'M' || e.t === 'T' ? `You cleared a ${name(e.t)}. You go again.` : `“${cap(a)}.” You destroyed ${e.n > 1 ? 'them' : 'it'} and go again.`) : `The enemy asked and destroyed your ${N[e.t][e.n > 1 ? 1 : 0]}${e.n > 1 ? ` (${e.n})` : ''}, and goes again.`;
          if (e.r === 'equal') return `“${cap(a)}.” Equal strength, so both sides lose ${a}.`;
          if (e.r === 'lose') return mine ? `“${cap(a)}.” Too strong: you lost ${say(e.by.t, e.by.n)}.` : `Your ${a} held. The enemy lost ${say(e.by.t, e.by.n)}.`;
          if (e.r === 'mine') return mine ? `A ${name(e.t)}! It exploded and you lost ${say(e.by.t, 1)}.` : `Your ${name(e.t)} exploded and destroyed an enemy ${name(e.by.t)}.`;
        }
        if (e.e === 'boom') return `${e.chain ? 'That set off ' + (mine ? 'your' : 'the enemy’s') + ' atomic bomb too' : (mine ? 'Your' : 'The enemy’s') + ' atomic bomb exploded'}. You lost: ${list(lost(0))}. Enemy lost: ${list(lost(1))}.`;
        if (e.e === 'fire') return mine ? 'You fired a torpedo.' : 'The enemy fired a torpedo.';
        if (e.e === 'torphit') return `${mine ? 'Your' : 'The enemy’s'} torpedo hit ${e.dead[0].o === 0 ? 'your' : 'an enemy'} ${name(e.dead[0].t)}.`;
        if (e.e === 'torpgone') return `${mine ? 'Your' : 'The enemy’s'} torpedo left the board.`;
        if (e.e === 'over') return e.winner === 'draw' ? 'The game is a draw.' : e.winner === 0 ? 'You won the game.' : `${cap(foe)} won the game.`;
      },
      toPlace: n => `${n} piece${n > 1 ? 's' : ''} to place`,
      answering: (t, n) => `Click a flashing ship to put it at stake too. You are answering as ${say(t, n)}.`,
      whichAsks: t => t ? `Which ship asks this ${name(t)}?` : 'Which ship asks?',
      asker: (t, side, n) => `${cap(name(t))} ${['above', 'below', 'on the left', 'on the right'][side]}${n > 1 ? `, in a group of ${n}` : ''}`,
      called: (t, n) => t.replace(/\b[Yy]our friend\b|\bFriend(?=’s turn)/g, () => n),
      turnOf: n => (n || 'Friend') + '’s turn', wonBy: n => (n || 'Your friend') + ' won',
      ago: m => m < 2 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + (m < 2160 ? ' day ago' : ' days ago'),
      room: (n, code, turn, ago) => `${n ? n + ', room' : 'Room'} ${code}, ${turn ? `turn ${turn}, ` : ''}${ago}`
    };
  })();

  /* ---------- Russian ---------- */
  const RU = (() => {
    /* one, 2 to 4, five or more, accusative of one; f: feminine */
    const N = {
      BB: ['линкор', 'линкора', 'линкоров'], CR: ['крейсер', 'крейсера', 'крейсеров'], DD: ['эсминец', 'эсминца', 'эсминцев'], FR: ['сторожевик', 'сторожевика', 'сторожевиков'], TB: ['торпедный катер', 'торпедных катера', 'торпедных катеров'], MS: ['тральщик', 'тральщика', 'тральщиков'],
      SB: ['подводная лодка', 'подводные лодки', 'подводных лодок', 'подводную лодку'], F: ['форт', 'форта', 'фортов'], A: ['атомная бомба', 'атомные бомбы', 'атомных бомб', 'атомную бомбу'], T: ['торпеда', 'торпеды', 'торпед', 'торпеду'], M: ['мина', 'мины', 'мин', 'мину']
    };
    const fem = t => !!N[t][3], name = t => N[t][0], acc = t => N[t][3] || N[t][0];
    const form = (n, one, few, many) => n % 10 === 1 && n % 100 !== 11 ? one : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? few : many;
    const nums = (t, n, a) => n === 1 ? fem(t) ? a ? 'одну' : 'одна' : 'один' : n === 2 ? fem(t) ? 'две' : 'два' : 'три';
    const say = (t, n) => SHIP(t) ? `${nums(t, n)} ${n === 1 ? name(t) : N[t][1]}` : name(t);
    const sayAcc = (t, n) => SHIP(t) ? `${nums(t, n, true)} ${n === 1 ? acc(t) : N[t][1]}` : acc(t);
    const list = l => l.map(([t, n]) => `${n} ${form(n, ...N[t])}`).join(', ') || 'нет';
    return {
      name, say,
      tell(e, mine, foe, lost) {
        if (e.e === 'ask') {
          const a = `«${cap(say(e.t, e.n))}».`;
          if (e.r === 'win') return mine ? (e.t === 'M' || e.t === 'T' ? `Вы обезвредили ${acc(e.t)}. Вы ходите ещё раз.` : `${a} Вы ${e.n > 1 ? 'их уничтожили' : fem(e.t) ? 'её уничтожили' : 'его уничтожили'} и ходите ещё раз.`) : `Противник спросил, уничтожил у вас ${e.n > 1 ? sayAcc(e.t, e.n) : acc(e.t)} и ходит ещё раз.`;
          if (e.r === 'equal') return `${a} Силы равны: обе стороны теряют ${sayAcc(e.t, e.n)}.`;
          if (e.r === 'lose') return mine ? `${a} Не берёт: вы потеряли ${sayAcc(e.by.t, e.by.n)}.` : `Вы ответили: ${a} Противник не взял и потерял ${sayAcc(e.by.t, e.by.n)}.`;
          if (e.r === 'mine') return mine ? `${cap(name(e.t))}! Взрыв: вы потеряли ${sayAcc(e.by.t, 1)}.` : `Ваша ${name(e.t)} взорвалась и уничтожила у противника ${acc(e.by.t)}.`;
        }
        if (e.e === 'boom') return `${e.chain ? 'От взрыва сработала и ' + (mine ? 'ваша атомная бомба' : 'атомная бомба противника') : (mine ? 'Ваша атомная бомба' : 'Атомная бомба противника') + ' взорвалась'}. Ваши потери: ${list(lost(0))}. Потери противника: ${list(lost(1))}.`;
        if (e.e === 'fire') return mine ? 'Вы выпустили торпеду.' : 'Противник выпустил торпеду.';
        if (e.e === 'torphit') { const d = e.dead[0]; return `${mine ? 'Ваша торпеда' : 'Торпеда противника'} попала в ${d.o === 0 ? (fem(d.t) ? 'вашу ' : 'ваш ') + acc(d.t) : acc(d.t) + ' противника'}.`; }
        if (e.e === 'torpgone') return `${mine ? 'Ваша торпеда' : 'Торпеда противника'} ушла за край поля.`;
        if (e.e === 'over') return e.winner === 'draw' ? 'Игра закончилась вничью.' : e.winner === 0 ? 'Вы выиграли.' : `Игра окончена. Победитель: ${foe}.`;
      },
      toPlace: n => `Осталось: ${n}`,
      answering: (t, n) => `Нажмите на мигающий корабль, чтобы назвать и его. Ваш ответ: «${say(t, n)}».`,
      whichAsks: t => t ? `Кто спросит ${({ F: 'этот форт' })[t] || (fem(t) ? 'эту ' : 'этот ') + acc(t)}?` : 'Какой корабль спросит?',
      asker: (t, side, n) => `${cap(name(t))} ${['сверху', 'снизу', 'слева', 'справа'][side]}${n > 1 ? `, в группе из ${n === 2 ? 'двух' : 'трёх'}` : ''}`,
      called: (t, n) => t.replace(/[Вв]аш друг(?![а-яё])/g, () => n),
      turnOf: n => 'Ходит ' + (n || 'друг'), wonBy: n => 'Победа: ' + (n || 'ваш друг'),
      ago: m => m < 2 ? 'только что' : m < 60 ? m + ' мин назад' : m < 1440 ? Math.round(m / 60) + ' ч назад' : Math.round(m / 1440) + ' дн. назад',
      room: (n, code, turn, ago) => `${n ? n + ', комната' : 'Комната'} ${code}, ${turn ? `ход ${turn}, ` : ''}${ago}`
    };
  })();

  const TEXT = {
    /* title bar, panel */
    'Sea Battle': 'Морской бой', 'Friends': 'Друзья', 'Friends ({n})': 'Друзья ({n})', 'Rules': 'Правила', 'New game': 'Новая игра', 'Play': 'Играть', 'Close': 'Закрыть', 'More': 'Ещё', 'Cancel': 'Отмена', 'Back': 'Назад', 'Open': 'Открыть', 'No': 'Нет',
    'Abandon game?': 'Бросить игру?', 'Full screen': 'Во весь экран', 'Leave full screen': 'Выйти из полного экрана', 'Zoom in': 'Крупнее', 'Whole board': 'Всё поле', 'Arrange your fleet': 'Расставьте флот', 'Room': 'Комната', 'Save or return': 'Сохранить, вернуться',
    'Your fleet': 'Ваш флот', 'In tray': 'В лотке', 'Placed': 'На поле', 'Pieces left': 'Осталось', 'You': 'У вас', 'Enemy': 'У врага',
    'Turn your phone sideways. For full screen, tap Share, then “Add to Home Screen”, and open the game from there.': 'Поверните телефон боком. Для полного экрана нажмите «Поделиться», затем «На экран „Домой“» и откройте игру оттуда.',
    'Sea board, 15 by 12. Use the arrow keys to move the cursor and Enter to select.': 'Поле 15 на 12. Стрелки двигают курсор, Enter выбирает.', 'Game log': 'Ход игры', 'Computer level': 'Уровень компьютера',
    /* pieces */
    '{name}: {tip}': '{name}. {tip}',
    'Beats every single ship except a submarine.': 'Берёт любой одиночный корабль, кроме подводной лодки.', 'Beats single destroyers and everything below.': 'Берёт одиночный эсминец и всё, что ниже рангом.', 'Beats single frigates and everything below.': 'Берёт одиночный сторожевик и всё, что ниже рангом.',
    'Beats torpedo boats, minesweepers and submarines.': 'Берёт торпедный катер, тральщик и подводную лодку.', 'Can move two squares. Escorts and launches torpedoes.': 'Может ходить на две клетки. Водит и выпускает торпеды.', 'Clears mines safely and escorts your own.': 'Безопасно снимает мины и водит свои.',
    'Can move two squares. The weakest ship, but it beats a battleship.': 'Может ходить на две клетки. Самый слабый корабль, но берёт линкор.', 'Never moves. Lose both and you lose the game.': 'Никогда не ходит. Потеряете оба форта — проиграете.',
    'Destroys everything in a 5×5 square, including your own pieces. It also goes off if a torpedo or the other bomb hits it.': 'Уничтожает всё в квадрате 5×5, в том числе ваши фигуры. Взрывается и от попадания торпеды или от взрыва другой бомбы.',
    'Moves only around a torpedo boat, within the 8 squares that surround it. To fire it, a side must touch the boat.': 'Ходит только вокруг торпедного катера, по 8 клеткам рядом с ним. Чтобы её выпустить, она должна касаться катера бортом.', 'Moves only around a minesweeper, within the 8 squares that surround it.': 'Ходит только вокруг тральщика, по 8 клеткам рядом с ним.',
    /* setting up */
    'Easy computer': 'Лёгкий уровень', 'Medium computer': 'Средний уровень', 'Hard computer': 'Сложный уровень', 'Start game': 'Начать игру', 'Fleet ready': 'Флот готов', 'Fleet placed': 'Флот на месте',
    'Click a square in your four rows to put it there.': 'Нажмите на клетку в своих четырёх рядах, чтобы поставить фигуру.', 'Click the tray to take it back.': 'Нажмите на лоток, чтобы убрать её обратно.',
    'Drag pieces from the tray to your four rows, or click a piece and then a square.': 'Перетащите фигуры из лотка в свои четыре ряда или нажмите на фигуру, а потом на клетку.', 'You can still move or swap pieces. Start the game when you’re happy.': 'Фигуры ещё можно переставить. Когда всё готово, начинайте игру.',
    'Place the rest for me': 'Расставить остальное', 'Place all for me': 'Расставить за меня', 'Clear': 'Убрать всё', 'Use last fleet': 'Прошлая расстановка', 'Play a friend': 'Играть с другом', 'Open saved game': 'Открыть сохранённую игру',
    'Tray: your pieces': 'Лоток: ваши фигуры', 'Place your fleet below': 'Расставьте флот ниже', 'Place your fleet, then start the game.': 'Расставьте флот и начинайте игру.',
    /* playing */
    'It’s a draw': 'Ничья', 'You win!': 'Вы победили!', 'The computer wins': 'Вы проиграли', 'Your friend wins': 'Победа: ваш друг', 'All four forts are gone.': 'Все четыре форта уничтожены.', 'Both enemy forts are destroyed.': 'Оба форта противника уничтожены.', 'Both of your forts are destroyed.': 'Оба ваших форта уничтожены.', 'All pieces are now face up.': 'Теперь видны все фигуры.',
    'Reconnecting…': 'Нет связи…', 'The connection dropped. Your game is safe on the server.': 'Связь прервалась, подключаемся снова. Игра сохранена на сервере.', 'Your turn': 'Ваш ход', 'Friend’s turn': 'Ходит ваш друг', 'Computer’s turn': 'Ход компьютера',
    'Send your friend the invite link. They’ll take over the other side.': 'Отправьте другу приглашение, чтобы он сел за другую сторону.', 'Your friend isn’t here right now. You can close this page: the game is saved, and you’ll find it under Friends.': 'Соперника сейчас нет на странице. Её можно закрыть: игра сохранена, вы найдёте её в разделе «Друзья».',
    'Stalemate': 'Ничья', 'Neither side has a ship or bomb left, so no more forts can be taken. Nobody wins this one.': 'Ни у кого не осталось ни кораблей, ни бомб, и взять форты уже нечем. Никто не победил.', 'You have no ships left, so your turns are skipped.': 'У вас не осталось кораблей, поэтому ваши ходы пропускаются.',
    '“Who are you?”': '«Кто вы?»', 'Who are you?': 'Кто вы?', 'The computer is asking one of your grouped ships. Choose how many ships to name. Only those are at stake.': 'Компьютер спрашивает ваш корабль в группе. Выберите, сколько кораблей назвать. Рискуете только ими.', 'Your friend is asking one of your grouped ships. Choose how many ships to name. Only those are at stake.': 'Ваш друг спрашивает ваш корабль в группе. Выберите, сколько кораблей назвать. Рискуете только ими.',
    'The computer is asking one of your pieces.': 'Компьютер спрашивает одну из ваших фигур.', 'Your friend is asking one of your pieces.': 'Ваш друг спрашивает одну из ваших фигур.', 'Which second ship?': 'Какой второй?', 'Which third ship?': 'Какой третий?', 'Answer as:': 'Ответить:',
    'Ask or end turn': 'Вопрос или конец хода', 'Click a flashing enemy piece to ask it, or end your turn.': 'Нажмите на мигающую фигуру противника, чтобы спросить её, или закончите ход.', 'End turn': 'Закончить ход', 'Skip turn': 'Пропуск хода', 'Skip your turn?': 'Пропуск хода?', 'Your opponent plays next.': 'Следующим ходит соперник.',
    'Fire up': 'Огонь вверх', 'Fire right': 'Огонь вправо', 'Fire down': 'Огонь вниз', 'Fire left': 'Огонь влево', 'Fire': 'Огонь', 'Fire the torpedo up?': 'Выпустить торпеду вверх?', 'Fire the torpedo right?': 'Выпустить торпеду вправо?', 'Fire the torpedo down?': 'Выпустить торпеду вниз?', 'Fire the torpedo left?': 'Выпустить торпеду влево?', 'Fire the torpedo this way?': 'Выпустить торпеду в эту сторону?',
    'Detonate': 'Взорвать', 'Detonate the bomb? Every outlined piece will be destroyed.': 'Взорвать бомбу? Все обведённые фигуры будут уничтожены.', 'Move a piece, or click a flashing enemy piece to ask it.': 'Сходите фигурой или нажмите на мигающую фигуру противника, чтобы спросить её.', 'Click one of your pieces, then a marked square.': 'Нажмите на свою фигуру, затем на отмеченную клетку.',
    'Move here?': 'Сходить сюда?', 'Check the marked square.': 'Проверьте отмеченную клетку.', 'Move': 'Сходить', 'This torpedo is running. It moves by itself.': 'Эта торпеда выпущена и движется сама.', 'It can’t move from here now.': 'Сейчас она не может сходить: фигура заперта.',
    'It can’t move now. A torpedo boat has to be on one of the 8 squares around it, with room to move.': 'Сейчас она не может ходить. Рядом, на одной из 8 клеток вокруг, должен быть торпедный катер, и нужна свободная клетка.', 'It can’t move now. A minesweeper has to be on one of the 8 squares around it, with room to move.': 'Сейчас она не может ходить. Рядом, на одной из 8 клеток вокруг, должен быть тральщик, и нужна свободная клетка.',
    'Torpedo: click a red arrow to fire it that way, or a marked square to move it.': 'Торпеда. Нажмите на красную стрелку, чтобы выпустить её, или на отмеченную клетку, чтобы сходить.', 'The enemy knows this piece': 'Противник знает эту фигуру',
    'The computer won the toss and goes first.': 'По жребию первым ходит компьютер.', 'You won the toss and go first.': 'По жребию первый ход ваш.', 'Your friend won the toss and goes first.': 'По жребию первым ходит ваш друг.', 'Your friend is ready for another game.': 'Ваш друг ждёт следующую игру.', 'Play again': 'Играть ещё раз',
    /* friends */
    'Your turn ': 'Ваш ход', 'You won': 'Вы победили', 'Draw': 'Ничья', 'Not started': 'Не начата', 'Remove': 'Убрать', 'Really remove?': 'Точно убрать?',
    'Create invite link': 'Создать приглашение', 'Try again': 'Ещё раз', 'That isn’t a room code or a link to a game.': 'Это не код комнаты и не ссылка на игру.', 'Copied': 'Скопировано', 'Copy invite link': 'Скопировать приглашение', 'Notify me on my turn': 'Сообщать о моём ходе',
    'That didn’t work. This browser may not allow notifications here.': 'Не получилось. Возможно, браузер не разрешает здесь уведомления.', 'This device gets a notification when it’s your turn and the game isn’t open.': 'Когда наступит ваш ход, а игра не открыта, на это устройство придёт уведомление.', 'Get a notification when it’s your turn and the game isn’t open.': 'Можно получать уведомление, когда наступил ваш ход, а игра не открыта.',
    'Notifications are blocked for this site. You can allow them in your browser’s settings.': 'Уведомления для этого сайта запрещены. Их можно разрешить в настройках браузера.', 'This browser can’t show notifications.': 'Этот браузер не умеет показывать уведомления.', 'Turn on notifications': 'Включить уведомления', 'Turn off notifications': 'Выключить уведомления',
    'On an iPhone or iPad, notifications only work from the home screen: tap Share, then “Add to Home Screen”, and open the game there. To bring a running game along, copy its return link here first (in the game, under “Save or return”) and paste it below in the home screen version.': 'На iPhone и iPad уведомления работают, только если игра открыта с экрана «Домой»: нажмите «Поделиться», затем «На экран „Домой“» и откройте игру оттуда. Чтобы перенести начатую игру, сначала скопируйте здесь её ссылку для возвращения (в игре, раздел «Сохранить, вернуться») и вставьте её там в поле для кода или ссылки.',
    'Save game to a file': 'Сохранить игру в файл', 'Couldn’t save. Try again': 'Не сохранилось. Ещё раз', 'This game': 'Эта игра', 'The file is encrypted. You can open it later to continue from any turn, against the computer or a friend.': 'Файл зашифрован. Позже его можно открыть и продолжить с любого хода, с компьютером или с другом.',
    'Your friend wants to open a copy of this game to play with someone else, or the computer. The copy gives away where your pieces are. Is that OK?': 'Ваш друг хочет открыть копию этой игры, чтобы сыграть с кем-то другим или с компьютером. Копия выдаёт расположение ваших фигур. Разрешить?', 'Allow it': 'Разрешить', 'A place in this game was freed on {date}.': 'Место в этой игре освободили {date}.',
    'This game is saved after every move and never expires. To continue on another device, or if this browser forgets you, open your return link. Keep it to yourself.': 'Игра сохраняется после каждого хода и хранится бессрочно. Чтобы продолжить на другом устройстве или если браузер вас забудет, откройте свою ссылку для возвращения. Никому её не показывайте.', 'Copy my return link': 'Скопировать мою ссылку',
    'The file is encrypted, so nobody can read the other side’s positions from it. Open it later to continue from any turn.': 'Файл зашифрован, и расположение чужих фигур из него не узнать. Позже его можно открыть и продолжить с любого хода.', 'Your friend’s place is free. Send them the invite link again.': 'Место соперника свободно. Отправьте приглашение ещё раз.',
    'If your friend loses every way back in, you can free their place after two days without a visit (from {date}).': 'Если соперник совсем не сможет вернуться, его место можно освободить после двух дней без посещений ({date}).', 'Yes, free my friend’s place': 'Да, освободить место', 'My friend can’t get back in': 'Друг не может вернуться', 'Whoever opens the invite link next will take over your friend’s side.': 'Кто следующим откроет приглашение, сядет на место вашего соперника.', 'Room {code}': 'Комната {code}',
    'Connecting…': 'Подключаемся…', 'Send the link, or tell your friend the code. You can place your fleet while you wait.': 'Отправьте ссылку или сообщите код другу. Пока ждёте, можно расставить флот.', 'Your friend has left the page.': 'Соперника сейчас нет на странице.', 'Your friend is ready.': 'Ваш друг ждёт начала: флот готов.', 'Your friend is here and placing their fleet.': 'Ваш друг уже здесь и расставляет флот.', 'Add your name': 'Указать своё имя',
    'Waiting for your friend to finish placing their fleet.': 'Ждём, пока соперник расставит флот.', 'Waiting for your friend.': 'Ждём соперника.', 'Change my fleet': 'Изменить расстановку', 'I’m ready': 'Готово', 'Place your fleet, then press “I’m ready”.': 'Расставьте флот и нажмите «Готово».',
    'Your friend is asking you something. See the room panel below.': 'Ваш друг просит разрешения. Ответьте в разделе комнаты под полем.', 'Your friend left the page.': 'Соперник закрыл страницу.', 'Your friend left the room.': 'Соперник покинул комнату.', 'You’re back in the game. Marked on the board: what happened since your last move.': 'Вы снова в игре. На поле отмечено всё, что случилось после вашего последнего хода.', 'You’re back in the game.': 'Вы снова в игре.',
    'Your friend agreed. You can open the file with someone else now.': 'Соперник не против. Теперь файл можно открыть с другим игроком.', 'Your friend said no to a copy with someone else.': 'Соперник не разрешил копию с другим игроком.', 'That room already has two players.': 'В этой комнате уже два игрока.', 'That room doesn’t exist any more.': 'Такой комнаты больше нет.',
    'Your games against friends will be listed here, so you can always come back to them.': 'Здесь появятся ваши игры с друзьями, и к ним всегда можно будет вернуться.', 'Room code or link': 'Код комнаты или ссылка', 'Room code, invite link or return link': 'Код комнаты, приглашение или ссылка для возвращения', 'Join': 'Войти', 'Your name': 'Ваше имя', 'Shown to your friends': 'Его увидят ваши друзья', 'Your name, shown to your friends': 'Ваше имя, его увидят ваши друзья', 'Notifications': 'Уведомления',
    /* saved files */
    'Saved game': 'Сохранённая игра', 'Continue from a file you saved, from any turn, with the same friend or someone new. Your friend is recognised by their browser or their return link.': 'Продолжите игру из сохранённого файла с любого хода, с тем же другом или с кем-то новым. Друга мы узнаем по его браузеру или по его ссылке для возвращения.', 'Open a game file': 'Открыть файл игры',
    'Games are saved after every move and don’t expire. Your name is only kept with your rooms and shown to your friends. Finished games are kept for training without names. The computer trains on them, and its makers may look at them to find its mistakes.': 'Игры сохраняются после каждого хода и хранятся бессрочно. Ваше имя хранится только вместе с вашими комнатами, его видят ваши друзья. Оконченные игры сохраняются без имён: на них учится компьютер, и создатели игры могут просматривать их, чтобы найти его ошибки.',
    'Saved game file': 'Файл сохранённой игры', 'Saved to {name}': 'Сохранено в файл {name}', 'Friend game, room {code}, saved {date}': 'Игра с другом, комната {code}, сохранена {date}', 'Game against the computer, saved {date}': 'Игра с компьютером, сохранена {date}', 'Turn {n}, exactly as saved': 'Ход {n}, как при сохранении', 'Start of turn {n}': 'Начало хода {n}', 'Opening…': 'Открываем…', 'Opened from a file.': 'Игра открыта из файла.',
    'Your view of the position': 'Позиция, как её видите вы', 'One turn back': 'На ход назад', 'One turn forward': 'На ход вперёд', 'Turn': 'Ход', 'Latest': 'Последний', 'The game was over at this point. Go back at least one turn to play on.': 'Здесь игра уже окончена. Вернитесь хотя бы на один ход, чтобы продолжить.',
    'Continue with the same friend': 'Продолжить с тем же другом', 'Play a friend with an invite link': 'Играть с другом по приглашению', 'Play the computer': 'Играть с компьютером', 'This opens a new copy. The original game stays as it is.': 'Откроется новая копия. Исходная игра не изменится.',
    'That game is still running, and a copy would give away where your friend’s pieces are. I’ve asked them. When they agree in the game, open this file again.': 'Эта игра ещё идёт, а копия выдаст расположение фигур соперника. Мы спросили у него разрешения. Когда он согласится в игре, откройте файл ещё раз.',
    'Couldn’t reach the server. Try again.': 'Сервер не отвечает. Попробуйте ещё раз.', 'This isn’t a Sea Battle file from this site, or it has been changed.': 'Это не файл «Морского боя» с этого сайта, или он изменён.', 'This file can’t be opened.': 'Этот файл не открывается.', 'The game was already over at that point. Choose an earlier turn.': 'В этот момент игра уже была окончена. Выберите более ранний ход.', 'This was a game against the computer.': 'Это была игра с компьютером.', 'The server is busy. Try again.': 'Сервер занят. Попробуйте ещё раз.',
    /* rules */
    'Ask me to confirm every move, question and skipped turn': 'Переспрашивать перед каждым ходом, вопросом и пропуском хода', 'Let me play with the phone upright': 'Разрешить играть, держа телефон вертикально',
    '<strong>Destroy both enemy forts to win.</strong> There is no other way to win. You can\'t see what the enemy pieces are until you ask them.': '<strong>Чтобы победить, уничтожьте оба форта противника.</strong> Другого способа победить нет. Вы не знаете, что за фигуры у противника, пока не спросите.',
    'First, set up your fleet': 'Сначала расставьте флот',
    'Both players start by placing all 51 pieces on the four rows nearest to them, wherever they like. Your opponent can\'t see what you put where.': 'Сначала оба игрока расставляют все свои 51 фигуру на четырёх ближайших к себе рядах, как хотят. Соперник не видит, что где стоит.',
    'Your pieces wait in the tray at the top of the board. Drag them into your rows, or choose a piece and then a square. Short on time? Use “Place all for me” and swap pieces afterwards.': 'Ваши фигуры ждут в лотке вверху поля. Перетащите их в свои ряды или выберите фигуру, а потом клетку. Нет времени? Нажмите «Расставить за меня», а потом поменяйте фигуры местами.',
    'Think ahead: forts can never move. Mines can only move beside a minesweeper, and torpedoes beside a torpedo boat. Ships of the same type are stronger side by side.': 'Думайте наперёд: форты не ходят никогда. Мины ходят только рядом с тральщиком, торпеды — рядом с торпедным катером. Одинаковые корабли сильнее, когда стоят борт к борту.',
    'When every piece is placed, press “Start game”, or “I’m ready” against a friend. A random draw decides who goes first.': 'Когда всё расставлено, нажмите «Начать игру», а в игре с другом — «Готово». Кто ходит первым, решает жребий.',
    'Then take turns': 'Затем ходите по очереди',
    'Move one piece one square forward, back or sideways, never diagonally. You can also skip the move.': 'Сходите одной фигурой на одну клетку вперёд, назад или вбок. Наискось не ходит ничего. Ход можно и пропустить.', 'Torpedo boats and submarines may move two squares.': 'Торпедные катера и подводные лодки могут ходить на две клетки.',
    'Then, if you like, one of your ships asks an enemy piece directly beside it: “Who are you?”': 'После хода один из ваших кораблей может спросить фигуру противника, которая стоит с ним борт к борту: «Кто вы?»', 'If your question succeeds, the enemy piece is removed and you get another turn. If not, the turn passes.': 'Если спросили удачно, фигура противника снимается, и вы ходите ещё раз. Если нет, ход переходит.',
    'Ranks, strongest first': 'Ранги, от сильного к слабому', 'A higher rank beats a lower one, and the loser is removed whoever asked. If both sides are equal, both are removed. One exception: a submarine beats a battleship, and two submarines beat two battleships.': 'Старший ранг берёт младший, и проигравший снимается, кто бы ни спрашивал. Если силы равны, снимаются обе стороны. Одно исключение: подводная лодка берёт линкор, а две подводные лодки берут два линкора.',
    'Groups': 'Группы', 'One ship always does the asking. If ships of the same type touch it side to side, they back it up, to a group of three at most. You don\'t announce the group.': 'Спрашивает всегда один корабль. Если его бортом касаются корабли того же типа, они его поддерживают. В группе может быть не больше трёх кораблей. О группе вы не объявляете.',
    'If the enemy is stronger, you lose only the ship that asked. If both groups are equal, both are removed.': 'Если противник сильнее, вы теряете только тот корабль, который спрашивал. Если группы равны, снимаются обе.', 'Two ships beat one ship that is one rank higher.': 'Два корабля берут один корабль на ранг выше.', 'Three ships beat one ship that is two ranks higher.': 'Три корабля берут один корабль на два ранга выше.', 'Two ships beat three ships that are one rank lower.': 'Два корабля берут три корабля на ранг ниже.',
    'When one of your grouped ships is asked, you choose to answer as one, two or three ships. If there are several ships you could name with it, you also choose which. They have to touch side to side. Only the ships you name are at stake.': 'Если спросили ваш корабль в группе, вы сами решаете, назвать один, два или три корабля. Если вместе с ним можно назвать разные корабли, вы выбираете какие. Они должны касаться друг друга бортами. Рискуете только теми, кого назвали.',
    'Special pieces': 'Особые фигуры', '<strong>Fort:</strong> never moves. Any ship that asks it destroys it.': '<strong>Форт</strong> никогда не ходит. Его берёт любой корабль, который его спросит.',
    '<strong>Mine:</strong> destroys the ship that asks it, along with itself. Minesweepers remove it safely. It moves one square at a time, only while it is on one of the eight squares around a minesweeper, and only to another square around that same minesweeper. If the minesweeper leaves, the mine stays put until one comes back beside it.': '<strong>Мина</strong> взрывается вместе с кораблём, который её спросил. Тральщик снимает её без потерь. Ходит на одну клетку и только с тральщиком: она должна стоять на одной из восьми клеток вокруг него и остаться рядом с тем же тральщиком. Если тральщик уйдёт, мина стоит на месте, пока рядом снова не окажется тральщик.',
    '<strong>Torpedo:</strong> moves like a mine, but around a torpedo boat. When its side touches one, you can fire it up to four squares in a straight line as your move: select it, then choose a red arrow. If it hits nothing, it runs four more squares at the start of each of your turns, but not when a successful question gives you an extra turn. It destroys the first piece it meets, yours included, and itself. If asked, it explodes like a mine, and minesweepers remove it safely. Once it is running, it can\'t be asked.': '<strong>Торпеда</strong> ходит как мина, но с торпедным катером. Если она касается катера бортом, вместо хода её можно выпустить по прямой на четыре клетки: выберите торпеду, затем красную стрелку. Если она никуда не попала, то проходит ещё по четыре клетки в начале каждого вашего хода, но не тогда, когда вы ходите ещё раз после удачного вопроса. Она уничтожает первую фигуру на пути, даже вашу, и гибнет сама. Если торпеду спросить, она взрывается как мина, а тральщик снимает её без потерь. Выпущенную торпеду спросить нельзя.',
    '<strong>Atomic bomb:</strong> destroys everything in a 5×5 square, yours included. It explodes if it is asked, hit by a torpedo or caught in the other bomb’s blast. You can also set it off as your move.': '<strong>Атомная бомба</strong> уничтожает всё в квадрате 5×5, и своё тоже. Взрывается, если её спросили, если в неё попала торпеда или если её накрыл взрыв другой бомбы. Свою бомбу можно взорвать вместо хода.',
    'Only ships can ask.': 'Спрашивать могут только корабли.', 'On the board': 'На поле',
    'Each ship picture has its own colour, in rainbow order from the strongest (red battleship) to the weakest (violet submarine). The numbers show the same ranks. Hidden enemy pieces are solid red, and revealed ones have a red edge. A filled diamond on an enemy tile means that piece has moved, so it can\'t be a fort. Enemy pieces that have named themselves stay face up. A small red eye on one of your own pieces means the enemy has seen what it is.': 'У каждого корабля свой цвет, по порядку радуги: от самого сильного (красный линкор) до самого слабого (фиолетовая подводная лодка). Цифры показывают те же ранги. Неизвестные фигуры противника сплошь красные, у открытых красная рамка. Закрашенный ромб значит, что фигура уже ходила, то есть это не форт. Фигуры противника, которые назвали себя, остаются открытыми. Маленький красный глаз на вашей фигуре значит, что противник её уже знает.',
    'When you come back to a friend game, white frames show what has moved since your last move, and crosses show where pieces were lost.': 'Когда вы возвращаетесь в игру с другом, белые рамки показывают, какие фигуры ходили после вашего последнего хода, а крестики — где фигуры погибли.'
  };
  delete TEXT['Your turn '];

  const LANGS = { en: EN, ru: RU }, get = () => { try { return JSON.parse(localStorage.getItem('sb-lang')); } catch { return null; } };
  /* The choice made here counts; then a link to /ru; then the browser's own language. */
  let now = LANGS[get()] ? get() : location.pathname === '/ru' || /^ru\b/i.test(navigator.language || '') ? 'ru' : 'en';
  document.documentElement.lang = now;
  return {
    get now() { return now; }, get to() { return LANGS[now]; }, TEXT,
    set(l) { now = l; try { localStorage.setItem('sb-lang', JSON.stringify(l)); } catch { } document.documentElement.lang = l; },
    dates: () => now === 'ru' ? 'ru' : /^en/.test(navigator.language || '') ? [] : 'en-GB'
  };
})();
const T = (s, v) => { const t = Lang.now === 'ru' && Lang.TEXT[s] || s; return v ? t.replace(/\{(\w+)\}/g, (m, k) => v[k] ?? m) : t; };
