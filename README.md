[README.md](https://github.com/user-attachments/files/35955929/README.md)
[README.md](https://github.com/user-attachments/files/35927711/README.md)
[README.md](https://github.com/user-attachments/files/35909499/README.md)
[README.md](https://github.com/user-attachments/files/35902115/README.md)
# Camp BB Simulator — Big Brother 21 format

An original, fan-made Big Brother season simulator with a classic three-column layout. It recreates the **Big Brother 21 (US, 2019) "Camp BB"** format with your own custom cast.

This project is not affiliated with CBS, Big Brother, or BrantSteele. No third-party code, logos or assets are used. The default cast is fictional, with placeholder portraits. Upload your own images in the Cast editor.

## Running it

It's a static site with no build step and no dependencies.

- **Locally:** from the project folder, run `python3 -m http.server 8000` and open http://localhost:8000. (ES modules don't load from `file://`.)
- **GitHub Pages:** push the folder to a repository, then go to Settings → Pages → Deploy from branch → `main` / root. The `.nojekyll` file is already included.

Progress autosaves to the browser's IndexedDB after every step, so refreshing the page doesn't lose anything. **Save Season** stores a named copy under **Your Seasons**. **Export/Import** moves seasons and casts between browsers as JSON files, with portraits included.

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

## What's in the simulator

- **Game:** the full BB21 format, from the Camp Director vote and Hit the Road through the three-part Final HOH, jury vote and America's Favorite.
- **Live Feeds:** 16–38 timestamped highlights per day. Every entry is a simulated interaction that changes the game: conversations, strategy, alliance meetings, HOH-room pitches, campaigning, gossip, lies, leaks, overheard whispers, confrontations, fights where onlookers take sides, apologies, breakdowns, comforting, showmances, and everyday life. You can filter by type and expand the full dialogue.
- **Knowledge system:** each fact (who is targeting whom, HOH plans, backdoors, secret powers, alliances, promises, votes, lies) records exactly who knows it. Information only spreads through conversations, so a houseguest can be backdoored without knowing.
- **Consequences:** what happens on the feeds feeds back into the game. Lobbying changes HOH targets, campaigning and promises change votes, leaks create grudges, exposed lies wreck trust, and alliances form, weaken and dissolve.
- **Diary Room:** sessions are recorded at the moment they happen, in each houseguest's own voice, using only what they know at that point.
- **Episodes:** three per week (HoH & Nominations, Power of Veto, Live Eviction), plus a double-eviction episode, the Final HOH and the Finale. Each transcript is edited from real events, feed scenes and Diary Room sessions, aired in the order they happened.
- **Popularity:** a weekly score, rank and change for every houseguest, plus the moments behind each change.
- **Weekly Odds:** after every eviction, the rest of the season is simulated 30–120 times from the exact current state. Each houseguest gets factor bars (competition, social, alliance, strategy, threat, eviction risk, jury potential) and a written assessment of what changed.

## Optional AI dialogue (Cloudflare Worker)

Everything works without AI. To have a model rewrite the feed dialogue and Diary Room sessions:

1. Install Wrangler with `npm i -g wrangler`, then log in with `wrangler login`. A free Cloudflare account is enough.
2. In the `worker/` folder:
   - Set `ALLOWED_ORIGIN` in `wrangler.toml` to your site, e.g. `https://yourname.github.io`.
   - Run `wrangler secret put ANTHROPIC_API_KEY` and paste your key.
   - Run `wrangler deploy`.
3. Copy the Worker URL into **Advanced Options → AI endpoint URL**.
4. In **Live Feeds**, click *Rewrite this day's dialogue with AI*. In **Episodes**, click *Rewrite this week's Diary Rooms with AI*.

The site sends the Worker a structured description of a scene that has already happened: who's present, their personalities, what each one knows, and the outcome. The model rewrites only the words. A validator checks every response: no speakers outside the scene, no names outside the scene's information, no secret powers or game events that didn't happen. Anything that fails keeps the simulated dialogue, and the reason is shown. Your API key stays in the Worker and is never in the website.

## Editing styles

The stylesheet is embedded in `index.html`, so the layout works even if the `css` folder goes missing. If you edit `css/style.css`, run `node tools/inline-css.mjs` to rebuild `index.html`.

## Tests

- `node tests/run-seasons.mjs 500`: fast rule checks across 500 seasons.
- `node tests/run-seasons.mjs 20 --full`: also generates Live Feeds, Diary Rooms, episodes and odds, and checks them.
  It also checks nomination motives and speeches, and enforces the 10,000-word episode minimum (episode-length failures are reported separately).
- `node tests/save-load.mjs`: saves seasons mid-week (days 17, 45 and 80) the way the app does, loads them, and plays them to the end.
- `node tests/ai-validation.mjs`: checks the AI request packet and that AI dialogue is rejected when it claims unknown information, names a twist early, or uses someone not in the scene (uses a mocked Worker; no API key needed).

Nomination motives live in `js/game/motives.js`: each HOH's private reason (personal, strategic, alliance or situational) is chosen from the real game record, and the public speech follows the HOH's style. It can differ from the private reason (pawns are told they are pawns), but it never contradicts it. The feeds' story ledger (`js/social/ledger.js`) keeps the same situation from recurring within a few days.

### Repetition and coverage rules (Live Feeds and Diary Room)
- No spoken feed line of six or more words is used twice in a season, with names and numbers ignored (`uniqueLines` in `js/social/feedmemory.js`). A generator offers alternative phrasings of the same content; the first unheard one is used. A repeated line with no content is left out, and an everyday scene with nothing new to say is regenerated.
- A houseguest never repeats a Diary Room sentence. Generic sentences (no day, quote or competition in them) are also never repeated across houseguests (`js/narrative/diary.js`).
- Every feed hour from 10 AM to 4 AM gets at least one scene, except while the feeds are down for a competition, ceremony or live show (`simulateDay` in `js/social/scenes.js`).
- Episodes below 10,000 words are filled, in order, with: unaired feed scenes, unaired Diary Rooms, the jury house, each finalist's case, relationship arcs, a week-by-week season recap and "The Road So Far" retrospectives. All of it comes from the season record.
- `node tools/sample.mjs <seed> <day>` prints a small sample (ceremonies, deliberation scenes, Diary Rooms, ten hours of feeds, an argument, friendship and romance) for review.

## Episodes (BB21 broadcast schedule)
Episodes follow the real 2019 order: Premiere Part 1 (move-in, Camp Director vote, the four banished),
Premiere Part 2 (Hit the Road and the Color Wars HOH), then Sunday (HOH aftermath, Whacktivities/twists,
nominations), Wednesday (Veto) and Thursday live shows (eviction plus the next HOH; endurance HOHs finish
on Sunday). Week 3's live show includes Camp Comeback, Week 10's contains the full double eviction, and
the season ends with Final HOH Part 1 and the Finale — 40 episodes in all. Each episode airs once the game
steps it covers have been played, and uses only that week's game pages, Live Feed scenes and Diary Rooms
recorded by then.

## Continuity and the season record
`js/game/continuity.js` derives, from the game's page log, who is physically in the house on any day
(including BB21's Camp Comeback rules) and when each twist is revealed. Every Live Feed entry,
Diary Room session and episode scene is validated against it before it is kept; a Camp Comeback
loser, an evictee or an unannounced twist can never enter the story. `js/social/feedmemory.js`
and `js/social/variety.js` track what the feeds have already said and re-word recycled lines.
