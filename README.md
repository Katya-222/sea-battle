# Sea Battle

The game is at https://sea-battle.app. Every push to `main` goes online by itself: Cloudflare builds this repository.

- `public/` the game. `engine.js` holds the rules, `ai.js` the computer, `game.js` the screen.
- `src/worker.js` the server: friend rooms, saved games, the trained computer.
- `src/learn.js` the nightly training. It runs on the server at 02:23 UTC when new games were played. Progress: https://sea-battle.app/api/training
- `src/review.js` finds mistakes the computer keeps making in finished games. `public/review.html` shows them and replays the games; it opens only with a private link. Raise `VERSION` in `public/ai.js` when the computer's play changes, then run `node test/baseline.js` and save the result in `src/baseline.json`.
- `test/` `npm test` checks the rules. `python3 test/online.py` plays two browsers against each other on a local server, `test/files.py` tests saved games, `test/phone.py` phone screens.

Saved games: `Vault` in `src/worker.js` encrypts them. Its key is made on first use and kept in two places on the server. If both were lost, saved files could no longer be opened.

The address is set in the `routes` line of `wrangler.jsonc`.

To run it on your computer: `npm install`, then `npm run dev`. A file called `.dev.vars` with `TRAIN_SMALL=1` makes training short, for testing.

## Notifications
`src/push.js` and `public/sw.js`: a push without content wakes the browser, which fetches its text from `/api/notice`. The signing key is made and kept on the server (Archive). Test: `test/notify.py`. Fonts in `public/fonts` are under the SIL Open Font License.

## Languages
`public/text.js`: English sentences in the code are the keys of the Russian and Ukrainian lists; sentences about pieces are built per language. `/uk` and `/ru` are the same page with a link preview in that language. Tests: `test/text.js`, `test/languages.py`.
