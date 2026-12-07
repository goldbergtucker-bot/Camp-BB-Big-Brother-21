[README.md](https://github.com/user-attachments/files/36002095/README.md)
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
  It also checks nomination motives and speeches. Episodes under 10,000 words are reported separately; uniqueness takes priority over length.
- `node tests/save-load.mjs`: saves seasons mid-week (days 17, 45 and 80) the way the app does, loads them, and plays them to the end.
- `node tests/ai-validation.mjs`: checks the AI request packet and that AI dialogue is rejected when it claims unknown information, names a twist early, uses someone not in the scene, recycles a line from earlier in the season, or uses a blacklisted expression (uses a mocked Worker; no API key needed).
- `node tests/feed-validation.mjs`: feeds deliberately broken data and failing generators through the pipeline, renders everything, and checks that nothing is blank, broken or crashing and that every problem is logged.
- `node tests/names.mjs`: a full season with first-name, last-name, nickname, duplicate-first-name and no-last-name houseguests. Checks the display names in all generated content, full names in formal results, the 5-6-5 placements, and that saves keep the settings.
- `node tests/profiles.mjs`: the expanded-profile cast on two seeds. Checks that profile details reach the feeds, the politics and religion rules, private disclosures, personality effects, romance settings, empty profiles, that different seeds give different conversations, and that politics and religion don't change game decisions.
- `node tests/dialogue-uniqueness.mjs 3 --report=uniqueness.md`: plays three complete seasons on different seeds and audits every houseguest line in the record from scratch. It fails on any exact duplicate, repeated expression, near-copy or blacklisted phrase, and writes a report with the location of each (week, day, feed/Diary Room/episode, speaker), the documented exceptions, and examples the registry stopped during generation.

Nomination motives live in `js/game/motives.js`: each HOH's private reason (personal, strategic, alliance or situational) is chosen from the real game record, and the public speech follows the HOH's style. It can differ from the private reason (pawns are told they are pawns), but it never contradicts it. The feeds' story ledger (`js/social/ledger.js`) keeps the same situation from recurring within a few days.

### Season-wide dialogue registry (no recycled dialogue)
Every houseguest line in the season goes through one registry (`js/narrative/registry.js`) **before** it is accepted. That covers Live Feeds, Diary Room sessions, episode-written lines (exit interviews, goodbye messages, jury house, recaps), nomination and replacement speeches, and AI-written dialogue. The registry never resets. Each line is split into sentences, and a sentence of five or more words is rejected if it:
1. contains a **blacklisted** stock expression, in any variant (`js/narrative/blacklist.js`: "lift a finger", "close/attached/tight since Day N", "it is what it is", "nothing personal" and others);
2. is an **exact duplicate** of an earlier sentence after normalization (case, punctuation, quotes, spacing, names and numbers);
3. shares a **six-word expression** with an earlier sentence (at least two content words), after synonyms are collapsed ("nobody" / "no one" / "not one of them" count as the same thing), so a synonym swap doesn't make a sentence new;
4. is a **near-copy**: 60% or more of its word triples match an earlier sentence.

Exceptions:
- Sentences under five words ("Okay.", "No way.", "Same, honestly.") and official ceremony wording ("I vote to evict X.", "This is the nomination ceremony.") are allowed.
- The same event shown again is not a repeat. This covers an episode replaying a feed scene or Diary Room session, a recap quoting a nomination speech, and a Diary Room session quoting what was said in the feed scene it's about.

When a line is rejected, the system tries, in order: the generator's own alternatives (different content, not a reworded tag line), the line minus the stale sentence (if what's left still says something), and then something the speaker could actually say in this scene (`js/social/rethink.js`: a real shared memory with the listener, their own reason about the person being discussed, a fact they learned and from whom, their latest competition). If nothing passes, the line is cut. An everyday scene left with nothing to say is replaced, and a game scene keeps its stage directions. Ceremony speeches try several versions of the HOH's real reason and fall back to the formal wording.

The registry is derived data: it's rebuilt from the save on load. `node tools/mine-repetition.mjs <seed> <day>` turns the registry off and lists the most repeated sentence shapes and expressions by source. It's how repetitive templates are found.

### Open-ended conversations and activities
`js/social/convo.js` builds conversations beat by beat from what the people in them have to talk about:
- their profile (hometown, job, family, why they're here, stories) and a fixed set of everyday particulars (a pet with a name, a first job, a fear, a hidden talent, a comfort food, what they miss);
- opinions they hold consistently (house debates);
- what each person has already learned about the others.

Conversations wander between linked topics. People join and leave, and an opinion can turn into a non-game argument (logged as irritation, sometimes a "squabble" conflict that a later scene apologizes for). Two allies left alone can slide into real game talk. Group conversations go around the room. Activities are invented from interests and knowledge: a quiz answered only from what each player has learned, someone's comfort food cooked from memory, a prank built on the target's real pet peeve.

`s.talk` remembers who knows what about whom, which debates each pair has had, and which follow-ups have been used. A pair that talks again picks up with something new (a follow-up, a callback to an inside joke, an apology), never the same conversation. Diary Rooms draw on these scenes, and episodes air them. With the AI Worker configured, these scenes are sent as ordered beats together with each speaker's already-used sentences, and the response is checked against the registry. `node tools/demo-open.mjs 40 2100 2137` prints real examples.

### Coverage
- Every feed hour from 10 AM to 4 AM gets at least one scene, except while the feeds are down for a competition, ceremony or live show (`simulateDay` in `js/social/scenes.js`).
- Episodes below 10,000 words are filled, in order, with: unaired feed scenes, unaired Diary Rooms, the jury house, each finalist's case, relationship arcs, a week-by-week season recap and "The Road So Far" retrospectives. All of it comes from the season record. **Uniqueness takes priority over length:** nothing is repeated to reach the word count, so offline episodes can come in under 10,000 words (see the test report).
- `node tools/sample.mjs <seed> <day>` prints a small sample for review.

### Names (js/core/names.js)
- Each houseguest has a first name, a last name, a "Goes by" choice (first name, last name or nickname) and an optional nickname. The id is always their identity; names are presentation only, and full names stay in the data.
- `resolveDisplayNames()` sets the display name (`nickname`). Every generator reads that one field, so a houseguest is called the same thing everywhere. If two people would be called the same thing, they get the initial of their last name ("Alex B." / "Alex C."), or a number if there's no last name. Older saves and casts are migrated without changing what anyone was called.
- `nameOf(s, id, ctx)`:
  - `'short'` gives the display name. It's used everywhere: Live Feeds, Diary Room, episode narration and dialogue, game pages, tables and labels.
  - `'full'` and `'formal'` give the full name. They're used only on the cast and profile screens and for official results: evictions, the winner, the runner-up, America's Favorite and the final placements.

### Final placements
`placementGrid()` in `js/ui/pages.js` lays the results out like BrantSteele's results screen:
- 5 / 6 / 5 for sixteen houseguests: winner to 5th, 6th to 11th, then 12th to 16th;
- centered rows;
- square portraits that aren't stretched;
- three centered lines under each portrait: full name, placement, and jury votes or eviction vote.
Other cast sizes keep five on the top and bottom rows where possible. On narrow screens the cells wrap three across in placement order.

### Expanded houseguest profiles
Everything is optional and edited in the Cast editor. The data lives in `h.profile`, `h.personality` and `h.romance`; defaults and suggestions come from `js/social/profile.js`.
- **Basics:** age, education, background.
- **Personality:** twelve 0–100 dimensions, plus communication style and conflict style. Blank values are derived from traits and stats, with a small personal offset.
- **Interests:** broad interests plus custom ones you type in.
- **Life experiences, preferences and habits, values and ambitions:** free text, one item per line, written in their own words.
- **Politics and religion:** optional, with willingness flags.
- **Romance:** whether they're interested at all, orientation, and crushes.

How the conversation engine (`js/social/convo.js`) uses them:
- Details you write take priority over invented ones.
- Personality decides who starts conversations and who spends time alone. It also drives teasing, sarcasm, misread jokes, interruptions, invitations, how hot an argument gets, and how each person ends it (confronting, compromising, holding a grudge, peacemaking).
- Insecurities and regrets are shared only with someone they're close to.
- Politics comes up only from someone who enjoys it and is willing to share, and others can decline. Religion comes up only from someone comfortable discussing it, and nobody argues about faith.
- Neither politics nor religion is an input to any game decision. A test changes every setting and gets the identical season.
- People discover common interests, make promises and call them in later. The memory tracks what each person has disclosed and who knows it.

### Live Feed validation (js/social/feedcheck.js)
Every entry is validated when it's generated, when a save is loaded, and when it's displayed. Problems are repaired where possible (invalid lines or speakers dropped, participants or timestamps rebuilt) and otherwise rejected and regenerated. A generator that throws is skipped. An hour with nothing valid shows the real state of the house, never an invented conversation.

A scene left with no dialogue shows as a one-line update instead of an empty expandable card. Every problem is logged with its cause in `s.feedLog`, or passed to `globalThis.__FEED_DEBUG` if that's set.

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
