// Test G (save/load): save a season mid-week the way the app does (JSON round trip), load it,
// and finish the season. The loaded season must finish with the same structure and pass the
// continuity checks; episodes built before the save must still be there.
import { BB21 } from '../js/seasons/bb21.js';
import { defaultCast } from '../js/cast/defaults.js';
import { newSeasonState, attachConfig } from '../js/game/state.js';
import { proceed } from '../js/game/engine.js';
import { allEpisodes, refreshEpisodes } from '../js/narrative/episodes.js';
import { validateFeedEntry } from '../js/game/continuity.js';
let failures = 0;
const check = (c, m) => { if (!c) { failures++; console.log('FAIL: ' + m); } };
for (const stop of [17, 45, 80]) {
  let s = newSeasonState({ setup: { cast: defaultCast() }, config: BB21, seed: 300 + stop });
  while (!s.finished && s.socialDay < stop) proceed(s);
  const before = allEpisodes(s).length;
  s = attachConfig(JSON.parse(JSON.stringify(s)), BB21);
  refreshEpisodes(s);
  check(allEpisodes(s).length === before, `episodes survive a save at day ${stop}`);
  let guard = 0;
  while (!s.finished && guard++ < 400) proceed(s);
  check(s.finished, `season saved at day ${stop} finishes after loading`);
  check(allEpisodes(s).length === 40, `40 episodes after loading at day ${stop} (got ${allEpisodes(s).length})`);
  const winner = Object.keys(s.hg).find(id => s.hg[id].status === 'winner');
  check(!!winner, `a winner is crowned after loading at day ${stop}`);
  let bad = 0; for (const f of s.feeds) for (const e of f.entries) bad += validateFeedEntry(s, e, f.day).length;
  check(bad === 0, `no continuity problems after loading at day ${stop} (${bad})`);
  console.log(`saved at day ${stop}: finished, ${allEpisodes(s).length} episodes, winner ${winner && s.cast[winner].nickname}`);
}
console.log(failures ? `${failures} failure(s)` : 'Save/load: all checks passed');
process.exit(failures ? 1 : 0);
