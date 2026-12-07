// Season state creation and shared helpers used by the engine and twist modules.
import { makeRng, randomSeed } from '../core/rng.js';
import { deepClone } from '../core/util.js';
import { mindParams } from '../cast/traits.js';
import { buildMatrix } from '../social/relationships.js';
import { makeAlliance } from '../social/alliances.js';
import { initPopularity } from '../analytics/popularity.js';
import { seedBonds } from '../social/bonds.js';
import { buildProfile } from '../social/profile.js';
import { resolveDisplayNames } from '../core/names.js';
import { repairFeeds } from '../social/feedcheck.js';

export const STATE_VERSION = 2;

export const DEFAULT_SETTINGS = {
  americaVotes: 'simulate',      // 'simulate' (from popularity) | 'manual'
  afhEnabled: true,
  randomness: 1,                 // competition randomness multiplier (0.5–2)
  showStrategy: true,            // show behind-the-scenes HOH plans and reasons
  powersExpireOnEviction: true,
  oddsSims: 60,
  aiEndpoint: '',
};

export function emptyRecord() {
  return { hoh: [], pov: [], whack: [], other: [], appearances: 0, losses: 0, nominations: 0, nomWeeks: [], survivedBlock: 0, votesReceived: 0, votes: [], haveNot: [], hohDays: 0 };
}

export function newSeasonState({ setup, config, settings = {}, seed, name }) {
  const s0 = seed ?? randomSeed();
  const rng = makeRng(s0);
  const castArr = deepClone(setup.cast);
  resolveDisplayNames(castArr);
  const cast = Object.fromEntries(castArr.map(h => [h.id, h]));
  const s = {
    version: STATE_VERSION,
    id: 'season_' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36),
    name: name || config.name,
    configId: config.id,
    created: Date.now(),
    seed: s0,
    settings: { ...DEFAULT_SETTINGS, ...settings },
    order: castArr.map(h => h.id),
    cast,
    setupSnapshot: deepClone({ relationships: setup.relationships || {}, alliances: setup.alliances || [] }),
    hg: {}, memory: {},
    rel: null,
    alliances: [],
    powers: [],
    publicFacts: [],
    pages: [],
    weekIndex: 0,
    queue: [],
    weekState: null,
    weeks: [],
    departures: [],
    comeback: { open: true, members: [], done: false },
    whacktivity: { signups: null, reasons: {} },
    juryOrder: [],
    nomCeremonies: 0,
    popularity: {}, popHistory: [], popEvents: [],
    pending: null,
    finished: false,
    result: null,
    facts: [], factSeq: 0,
    feeds: [], socialDay: 0,
    episodes: {}, diaries: [],
    oddsHistory: [],
    flirtCount: {},
    fast: false,
    feedLog: [], bonds: {}, conflicts: [], profiles: {}, disclosures: {}, novelty: {}, guiltQueue: [], recentLines: {}, episodeList: [],
  };
  for (const id of s.order) {
    s.hg[id] = { status: 'active', placement: null, evictedWeek: null, record: emptyRecord(), evictionVote: null, departureNote: null };
    s.memory[id] = newMemory(cast[id]);
  }
  s.rel = buildMatrix(castArr, setup.relationships || {}, rng);
  seedBonds(s);
  for (const h of castArr) s.profiles[h.id] = buildProfile(h);
  s.alliances = (setup.alliances || []).map((a, i) => makeAlliance({ ...a, id: a.id || 'al_pre_' + i, day: 1, preset: true }));
  initPopularity(s);
  s.rngState = rng.state;
  Object.defineProperty(s, 'config', { value: config, enumerable: false, writable: true });
  return s;
}

export function newMemory(hg) {
  return { grudges: {}, debts: {}, log: [], mood: 0, params: mindParams(hg), pitches: {}, campaign: {}, secretsToTell: [] };
}

// Bring older saves up to the current shape.
export function migrate(s) {
  s.bonds ||= {}; s.conflicts ||= []; s.disclosures ||= {}; s.novelty ||= {}; s.guiltQueue ||= []; s.recentLines ||= {}; s.episodeList ||= [];
  // Names: older saves get first/last/display-name fields filled in from what they already had.
  resolveDisplayNames(s.cast || {});
  // Profiles: fill in any field added since the save was made, never overwriting what's there.
  s.profiles ||= {};
  for (const id of Object.keys(s.cast || {})) { const fresh = buildProfile(s.cast[id]); const cur = s.profiles[id] || {}; for (const k of Object.keys(fresh)) if (cur[k] === undefined) cur[k] = fresh[k]; s.profiles[id] = cur; }
  s.feedLog ||= [];
  // Feeds saved by older versions: broken or empty entries are repaired (and logged).
  if (s.feeds?.length) repairFeeds(s);
  s.facts ||= []; s.feeds ||= []; s.socialDay ||= 0; s.episodes ||= {}; s.diaries ||= []; s.oddsHistory ||= []; s.flirtCount ||= {};
  for (const id of Object.keys(s.memory || {})) { const m = s.memory[id]; m.pitches ||= {}; m.campaign ||= {}; m.secretsToTell ||= []; }
  s.version = STATE_VERSION;
  return s;
}

export function attachConfig(s, config) {
  migrate(s);
  Object.defineProperty(s, 'config', { value: config, enumerable: false, writable: true, configurable: true });
  return s;
}

export function weekCfg(s) { return s.config.weeks[s.weekIndex - 1]; }

export function addPage(s, type, title, data = {}) {
  const ws = s.weekState;
  const page = { idx: s.pages.length, week: s.weekIndex, day: ws?.day ?? 1, type, title, data };
  s.pages.push(page);
  return page;
}

export function fact(s, kind, subject, extra = {}) {
  s.publicFacts.push({ kind, subject, week: s.weekIndex, day: s.weekState?.day, ...extra });
}

export function houseSnapshot(s) {
  const ws = s.weekState || {};
  return s.order.map(id => {
    const h = s.hg[id];
    const tags = [];
    if (h.status === 'active') {
      if (ws.hoh === id) tags.push('HOH');
      if (ws.nominees?.includes(id)) tags.push('Nominee');
      if (ws.vetoHolder === id) tags.push(ws.diamond ? 'Diamond Veto' : 'Veto');
      if (ws.immune?.includes(id)) tags.push('Immune');
      if (ws.haveNots?.includes(id)) tags.push('Have-Not');
    }
    return { id, status: h.status, hoh: h.record.hoh.length, pov: h.record.pov.length, placement: h.placement, tags };
  });
}
