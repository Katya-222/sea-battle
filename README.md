# Sea Battle

The game is at https://sea-battle.app. Every push to `main` goes online by itself: Cloudflare builds this repository.

- `public/` the game. `engine.js` holds the rules, `ai.js` the computer, `game.js` the screen.
- `src/worker.js` the server: friend rooms, saved games, the trained computer.
- `src/learn.js` the nightly training. It runs on the server at 02:23 UTC when new games were played. Progress: https://sea-battle.app/api/training
- `test/` `npm test` checks the rules. `python3 test/online.py` plays two browsers against each other on a local server.

The address is set in the `routes` line of `wrangler.jsonc`.

To run it on your computer: `npm install`, then `npm run dev`. A file called `.dev.vars` with `TRAIN_SMALL=1` makes training short, for testing.
