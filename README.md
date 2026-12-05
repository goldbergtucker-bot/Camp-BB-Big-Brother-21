[README.md](https://github.com/user-attachments/files/35902115/README.md)
# Camp BB Simulator — Big Brother 21 format

An original, fan-made Big Brother season simulator with a classic three-column layout. It recreates the **Big Brother 21 (US, 2019) "Camp BB"** format with your own custom cast.

This project is not affiliated with CBS, Big Brother, or BrantSteele. No third-party code, logos or assets are used. The default cast is fictional, with placeholder portraits. Upload your own images in the Cast editor.

## Running it

It's a static site with no build step and no dependencies.

- **Locally:** from the project folder, run `python3 -m http.server 8000` and open http://localhost:8000. (ES modules don't load from `file://`.)
- **GitHub Pages:** push the folder to a repository, then go to Settings → Pages → Deploy from branch → `main` / root. The `.nojekyll` file is already included.

Progress autosaves to the browser's IndexedDB after every step, so refreshing the page doesn't lose anything. **Save Season** stores a named copy under **Your Seasons**. **Export/Import** moves seasons and casts between browsers as JSON files, with portraits included.

## Tests

```
node tests/run-seasons.mjs 500
```

This simulates 500 complete seasons, half with the default cast and half with randomized casts and stats. For every step it checks the BB21 rules: HOH eligibility, nominee counts, immunity, six Veto players, legal replacements, voter eligibility, Whacktivity sign-ups, power windows, the Field Trip and Prankster restrictions, Camp Comeback size, jury size, unique placements 1–16, and that saves survive a JSON round-trip.

## Architecture

```
js/
  core/        seeded RNG (its state is stored in the save, so seasons replay identically), utilities
  cast/        default cast, traits, personality → decision parameters
  social/      directed relationship matrix, alliances, interim weekly drift
  seasons/     bb21.js — the BB21 schedule, competition catalog and twist rules as DATA
  comps/       competition engine (score, race, endurance, pairs-endurance, trivia formats)
  game/        state, engine (step machine), minds (all houseguest decisions), question generator
  twists/      bb21.js — Camp Director, Hit the Road, Whacktivities, Have-Nots, Camp Comeback,
               America's Field Trip, America's Prankster, and the Nightmare/Chaos/Panic hooks
  analytics/   popularity, statistics
  storage/     IndexedDB saves, export/import
  ui/          page renderers, setup editors, statistics/profile/season-library screens
```

- **The season is data.** `seasons/bb21.js` lists every week's steps and competitions. The engine walks those steps, and twist steps and power hooks plug in by name. Adding another season means writing another config, plus any new twist modules it needs.
- **Decisions come from each houseguest's own view.** Nominations, Veto use, replacements, votes, power usage, Final HOH choice and jury votes are all made from that person's relationships (affinity and trust, which can be one-sided), alliance loyalty, grudges, debts, perceived threats and personality-derived weights. Perception gets noisier as the Strategic stat drops.
- **Game events have consequences.** Nominations, backdoors, Veto saves, betrayal votes, Have-Not picks and banishment all change relationships, grudges, alliance loyalty, mood and popularity, and those changes feed into later decisions and the jury vote.

## Roadmap

- **Phase 3:** a scene-based social engine and Live Feeds. It will replace `social/drift.js`. Conversations, fights, gossip and campaigning become the source of relationship and knowledge changes. Fact propagation adds who-knows-what tracking.
- **Phase 3–4:** an AI dialogue layer through a serverless proxy, so no API key ships in the frontend. It comes with a validator that checks generated text against game state and each houseguest's knowledge, and falls back to a local renderer when needed.
- **Phase 4:** episodes and Diary Room sessions, built from logged scenes.
- **Phase 5:** popularity driven by individual scenes, plus Monte Carlo winner odds and written assessments.
