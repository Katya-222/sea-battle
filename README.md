# Sea Battle

- `public/` the game. `engine.js` holds the rules, `ai.js` the computer, `game.js` the screen.
- `src/worker.js` the server: friend rooms, saved games, the trained computer.
- `train/train.js` daily training on the saved games.
- `test/` `npm test` checks the rules. `python3 test/online.py` plays two browsers against each other on a local server.

## Put it online

You need a free Cloudflare account and a GitHub account.

1. Create a GitHub repository and push this folder to its `main` branch.
2. In Cloudflare, create an API token from the "Edit Cloudflare Workers" template, and copy your account ID.
3. In the repository, under Settings, Secrets and variables, Actions, add these secrets:
   - `CLOUDFLARE_API_TOKEN` the token
   - `CLOUDFLARE_ACCOUNT_ID` the account ID
   - `TRAIN_KEY` any long random password you make up. It protects the saved games.
4. In the Actions tab, run "Put online". Its log ends with the address, `https://sea-battle.<your name>.workers.dev`.
5. Add a repository variable (same page, Variables tab) called `SITE` with that address.

From then on, every push updates the site, and "Train the computer" runs every night.

## Your own domain

Add the domain to Cloudflare, uncomment the `routes` line in `wrangler.jsonc`, put the domain in it, push, and change `SITE`.

## Run it on your computer

`npm install`, put `TRAIN_KEY=anything` in a file called `.dev.vars`, then `npm run dev`.
