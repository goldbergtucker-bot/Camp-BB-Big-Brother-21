// TV episodes, cut on the real Big Brother 21 broadcast schedule.
//
//   Premiere Part 1  — move-in, introductions, the Camp Director twist and vote, the four banished
//   Premiere Part 2  — Hit the Road (the Night 1 departure) and the Color Wars HOH
//   Sunday           — HOH aftermath (or the finish of an endurance HOH), Whacktivities and other
//                      twists, HOH deliberation, the nomination ceremony
//   Wednesday        — Veto player picks, the Veto competition, Veto deliberation, the Veto meeting
//   Thursday (live)  — campaigning, the live vote and exit interview, then the next HOH (endurance
//                      HOHs start live and finish on Sunday). Week 3's live show also airs Camp
//                      Comeback; Week 10's live show contains the whole double eviction.
//   Final HOH Part 1 — its own episode; the Finale airs Parts 2 and 3, the final eviction and the jury.
//
// An episode is edited only from what happened: game pages, Live Feed scenes from the days it
// covers, and Diary Room sessions recorded from each houseguest's own knowledge. An episode airs
// once every game step it covers has been played, and is never rewritten afterwards — the live
// show only gains its HOH segment once that competition has been played.
import { makeRng } from '../core/rng.js';
import { nameOf } from '../core/names.js';
import { checkLine, registerLine, noteRejection, pruneLine } from './registry.js';
import { listNames } from '../core/util.js';
import { getRel } from '../social/relationships.js';
import { bond, classify } from '../social/bonds.js';
import { openConflicts, toYou } from '../social/conflicts.js';
import { believesTargeted } from '../social/knowledge.js';
import { threatOf, activeIds, reasonFor as reasonOf } from '../game/minds.js';
import { diarySession } from './diary.js';
import { inHouse, validateDiary, validateFeedEntry, timeline } from '../game/continuity.js';
import { compScene } from './compplay.js';
import { styleOf } from './phrases.js';
import { caseAgainst, voicedReason } from '../game/case.js';
import { relationshipNotes, grievanceNote } from './recall.js';
import { bestMemory, memoryOf } from '../social/history.js';

const n = (s, id) => s.cast[id]?.nickname || '?';
// Display names everywhere; full names only for official results (js/core/names.js).
const N = (s, id) => nameOf(s, id, 'short');
const F = (s, id) => nameOf(s, id, 'formal');
const cfgOf = (s, w) => s.config.weeks[w - 1];

// ---------------------------------------------------------------------------------------------
// Map each game page to the season step that produced it.
const PAGE_STEP = (p) => {
  if (p.type === 'competition') {
    if (p.title === 'HoH Competition') return 'hoh';
    if (p.title === 'PoV Competition') return 'pov';
    if (p.title === 'Camp Comeback') return 'campComeback';
    if (p.title === 'Luxury Competition') return 'luxury';
    const m = p.title.match(/Final HoH Part (\d)/); if (m) return 'finalHoh' + m[1];
  }
  return ({ campDirector: 'campDirectorVote', banishSelect: 'banishSelect', banishment: 'hitTheRoad', nightmare: 'nominations', whacktivity: 'whacktivity' })[p.type] || p.type;
};
function pagesByStep(s, w) {
  const cfg = cfgOf(s, w); if (!cfg) return [];
  const out = cfg.steps.map(() => []);
  let ptr = 0;
  for (const p of s.pages) {
    if (p.week !== w) continue;
    const st = PAGE_STEP(p);
    let j = ptr;
    while (j < cfg.steps.length && !(cfg.steps[j] === st || cfg.steps[j].startsWith(st + ':'))) j++;
    if (j < cfg.steps.length) { out[j].push(p); ptr = j; }
  }
  return out;
}
function stepDone(s, w, i) {
  if (s.finished || s.weekIndex > w) return true;
  if (s.weekIndex < w) return false;
  return i < cfgOf(s, w).steps.length - (s.queue?.length ?? 0);
}

// Whether a week's HOH competition airs on the previous Thursday's live show.
function hohLive(s, w) {
  const c = cfgOf(s, w), p = cfgOf(s, w - 1);
  if (!c || !p || w < 2) return false;
  if (c.doubleEviction || c.finalHoh || c.finale || p.doubleEviction || p.steps.includes('campComeback')) return false;
  return c.steps.includes('hoh');
}

// The broadcast schedule: which steps each episode covers.
function planEpisodes(s) {
  const specs = [];
  const weeks = s.config.weeks;
  for (const cfg of weeks) {
    const w = cfg.n, S = cfg.steps;
    const idx = (name, from = 0) => S.findIndex((x, i) => i >= from && (x === name || x.startsWith(name + ':')));
    if (cfg.doubleEviction || cfg.finale) continue;       // aired inside another episode
    if (cfg.finalHoh) {
      specs.push({ key: `w${w}-fhoh1`, store: w, w, kind: 'finalHoh1', title: 'Final Head of Household, Part 1', steps: [[w, S.map((x, i) => i).filter(i => S[i] === 'houseStatus' || S[i] === 'finalHoh1')]] });
      const fin = weeks.find(x => x.finale);
      specs.push({ key: `w${fin.n}-finale`, store: fin.n, w, kind: 'finale', title: 'The Finale', steps: [[w, S.map((x, i) => i).filter(i => ['finalHoh2', 'finalHoh3', 'finalEviction'].includes(S[i]))], [fin.n, fin.steps.map((x, i) => i)]] });
      continue;
    }
    const iHoh = idx('hoh'), iVS = idx('vetoSelections'), iVC = idx('vetoCeremony');
    const range = (a, b) => Array.from({ length: Math.max(0, b - a) }, (_, k) => a + k);
    const live = range(iVC + 1, S.length);
    const next = cfgOf(s, w + 1);
    const liveSpec = { key: `w${w}-live`, store: w, w, kind: 'live', title: `${cfg.label}: Live Eviction`, steps: [[w, live]], tailHoh: hohLive(s, w + 1) ? w + 1 : null };
    if (next?.doubleEviction) { liveSpec.steps.push([next.n, next.steps.map((x, i) => i)]); liveSpec.title = `${cfg.label}: Live Double Eviction`; liveSpec.de = next.n; liveSpec.tailHoh = null; }
    if (S.includes('campComeback')) liveSpec.title = `${cfg.label}: Live Eviction & Camp Comeback`;
    const wed = range(iVS, iVC + 1); if (idx('luxury') >= 0) wed.unshift(idx('luxury'));
    if (w === 1) {
      specs.push({ key: 'w1-p1', store: 1, w, kind: 'premiere1', title: 'Premiere, Part 1: The Camp Director', steps: [[1, range(0, idx('banishSelect') + 1)]] });
      specs.push({ key: 'w1-p2', store: 1, w, kind: 'premiere2', title: 'Premiere, Part 2: Hit the Road', steps: [[1, range(idx('hitTheRoad'), iHoh + 1)]] });
      specs.push({ key: 'w1-sun', store: 1, w, kind: 'sunday', title: 'Week 1: Whacktivities & Nominations', steps: [[1, range(iHoh + 1, iVS).filter(i => S[i] !== 'luxury')]] });
    } else {
      specs.push({ key: `w${w}-sun`, store: w, w, kind: 'sunday', title: `${cfg.label}: Head of Household & Nominations`, steps: [[w, range(iHoh, iVS).filter(i => S[i] !== 'luxury' && S[i] !== 'houseStatus')]], hohWeek: w, hohWasLive: hohLive(s, w) });
    }
    specs.push({ key: `w${w}-wed`, store: w, w, kind: 'wednesday', title: `${cfg.label}: Power of Veto`, steps: [[w, wed]] });
    specs.push(liveSpec);
  }
  return specs;
}

// ---------------------------------------------------------------------------------------------
// Episode builder context
function makeCtx(s, spec, rng) {
  const parts = spec.steps.map(([w, steps]) => { const by = pagesByStep(s, w); return steps.flatMap(i => by[i] || []); });
  const pages = parts.flat();
  const coreDays = pages.filter(p => p.week === spec.w).map(p => p.day);
  const prevEnd = s.epCursor?.[spec.w] ?? (cfgOf(s, spec.w).startDay - 1);
  const to = coreDays.length ? Math.max(...coreDays) : prevEnd;
  const ctx = { s, rng, spec, pages, segs: [], highlights: [], used: (s.epUsed ||= {}), featured: (s.epFeatured ||= {}), from: prevEnd + 1, to, week: spec.w, aired: new Set(), usedLines: new Set(), sigs: new Set() };
  return ctx;
}
const page = (ctx, type, pred = () => true) => ctx.pages.find(p => p.type === type && pred(p));
const pagesOf = (ctx, type, pred = () => true) => ctx.pages.filter(p => p.type === type && pred(p));
// Every houseguest line an episode writes itself (not a Live Feed scene or Diary Room session
// it is showing again — those carry `ref` — and not a ceremony speech quoted from the record,
// marked `q`) goes through the season-wide registry before it airs. A line that fails is cut;
// a segment left with nothing in it is not aired.
const tidyT = (t) => typeof t === 'string' ? t.replace(/(\b[A-Z])\.\.(?!\.)/g, '$1.') : t;
const push = (ctx, seg) => {
  if (!seg) return;
  if (seg.text) seg.text = tidyT(seg.text);
  if (seg.summary) seg.summary = tidyT(seg.summary);
  if (seg.paras) seg.paras = seg.paras.map(tidyT);
  if (seg.lines && seg.ref === undefined && !ctx.s.fast) {
    const i = ctx.segs.length, keep = [];
    seg.lines.forEach((l, j) => {
      const str = typeof l === 'string', t = str ? l : l?.t, sp = str ? seg.id : l?.sp;
      if (!t || !sp || (!str && l.q)) { keep.push(l); return; }
      const prov = { src: 'episode', event: `ep:${ctx.spec.key}:${i}#${j}`, scope: `ep:${ctx.spec.key}`, speaker: sp, day: ctx.to, week: ctx.week, seg: seg.title || seg.k };
      const r = checkLine(ctx.s, t, prov);
      const y = r ? pruneLine(ctx.s, t, prov)?.text : t;
      if (!y) return;
      registerLine(ctx.s, y, prov); keep.push(str ? y : { ...l, t: y });
    });
    if (!keep.length && !seg.paras?.length && !seg.summary) return;
    seg.lines = keep;
  }
  ctx.segs.push(seg);
};
const narr = (ctx, text) => push(ctx, { k: 'narration', text });
const host = (ctx, text) => push(ctx, { k: 'host', text });
const act = (ctx, title) => push(ctx, { k: 'act', title });
const cliff = (ctx, text) => push(ctx, { k: 'cliff', text });
const event = (ctx, title, o) => push(ctx, { k: 'event', title, ...o });

// Live Feed scenes from the days this episode covers.
function feedPool(ctx, from = Math.max(ctx.from, ctx.lo ?? -1), to = Math.min(ctx.to, ctx.hi ?? 999), week = ctx.week) {
  const out = [];
  for (const f of ctx.s.feeds) {
    if (f.week !== week || f.day < from || f.day > to) continue;
    f.entries.forEach((e, i) => { const key = f.day + ':' + i; if (!ctx.used[key] && !(e.airedIn && e.airedIn !== ctx.spec.key)) out.push({ e, day: f.day, i, key }); });
  }
  return out;
}
function sig(x) { return (x.e.activity || x.e.type) + ':' + (x.e.who || []).slice().sort().join(','); }
function airScene(ctx, x, intro) {
  if (!x || ctx.used[x.key]) return false;
  if (ctx.sigs.has(sig(x))) { ctx.used[x.key] = true; return false; }
  ctx.sigs.add(sig(x));
  ctx.used[x.key] = true;
  x.e.airedIn = ctx.spec.key;
  if (intro) narr(ctx, intro);
  // The scene's dialogue stays in the feed record (s.feeds); the episode keeps a reference to it,
  // so the feed and the broadcast can never disagree about what was said.
  push(ctx, { k: 'scene', day: x.day, hour: x.e.hour, time: x.e.time, where: x.e.where && x.e.where !== 'house' && x.e.where !== 'private' ? x.e.where : null, who: (x.e.who || []).slice(0, 6), summary: x.e.summary, ref: { day: x.day, i: x.i } });
  return true;
}

// Every scene the feeds caught in this part of the episode that hasn't aired yet, in the order it
// happened, grouped by day — with the Diary Room session a participant recorded about that very
// moment, when there is one. This is what makes a full episode: the whole story of those days,
// not a handful of highlights.
const SKIP_UPDATE = new Set(['routine', 'event']);
function airRemaining(ctx) {
  const s = ctx.s;
  const pool = feedPool(ctx).filter(x => !(x.e.type === 'update' && SKIP_UPDATE.has(x.e.kind)) && !ctx.sigs.has(sig(x)))
    .sort((a, b) => a.day - b.day || a.e.hour - b.e.hour);
  let curDay = null;
  // A long episode leaves the everyday scenes from the last day of its window for the next
  // episode (whose window starts there), instead of over-filling this one.
  const EVERYDAY = new Set(['activity', 'personal', 'group', 'chat', 'cooking', 'workout', 'hangout', 'joke', 'smalltalk', 'solo', 'chores', 'friendship', 'emotional', 'flirt']);
  for (const x of pool) {
    if (EVERYDAY.has(x.e.type) && x.day >= ctx.to && ctx.spec.kind !== 'finale' && words(s, ctx.segs) > EP_MIN_WORDS * 1.12) continue;
    if (x.day !== curDay) {
      curDay = x.day;
      act(ctx, `Day ${x.day}${ctx.dayTitles?.[x.day] ? ' — ' + ctx.dayTitles[x.day] : ''}`);
    }
    if (!airScene(ctx, x)) continue;
    const d = s.diaries.find(dd => !dd.aired && dd.day === x.day && dd.sceneHour === x.e.hour && (x.e.who || []).includes(dd.id) && !validateDiary(s, dd).length);
    if (d) { d.aired = ctx.spec.key; ctx.aired.add(d.id + d.moment); push(ctx, { k: 'dr', id: d.id, lines: d.lines, ref: s.diaries.indexOf(d) }); }
  }
}
function bestScene(ctx, pred, score = x => x.e.drama) {
  return feedPool(ctx).filter(x => !ctx.sigs.has(sig(x))).filter(pred).sort((a, b) => score(b) - score(a))[0];
}

// Diary Room: prefer a session recorded at the time; otherwise record one now (it reflects only
// what this houseguest knows at this point in the week).
function airDiary(ctx, id, moment, extra = {}, opts = {}) {
  const s = ctx.s;
  if (!id || !s.cast[id] || ctx.aired.has(id + moment)) return false;
  // Inside a section that ends before the episode's last event, only sessions recorded by then
  // may air — a session recorded later could know things that hadn't happened yet.
  const limit = Math.min(ctx.to, ctx.hi ?? 999);
  const early = limit < ctx.to || !!ctx.strict;
  // Sessions recorded after a later event (a mourning session, a vote-day session) never air before it.
  const ok = x => x.id === id && !x.aired && x.week === ctx.week && (x.day ?? 0) >= ctx.from - 1 && (x.day ?? 0) <= limit && !['evictedAlly', 'finalist'].includes(x.moment) && !x.voteDay && (x.moment === moment || x.sceneHour === undefined || true);
  let d = (opts.fresh && !early) ? null
    : s.diaries.find(x => ok(x) && x.moment === moment && (!extra.about || !x.about || x.about === extra.about))
      || ((early || opts.anyMoment) ? s.diaries.filter(x => ok(x) && (x.moment === 'storyline' || x.moment === 'general' || opts.anyMoment)).sort((a, b) => (b.about === extra.about) - (a.about === extra.about))[0] : null);
  if (!d) {
    if (opts.recordedOnly || early) return false;
    // A new session can only be recorded by someone still in the house now.
    if (!inHouse(s, id, limit) || s.hg[id]?.status !== 'active') return false;
    d = diarySession(s, ctx.rng, id, moment, extra);
    d.day = limit; d.week = ctx.week; d.forBroadcast = true; d.pageIdx = s.pages.length;
    if (!d.lines.length || validateDiary(s, d).length) return false;
    s.diaries.push(d);
  }
  d.aired = ctx.spec.key;
  ctx.aired.add(id + moment);
  push(ctx, { k: 'dr', id, lines: d.lines, ref: s.diaries.indexOf(d) });
  return true;
}

// ---------------------------------------------------------------------------------------------
// Storylines: the episode follows people, not just results.
function conflictStory(ctx) {
  const s = ctx.s;
  const pool = feedPool(ctx).filter(x => x.e.type === 'conflict' && x.e.conflictId);
  if (!pool.length) return false;
  const by = {};
  for (const x of pool) (by[x.e.conflictId] ||= []).push(x);
  const cid = Object.keys(by).sort((a, b) => by[b].reduce((t, x) => t + x.e.drama, 0) - by[a].reduce((t, x) => t + x.e.drama, 0))[0];
  const c = s.conflicts.find(x => x.id === cid);
  if (!c || !s.cast[c.a] || !s.cast[c.b]) return false;
  const beats = by[cid].sort((a, b) => a.day - b.day || a.e.hour - b.e.hour);
  const rank = { publicFight: 5, privateConfrontation: 4, apology: 3, liarExposed: 3, aftermath: 2, coldShoulder: 1 };
  const key = beats.slice().sort((a, b) => (rank[b.e.beat] || 0) - (rank[a.e.beat] || 0) || b.e.drama - a.e.drama).slice(0, 2).sort((a, b) => a.day - b.day || a.e.hour - b.e.hour);
  const A = n(s, c.a), B = n(s, c.b);
  if (!ctx.featured[cid]) {
    narr(ctx, `It started on Day ${c.cause.day}, when ${c.causes[0].full}. ${A} took it personally. ${B}'s version: "${cap(c.bSays)}."`);
  } else {
    narr(ctx, rng1(ctx, [`The feud between ${A} and ${B} isn't over.`, `${A} and ${B} still haven't settled things.`, `Meanwhile, ${A} is still stewing about ${B}.`]));
  }
  ctx.featured[cid] = (ctx.featured[cid] || 0) + 1;
  airScene(ctx, key[0]);
  airDiary(ctx, c.a, 'storyline', { about: c.b });
  if (key[1]) airScene(ctx, key[1], key[1].e.beat === 'publicFight' ? 'Then it boils over in front of everyone.' : null);
  if (ctx.rng.chance(0.6)) airDiary(ctx, c.b, 'storyline', { about: c.a });
  if (c.stage === 'forgiven' || (c.apologies?.length && c.apologies[c.apologies.length - 1].accepted)) narr(ctx, `They've made peace — on the surface. Neither of them has forgotten.`);
  ctx.highlights.push(`${A} and ${B} clashed`);
  return true;
}

function bondStory(ctx) {
  const s = ctx.s;
  const types = ['friendship', 'personal', 'flirt', 'emotional'];
  const x = bestScene(ctx, y => types.includes(y.e.type) && (y.e.who || []).length >= 2 && (y.e.who || []).every(i => s.hg[i]?.status === 'active'), y => y.e.drama + (y.e.type === 'friendship' ? 1 : 0) + (y.e.type === 'flirt' ? 0.8 : 0) + ctx.rng.float(0, 1));
  if (!x) return false;
  const [a, b] = x.e.who;
  let k = classify(s, a, b).kind;
  if (x.e.type === 'flirt') k = getRel(s, b, a).aff > 45 && bond(s, b, a).romance > 20 ? 'romantic' : 'unrequited';
  const A = n(s, a), B = n(s, b);
  const frame = {
    fun: `${A} and ${B} aren't an alliance on paper. They just make each other laugh — and in this house, that counts for a lot.`,
    confidant: `${A} and ${B} have quietly become each other's person. The conversations between them aren't about the game.`,
    strategic: `${A} and ${B} have each other's backs in the game. Whether there's more to it than that is another question.`,
    romantic: `Something is happening between ${A} and ${B}, and the whole house has noticed.`,
    unrequited: `${A} has feelings for ${B}. ${B} might not feel the same way.`,
    wounded: `${A} and ${B} were close — until something broke. They're still trying to find their way back.`,
    rival: `${A} and ${B} don't like each other. They're stuck in the same house anyway.`,
  }[k] || (x.e.type === 'emotional' ? `Not every day in the house is about the game.` : `Away from the game, ${A} and ${B} find a quiet moment.`);
  narr(ctx, frame);
  airScene(ctx, x);
  airDiary(ctx, a, 'storyline', { about: b });
  // follow the same pair a little further if the feeds caught more of them
  const more = bestScene(ctx, y => y !== x && (y.e.who || []).length <= 3 && (y.e.who || []).includes(a) && (y.e.who || []).includes(b) && (y.day > x.day || (y.day === x.day && y.e.hour > x.e.hour)), y => y.e.drama + ctx.rng.float(0, 1));
  if (more) { airScene(ctx, more, more.e.hour >= 19 || more.e.hour < 4 ? rng1(ctx, [`That night, ${A} and ${B} find each other again.`, `Late that night, it's ${A} and ${B} again.`]) : rng1(ctx, [`Later, the two of them pick it back up.`, `It isn't the last time they talk.`, `A little later, ${A} and ${B} are together again.`])); if (ctx.rng.chance(0.7)) airDiary(ctx, b, 'storyline', { about: a }); }
  ctx.highlights.push(k === 'romantic' ? `${A} and ${B} grew closer` : `${A} and ${B} bonded`);
  return true;
}

function strategyStory(ctx, focus) {
  const s = ctx.s;
  const x = bestScene(ctx, y => ['alliance', 'allianceForm', 'final2', 'strategy', 'leak', 'gossip', 'paranoia'].includes(y.e.type) && (!focus || (y.e.who || []).includes(focus) || y.e.target === focus), y => y.e.drama + (y.e.type === 'leak' ? 1.5 : 0) + (y.e.type === 'allianceForm' ? 1 : 0) + ctx.rng.float(0, 0.8));
  if (!x) return false;
  const lead = x.e.type === 'allianceForm' ? `A new alliance is born.` : x.e.type === 'leak' ? `Information is about to change hands.` : x.e.type === 'final2' ? `Two houseguests make a quiet promise.` : x.e.type === 'gossip' ? `Word travels fast in this house.` : rng1(ctx, [`Behind closed doors, the game never stops.`, `Elsewhere in the house, plans are forming.`]);
  narr(ctx, lead);
  airScene(ctx, x);
  const who = x.e.who?.[0], other = x.e.who?.[1];
  if (who) airDiary(ctx, who, 'general', {}, { anyMoment: true });
  if (x.e.target && ctx.s.hg[x.e.target]?.status === 'active' && !(x.e.who || []).includes(x.e.target)) {
    const t2 = bestScene(ctx, y => (y.e.who || []).includes(x.e.target) && y.day >= x.day && ['strategy', 'paranoia', 'emotional', 'campaign', 'personal', 'friendship'].includes(y.e.type));
    narr(ctx, `${n(ctx.s, x.e.target)} has no idea ${n(ctx.s, x.e.target)}'s name just came up.`);
    if (t2) airScene(ctx, t2);
  } else if (other && ctx.rng.chance(0.5)) airDiary(ctx, other, 'storyline', { about: who });
  return true;
}

function lightMoment(ctx) {
  const x = bestScene(ctx, y => ['activity', 'group', 'convo', 'groupTalk', 'invented'].includes(y.e.type) && (y.e.lines || []).filter(l => l.sp).length >= 2, y => (y.e.fun || 0) + y.e.drama + (y.e.notes?.some(q => q.fight || q.apology || q.cooked || q.game) ? 3 : 0) + (['convo', 'groupTalk', 'invented'].includes(y.e.type) ? 1.5 : 0) + ctx.rng.float(0, 2));
  if (!x) return false;
  airScene(ctx, x, rng1(ctx, [`Meanwhile, at camp...`, `Not everything in the house is life or death.`, `For a few minutes, nobody is thinking about the game.`]));
  return true;
}

const rng1 = (ctx, arr) => { const o = arr.filter(x => !ctx.usedLines.has(x)); const p = ctx.rng.pick(o.length ? o : arr); ctx.usedLines.add(p); return p; };
// Only air feed scenes from a slice of the episode's days (so nothing airs before the event it follows).
function during(ctx, lo, hi, fn, strict = false, fill = !strict) { const a = ctx.lo, b = ctx.hi, c = ctx.strict; ctx.lo = lo; ctx.hi = hi; ctx.strict = strict || c; try { const r = fn(); if (fill) airRemaining(ctx); return r; } finally { ctx.lo = a; ctx.hi = b; ctx.strict = c; } }

// One or two houseguests react to an event in the Diary Room, chosen by how strongly they feel
// about the person at the center of it (an ally relieved, a rival worried).
function reactions(ctx, subject, max = 2, exclude = []) {
  const s = ctx.s;
  if (!subject || !s.cast[subject]) return;
  const pool = activeIds(s).filter(x => x !== subject && !exclude.includes(x));
  const feel = x => Math.abs(getRel(s, x, subject).aff) + bond(s, x, subject).betrayal + bond(s, x, subject).intimacy / 2;
  // Sessions recorded right after the event, about this person, come first.
  const recorded = ctx.s.diaries.filter(d => !d.aired && d.about === subject && d.moment === 'storyline' && d.week === ctx.week && d.day >= ctx.from && d.day <= Math.min(ctx.to, ctx.hi ?? 999) && d.sceneHour === undefined && pool.includes(d.id));
  let k = 0;
  for (const d of recorded.sort((a, b) => feel(b.id) - feel(a.id))) { if (k >= Math.max(max, 12)) break; if (ctx.aired.has(d.id + 'react' + subject)) continue; d.aired = ctx.spec.key; ctx.aired.add(d.id + 'react' + subject); push(ctx, { k: 'dr', id: d.id, lines: d.lines, ref: ctx.s.diaries.indexOf(d) }); k++; }
  const picks = pool.sort((a, b) => feel(b) - feel(a)).slice(0, 4);
  for (const x of ctx.rng.shuffle(picks)) { if (k >= max) break; if (airDiary(ctx, x, 'storyline', { about: subject }, { fresh: true })) k++; }
}

function storylines(ctx, count) {
  const order = ctx.rng.shuffle([conflictStory, bondStory, strategyStory, bondStory, conflictStory]);
  let done = 0;
  const packs = [];
  for (const f of order) {
    if (done >= count) break;
    const saved = ctx.segs; ctx.segs = [];
    const ok = f(ctx);
    const segs = ctx.segs; ctx.segs = saved;
    if (ok) { done++; packs.push(segs); }
  }
  // Air the storylines in the order they happened.
  const when = segs => { const sc = segs.find(g => g.k === 'scene'); return sc ? sc.day * 100 + (sc.hour || 0) : 1e9; };
  packs.sort((a, b) => when(a) - when(b)).forEach(segs => ctx.segs.push(...segs));
  return done;
}

// ---------------------------------------------------------------------------------------------
// Speeches
const IRREG = { has: 'have', is: 'am', does: 'do', "doesn't": "don't", "isn't": "am not", "hasn't": "haven't", would: 'would', "can't": "can't", could: 'could', will: 'will' };
const firstPerson = (r) => { const m = r.match(/^(\S+)(.*)$/); if (!m) return r; const v = m[1]; const fv = IRREG[v] || (/ies$/.test(v) ? v.slice(0, -3) + 'y' : /(ch|sh|x|ss)es$/.test(v) ? v.slice(0, -2) : /s$/.test(v) ? v.slice(0, -1) : v); return 'I ' + fv + m[2]; };
function toYouReason(s, reason, target) {
  const X = n(s, target);
  let r = reason.replace(new RegExp(`\\b${X}'s\\b`, 'g'), 'your').replace(new RegExp(`\\b${X}\\b`, 'g'), 'you');
  if (/^ran against/.test(r)) return `you ran against me for Camp Director`;
  r = firstPerson(r).replace(/\bthem\b/g, 'me');
  return r;
}
function goalLine(s, id) {
  const w = s.profiles?.[id]?.whyWin;
  return w ? `I came here ${w}.` : `I came here to win.`;
}

function nominationSpeech(s, rng, hoh, x, plan) {
  const X = n(s, x);
  if (plan?.backdoor) return rng.pick([`${X}, this is strategic. I'm not targeting you.`, `${X}, I need you to trust me this week. You're not the one I want gone.`]);
  if (plan?.target === x) return rng.pick([`${X}, ${toYouReason(s, plan.reason || 'is a threat', x)}. I have to play my own game.`, `${X}, I think you'd do the same thing to me. ${toYouReason(s, plan.reason || '', x) ? cap(toYouReason(s, plan.reason, x)) + '.' : ''}`]);
  if (getRel(s, hoh, x).aff > 30) return `${X}, this is the hardest thing I've had to do in here. It's a game move, not a personal one.`;
  return rng.pick([`${X}, you and I have never really connected, and I have to protect myself.`, `${X}, I just don't know where I stand with you.`, `${X}, you're a strong player, and that scares me.`]);
}
const cap = (t) => t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
const SELF = { manipulative: 'good at reading people', lazy: 'laid-back', vindictive: 'someone who never forgets', deceptive: 'a great bluffer', confrontational: 'someone who says what everyone is thinking', arrogant: 'confident', paranoid: 'observant', superfan: 'a superfan', 'passive-aggressive': 'polite — mostly', awkward: 'a little awkward', sarcastic: 'sarcastic', flirtatious: 'a flirt', emotional: 'emotional', shy: 'quiet until you get to know me', introverted: 'an introvert', hothead: 'passionate', stubborn: 'determined' };

function plea(s, rng, id, holder) {
  const H = n(s, holder);
  const st = styleOf(s.cast[id]);
  if (getRel(s, id, holder).aff > 35) return `${H}, you know where my heart is. I'd love for you to use it on me, but I'll understand either way.`;
  if (st === 'cocky' || st === 'blunt') return `${H}, use it on me. I'm a vote for you next week, and you know I keep my word.`;
  if (st === 'awkward' || st === 'hesitant') return `Um. ${H}, I'd really appreciate it if you used it on me. That's... that's it.`;
  return `${H}, I'd love it if you'd use the Veto on me. I'll be loyal to you the rest of the summer.`;
}

function voteReason(s, rng, v, tgt, keep) {
  const T = n(s, tgt), K = n(s, keep);
  const c = (s.conflicts || []).find(x => x.a === v && x.b === tgt);
  if (c) return `I'm voting to evict ${T}. ${T} ${c.aSays}, and I haven't forgotten.`;
  const al = s.alliances.find(a => a.active && a.members.includes(v) && a.members.includes(keep));
  if (al) return rng.pick([`${K} is in ${al.name} with me. I'm not breaking that up tonight. ${T} goes.`, `My people come first. ${K} is my people. Sorry, ${T}.`]);
  if (getRel(s, v, keep).aff - getRel(s, v, tgt).aff > 25) return rng.pick([`It comes down to who I trust more, and that's ${K}. Easy call.`, `${K} has been straight with me since day one. ${T} hasn't.`]);
  if (getRel(s, v, tgt).aff > 30) return rng.pick([`Voting out ${T} is going to hurt. But ${T} is a bigger threat than ${K}, and I have to play with my head.`, `I like ${T}. I do. But I can't keep ${T} and still win this game.`]);
  if (threatOf(s, tgt).total > threatOf(s, keep).total + 0.04) return rng.pick([`${T} is the bigger threat. Keep ${T}, and ${T} wins the next comp and comes after us.`, `If ${T} stays, ${T} gets stronger. I'm not giving ${T} that chance.`]);
  return rng.pick([`The house is going one way, and I'm not going to be the lone vote.`, `I don't have a problem with ${T}. But I'm not going to stick my neck out either.`, `Honestly? ${K} is easier to beat later. That's the whole reason.`]);
}
function finalSpeech(s, rng, id, other) {
  const allies = activeIds(s).filter(x => x !== id && x !== other && (getRel(s, id, x).aff > 40 || bond(s, id, x).strategic > 30)).slice(0, 2);
  const parts = [rng.pick([`Thank you, Julie. Hi, Mom!`, `First, to my family at home — I love you.`, `I want to start by saying thank you to everyone in this house.`])];
  parts.push(goalLine(s, id));
  if (allies.length) parts.push(`${listNames(allies.map(x => n(s, x)))}, I've had your back from the start, and I'm asking you to have mine tonight.`);
  else parts.push(`I know I haven't always been on the right side of every conversation, but I've been honest with you.`);
  if (getRel(s, id, other).aff > 35) parts.push(`${n(s, other)}, whatever happens, I love you.`);
  else if (getRel(s, id, other).aff < -15) parts.push(`Keep me, and I'll be a vote for you. Keep ${n(s, other)}, and you're keeping a problem.`);
  parts.push(`Please vote to keep me. Thank you.`);
  return parts.join(' ');
}

// ---------------------------------------------------------------------------------------------
// Episode types
function recap(ctx) {
  const s = ctx.s;
  const prev = allEpisodes(s).filter(e => e.key !== ctx.spec.key).pop();
  if (!prev) return;
  const hl = (prev.highlights || []).slice(-3);
  if (hl.length) narr(ctx, `Previously on Big Brother: ${hl.map(cap).join('. ')}.`);
}

function premiere1(ctx) {
  const { s, rng } = ctx;
  const ids = Object.keys(s.cast);
  narr(ctx, `This summer, sixteen strangers are packing their bags for camp. Bunk beds, a lake, a mess hall and a hammock — and $500,000 at the end of it. Welcome to Camp BB.`);
  act(ctx, 'Move-In');
  const order = rng.shuffle(ids.slice());
  const groups = [order.slice(0, 4), order.slice(4, 8), order.slice(8, 12), order.slice(12, 16)];
  const day1 = feedPool(ctx, 1, 2).sort((a, b) => a.day - b.day || a.e.hour - b.e.hour);
  const arrived = new Set();
  groups.forEach((g, gi) => {
    g.forEach(x => arrived.add(x));
    narr(ctx, `${gi === 0 ? 'The first four campers walk through the gates' : gi === 3 ? 'The final four campers arrive' : 'The next group arrives'}: ${listNames(g.map(x => N(s, x)))}.`);
    for (const id of g) {
      const p = s.profiles?.[id] || {};
      const story = (p.stories || []).find(x => x.depth === 1);
      const traits = (s.cast[id].traits || []).slice(0, 2).map(t0 => SELF[t0] || t0).join(' and ');
      const intro = [`I'm ${n(s, id)}${p.occupation ? `, I'm ${/^[aeiou]/i.test(p.occupation) ? 'an' : 'a'} ${p.occupation}` : ''}${p.hometown ? ` from ${p.hometown}` : ''}.`, traits ? `People say I'm ${traits}.` : '', story ? story.text : '', goalLine(s, id)].filter(Boolean);
      push(ctx, { k: 'dr', id, lines: [intro.join(' ')], intro: true });
    }
    const sc = day1.find(x => !ctx.used[x.key] && x.day === 1 && (x.e.who || []).every(w => arrived.has(w)) && (x.e.who || []).some(w => g.includes(w)) && !['strategy', 'gossip', 'alliance'].includes(x.e.type));
    if (sc && gi < 3) airScene(ctx, sc);
  });
  act(ctx, 'First Impressions');
  for (const x of rng.sample(ids, 3)) airDiary(ctx, x, 'firstImpressions');
  const fun = day1.filter(x => !ctx.used[x.key]).sort((a, b) => b.e.drama - a.e.drama)[0];
  if (fun) airScene(ctx, fun, `By the first night, the house is already sorting itself out.`);

  const cd = page(ctx, 'campDirector');
  // Everything else the feeds caught before the twist is announced (none of it can mention it).
  if (cd) during(ctx, ctx.from, cd.day - 1, () => {});
  if (cd) {
    const d = cd.data;
    act(ctx, 'The Camp Director');
    host(ctx, `Campers, every camp needs a leader. Tonight you will elect a Camp Director. ${d.rules}`);
    narr(ctx, `${listNames(d.volunteers.map(x => n(s, x)))} ${d.volunteers.length > 1 ? 'volunteer' : 'volunteers'} for the job.`);
    for (const v of d.volunteers) push(ctx, { k: 'scene', day: cd.day, time: 'Move-in night', summary: `${n(s, v)} makes a pitch to the house.`, lines: [{ sp: v, t: rng.pick([`Vote for me, and I promise I'll be fair with the banishments. Nobody gets picked for being a stranger.`, `I'm going to protect the people who protect me. That's all I can promise.`, `I'll take the heat so you don't have to.`, `If you put me in charge, I'll make the hard choice and own it.`]) }] });
    const voters = Object.keys(d.votes);
    event(ctx, 'The Vote', { lines: voters.map(v => ({ sp: v, t: `I vote for ${n(s, d.votes[v])}.` })), paras: [`Final tally: ${Object.entries(d.tally).map(([k, v]) => `${n(s, k)} ${v}`).join(', ')}.${d.tiebreak ? ' It is a tie — and the tiebreaker decides it.' : ''}`] });
    host(ctx, `${N(s, d.director)}, you are the Camp Director.`);
    airDiary(ctx, d.director, 'director');
    ctx.highlights.push(`${n(s, d.director)} was elected Camp Director`);
  }
  const bs = page(ctx, 'banishSelect');
  if (bs) {
    const d = bs.data;
    act(ctx, 'Banishment');
    narr(ctx, `The Camp Director's first job: banish four campers. They'll be dropped in the woods, and only three will find their way back.`);
    event(ctx, 'The Banished', { lines: d.banished.map(x => ({ sp: d.director, t: `${n(s, x)}, I'm banishing you. ${cap(toYouReason(s, d.reasons[x] || '', x))}.` })) });
    for (const x of rng.sample(d.banished, 2)) airDiary(ctx, x, 'banished', { by: d.director, reason: toYouReason(s, d.reasons[x] || '', x).replace(/\byou\b/g, 'I').replace(/\byour\b/g, 'my').replace(/^I ran/, 'I ran') });
    ctx.highlights.push(`${n(s, d.director)} banished ${listNames(d.banished.map(x => n(s, x)))}`);
    during(ctx, cd?.day ?? ctx.from, ctx.to, () => { act(ctx, 'The Night Before Hit the Road'); });
    cliff(ctx, `Four campers are about to be dropped into a pitch-black forest. Only three are coming back. Next time, on Big Brother.`);
  }
}

function premiere2(ctx) {
  const { s, rng } = ctx;
  recap(ctx);
  const b = page(ctx, 'banishment');
  if (b) {
    const d = b.data;
    act(ctx, 'Hit the Road');
    for (const seg of compScene(s, rng, b)) push(ctx, seg); compReactions(ctx, b);
    const loser = d.loser;
    const close = Object.keys(s.cast).filter(x => x !== loser && s.hg[x].status === 'active').sort((a, c) => getRel(s, c, loser).aff - getRel(s, a, loser).aff)[0];
    act(ctx, 'Night 1');
    host(ctx, `${F(s, loser)}, you were the last camper out of the woods. That means you have to leave the game.`);
    push(ctx, { k: 'scene', day: b.day, time: 'Night 1', summary: `${n(s, loser)} says goodbye to camp.`, lines: [{ sp: loser, t: rng.pick([`I didn't even get to sleep in the bunk. Win this for me, okay?`, `I can't believe it. Day one. I love you guys.`, `Somebody take down ${n(s, d.director)} for me. Kidding. Mostly.`]) }, ...(close ? [{ sp: close, t: `We'll miss you. This is so unfair.` }] : [])] });
    if (close) airDiary(ctx, close, 'storyline', { about: d.director });
    airDiary(ctx, d.director, 'general', {}, { anyMoment: true });
    narr(ctx, `As far as the house knows, ${n(s, loser)} is gone for good.`);
    for (const x of d.banished.filter(x => x !== loser).slice(0, 2)) airDiary(ctx, x, 'storyline', { about: d.director }, { fresh: true });
    ctx.highlights.push(`${n(s, loser)} lost Hit the Road and left the house on Night 1`);
  }
  const hoh = pagesOf(ctx, 'competition').find(p => p.title === 'HoH Competition');
  during(ctx, ctx.from, (hoh?.day ?? ctx.to + 1) - 1, () => storylines(ctx, 1));
  if (hoh) {
    act(ctx, 'Color Wars');
    for (const seg of compScene(s, rng, hoh)) push(ctx, seg); compReactions(ctx, hoh);
    airDiary(ctx, hoh.data.result.winner, 'hoh');
    reactions(ctx, hoh.data.result.winner, 2);
    ctx.highlights.push(`${n(s, hoh.data.result.winner)} won the first Head of Household`);
    during(ctx, hoh.day, ctx.to, () => { storylines(ctx, 2); lightMoment(ctx); });
    cliff(ctx, `${n(s, hoh.data.result.winner)} holds the keys to the house. Whoever goes up first, the summer just got real.`);
  }
}

function hohSection(ctx, hohPage, mode) {
  const { s, rng } = ctx;
  if (!hohPage) return;
  const w = hohPage.data.result.winner;
  if (mode === 'aftermath') {
    narr(ctx, `On Thursday night, ${n(s, w)} won Head of Household in "${s.config.competitions[hohPage.data.comp].name}."`);
    const room = bestScene(ctx, y => y.e.type === 'hohRoom' || y.e.type === 'celebration' || y.e.type === 'reaction');
    if (room) airScene(ctx, room);
  } else {
    act(ctx, mode === 'finish' ? 'The HOH Competition, Continued' : 'Head of Household');
    for (const seg of compScene(s, rng, hohPage, { part: mode, stakes: mode === 'finish' ? [] : stakes(ctx, hohPage) })) push(ctx, seg); compReactions(ctx, hohPage);
  }
  airDiary(ctx, w, 'hoh');
}

function twistPage(ctx, p) {
  const { s, rng } = ctx;
  if (p.type === 'whacktivitySignup') {
    const d = p.data;
    act(ctx, 'Whacktivities');
    host(ctx, `Campers, it's time to sign up for Whacktivities. Over the next three weeks, three secret powers are up for grabs — Nightmare, Chaos and Panic. Five spots each, first come, first served. And if you sign up for a later week, you have to survive to play.`);
    const lines = [];
    for (const id of (d.order || Object.keys(d.reasons || {}))) {
      const cat = Object.keys(d.signups).find(k => d.signups[k].includes(id));
      if (cat) lines.push({ sp: id, t: `I'm signing up for ${cat === 'nightmare' ? 'Nightmare' : cat === 'chaos' ? 'Chaos' : 'Panic'}. ${d.reasons[id] ? firstPerson(d.reasons[id]).replace(/\.$/, '') + '.' : ''}`.trim() });
    }
    event(ctx, 'Sign-Ups', { lines, paras: Object.entries(d.signups).map(([k, v]) => `${cap(k)}: ${listNames(v.map(x => n(s, x)))}.`) });
    const late = (d.signups.panic || []).find(x => s.hg[x]);
    if (late) narr(ctx, `${n(s, late)} is betting on surviving until Week 3. In this house, that's a big bet.`);
    return;
  }
  if (p.type === 'whacktivity') {
    const d = p.data;
    act(ctx, `The ${cap(d.cat)} Power`);
    if (d.unclaimed) { narr(ctx, `Every houseguest who signed up for the ${d.cat} Whacktivity is gone. The power goes unclaimed.`); return; }
    if (d.gone?.length) narr(ctx, `${listNames(d.gone.map(x => n(s, x)))} signed up for this week but ${d.gone.length > 1 ? "aren't" : "isn't"} here to play.`);
    for (const seg of compScene(s, rng, p)) push(ctx, seg); compReactions(ctx, p);
    narr(ctx, `The power is awarded in secret. Here is what it does: ${d.rules}`);
    airDiary(ctx, d.winner, 'power', { power: d.cat }, { fresh: true });
    ctx.highlights.push(`${n(s, d.winner)} secretly won the ${cap(d.cat)} Power`);
    return;
  }
  if (p.type === 'haveNots') {
    const d = p.data;
    act(ctx, 'Have-Nots');
    narr(ctx, `${n(s, d.hoh)} picks the Have-Nots: ${listNames(d.picks.map(x => n(s, x)))}. Slop, cold showers, and the room that used to be Camp Comeback.${d.volunteers?.length ? ` ${listNames(d.volunteers.map(x => n(s, x)))} volunteered.` : ''}`);
    const sc = bestScene(ctx, y => y.e.type === 'haveNot'); if (sc) airScene(ctx, sc);
    return;
  }
  if (p.type === 'fieldTrip') {
    const d = p.data;
    act(ctx, "America's Field Trip");
    host(ctx, `America has voted. ${listNames(d.chosen.map(x => n(s, x)))}, you're going on a field trip. First place earns immunity. Second place gets a punishment. Last place becomes the third nominee. ${n(s, d.hoh)}, as Head of Household, you couldn't be chosen.`);
    for (const seg of compScene(s, rng, p)) push(ctx, seg); compReactions(ctx, p);
    narr(ctx, `${n(s, d.immune)} wins immunity. ${n(s, d.punished)} gets the chicken costume. ${n(s, d.third)} is the third nominee.`);
    airDiary(ctx, d.third, 'nominated', { hoh: d.hoh, nominees: [d.third] });
    ctx.highlights.push(`${n(s, d.third)} lost the Field Trip and became the third nominee`);
    return;
  }
  if (p.type === 'prankster') {
    act(ctx, "America's Prankster");
    narr(ctx, `It's prank week. America has secretly chosen ${N(s, p.data.prankster)} as America's Prankster — with the power to nominate a third houseguest and to pull pranks on the house.`);
    airDiary(ctx, p.data.prankster, 'general', {}, { anyMoment: true });
  }
}

// Where things stand — the alliances and pairs viewers need to follow the week.
function houseMap(ctx) {
  const s = ctx.s;
  const actv = activeIds(s);
  const als = s.alliances.filter(a => a.active).map(a => ({ a, m: a.members.filter(x => actv.includes(x)) })).filter(x => x.m.length >= 2).sort((a, b) => b.m.length - a.m.length).slice(0, 2);
  const pairs = [];
  for (const a of actv) for (const b of actv) if (a < b && classify(s, a, b).kind === 'romantic' && classify(s, b, a).kind === 'romantic') pairs.push([a, b]);
  if (!als.length && !pairs.length) return;
  const parts = [];
  if (als[0]) parts.push(`The biggest group in the house is ${als[0].a.name}: ${listNames(als[0].m.map(x => n(s, x)))}.`);
  if (als[1]) parts.push(`${als[1].a.name} — ${listNames(als[1].m.map(x => n(s, x)))} — ${als[1].a.secret ? 'is working in secret' : 'is the other power bloc'}.`);
  const inside = new Set(als.flatMap(x => x.m));
  const out = actv.filter(x => !inside.has(x));
  if (out.length && out.length <= 5) parts.push(`On the outside: ${listNames(out.map(x => n(s, x)))}.`);
  if (pairs.length) parts.push(`And the house's showmance${pairs.length > 1 ? 's' : ''}: ${pairs.map(p => `${n(s, p[0])} and ${n(s, p[1])}`).join('; ')}.`);
  narr(ctx, parts.join(' '));
}

function hohRoom(ctx, H) {
  const s = ctx.s;
  if (!H) return;
  const room = bestScene(ctx, y => (y.e.type === 'hohRoom' || y.e.type === 'celebration') && (y.e.who || []).includes(H));
  narr(ctx, `${n(s, H)} gets the keys to the HOH room: photos from home, a letter, and ${ctx.rng.pick(['a basket of favorite snacks', 'a mini fridge full of drinks', 'the softest bed in the house'])}.`);
  if (room) airScene(ctx, room);
}

function deliberation(ctx, noms) {
  const { s, rng } = ctx;
  const d = noms.data, H = d.hoh;
  act(ctx, 'Deliberation');
  const pitches = feedPool(ctx).filter(y => y.e.type === 'hohPitch' && (y.e.who || []).includes(H)).sort((a, b) => b.e.drama - a.e.drama).slice(0, 2);
  if (pitches.length) { narr(ctx, `The HOH room door doesn't stay closed for long.`); pitches.forEach(p => airScene(ctx, p)); }
  const al = bestScene(ctx, y => y.e.type === 'alliance' && (y.e.who || []).includes(H));
  if (al) airScene(ctx, al, `${n(s, H)}'s alliance gathers to talk targets.`);
  // The HOH's deliberation, name by name — recorded when the decision was made.
  if (d.considered?.length >= 2) {
    narr(ctx, `Alone in the HOH room, ${n(s, H)} goes through the house name by name.`);
    const lines = [];
    for (const c of d.considered) {
      if (!s.cast[c.id]) continue;
      if (c.chosen) lines.push(`${n(s, c.id)}. ${c.priv || ''}`.trim());
      else lines.push(`${n(s, c.id)}? ${c.priv ? c.priv.split('. ')[0] + '.' : ''} ${c.whyNot || ''}`.replace(/\s+/g, ' ').trim());
    }
    push(ctx, { k: 'dr', id: H, lines, deliberation: true });
  }
  if (d.plan?.pawn && !d.plan.backdoor) narr(ctx, `For the second seat, ${n(s, H)} wants a pawn — someone the house won't vote out over ${n(s, d.plan.target)}: ${n(s, d.plan.pawn)}.`);
  if (d.plan?.target) narr(ctx, d.plan.backdoor ? `${n(s, H)} has a secret plan: put up two pawns, and if the Veto is used, backdoor ${n(s, d.plan.target)}.` : `${n(s, H)} has settled on a target: ${n(s, d.plan.target)}. The reason? ${n(s, H)} ${d.plan.reason || 'sees a threat'}.`);
}

function nominationCeremony(ctx, noms) {
  const { s, rng } = ctx;
  const d = noms.data, H = d.hoh;
  act(ctx, 'Nomination Ceremony');
  const hohNoms = d.nominees.filter(x => d.nominatedBy[x] === 'hoh');
  // The opening and every speech were decided at the ceremony itself (js/game/motives.js) and are
  // quoted here exactly, so the episode, the feeds and the HOH's Diary Room can't disagree.
  const lines = [{ sp: H, q: d.opening ? 1 : 0, t: d.opening || `This is the nomination ceremony. It is my responsibility as Head of Household to nominate ${hohNoms.length === 1 ? 'one houseguest' : 'two houseguests'} for eviction.` }];
  hohNoms.forEach(x => { lines.push({ sp: null, t: `${H === x ? '' : `${n(s, H)} pulls a key.`} ${N(s, x)}'s key is not in the box.`.trim() }); lines.push(d.speeches?.[x] ? { sp: H, t: d.speeches[x], q: 1 } : { sp: H, t: nominationSpeech(s, rng, H, x, d.plan) }); });
  if (d.prankster) { const pn = d.nominees.find(x => d.nominatedBy[x] === 'prankster'); if (pn) lines.push({ sp: null, t: `Then a key with a surprise: America's Prankster has secretly nominated ${N(s, pn)}.` }); }
  if (d.third) lines.push({ sp: null, t: `${N(s, d.third)} joins them as the Field Trip nominee.` });
  lines.push({ sp: null, t: `${listNames(d.nominees.map(x => N(s, x)))} ${d.nominees.length > 1 ? 'are' : 'is'} nominated for eviction.` });
  event(ctx, 'The Keys', { lines });
  for (const x of d.nominees.slice(0, 2)) airDiary(ctx, x, 'nominated', { hoh: H, nominees: d.nominees });
  const nm = page(ctx, 'nightmare');
  if (nm) {
    const q = nm.data;
    act(ctx, 'The Nightmare');
    narr(ctx, `Later that night, alarms blare through the house. ${N(s, q.holder)} has used the Nightmare Power.`);
    event(ctx, 'New Nominations', { paras: [`${listNames(q.voided.map(x => n(s, x)))} come off the block. ${n(s, q.hoh)} has to name new nominees on the spot: ${listNames(q.newNominees.map(x => n(s, x)))}.`], lines: q.newNominees.map(x => (q.speeches?.[x] ? { sp: q.hoh, t: q.speeches[x], q: 1 } : { sp: q.hoh, t: nominationSpeech(s, rng, q.hoh, x, q.plan) })) });
    airDiary(ctx, q.holder, 'general', {}, { anyMoment: true });
    ctx.highlights.push(`${n(s, q.holder)} used the Nightmare Power, forcing new nominations`);
  }
  const fin = (nm?.data.newNominees) || d.nominees;
  ctx.highlights.push(`${n(s, H)} nominated ${listNames(fin.map(x => n(s, x)))}`);
  const react = bestScene(ctx, y => y.day >= noms.day && (y.e.who || []).some(w => fin.includes(w)) && ['conflict', 'emotional', 'reaction', 'strategy', 'campaign'].includes(y.e.type));
  if (react) airScene(ctx, react, `The fallout starts immediately.`);
  return fin;
}

function sunday(ctx) {
  const { s } = ctx;
  recap(ctx);
  const spec = ctx.spec;
  const noms = page(ctx, 'nominations');
  const D = noms ? noms.day : ctx.to + 1;
  let H = noms?.data.hoh;
  if (spec.hohWeek) {
    const hohPage = pagesByStep(s, spec.hohWeek).flat().find(p => p.type === 'competition' && p.title === 'HoH Competition');
    const endur = hohPage && ['endurance', 'pairs-endurance'].includes(s.config.competitions[hohPage.data.comp].format);
    during(ctx, ctx.from, D - 1, () => hohSection(ctx, hohPage, !spec.hohWasLive ? 'full' : endur ? 'finish' : 'aftermath'));
    if (hohPage) { ctx.highlights.push(`${n(s, hohPage.data.result.winner)} won Head of Household`); H = hohPage.data.result.winner; }
  }
  during(ctx, ctx.from, D - 1, () => { hohRoom(ctx, H); reactions(ctx, H, 2); houseMap(ctx); storylines(ctx, 4); });
  let fin = null;
  for (const p of ctx.pages) {
    if (p.type === 'nominations') {
      during(ctx, ctx.from, D - 1, () => { deliberation(ctx, p); storylines(ctx, 1); lightMoment(ctx); });
      airDiary(ctx, p.data.hoh, 'nominator', { plan: p.data.plan, nominees: p.data.nominees }, { fresh: true });
      fin = during(ctx, D, ctx.to, () => nominationCeremony(ctx, p));
      reactions(ctx, p.data.hoh, 5, [p.data.hoh, ...fin]);
    } else if (['whacktivitySignup', 'whacktivity', 'haveNots', 'fieldTrip', 'prankster'].includes(p.type)) {
      const after = noms && p.idx > noms.idx;
      during(ctx, after ? D : ctx.from, after ? ctx.to : D - 1, () => { if (after) storylines(ctx, 1); twistPage(ctx, p); });
    }
  }
  if (noms) {
    const pw = s.powers.find(p => !p.used && !p.expired && ['nightmare', 'chaos', 'panic'].includes(p.type) && s.hg[p.holder]?.status === 'active');
    const plan = noms.data.plan;
    cliff(ctx, plan?.backdoor && s.hg[plan.target]?.status === 'active' ? `${listNames(fin.map(x => n(s, x)))} are on the block — but ${n(s, plan.target)} is the real target and has no idea. Will the Veto open the door?` : pw ? `${listNames(fin.map(x => n(s, x)))} are on the block. And somewhere in the house, ${n(s, pw.holder)} is still sitting on a secret power. Next time: the Power of Veto.` : `${listNames(fin.map(x => n(s, x)))} are on the block. Next time, the Power of Veto could change everything.`);
  }
}

function wednesday(ctx) {
  const { s, rng } = ctx;
  recap(ctx);
  const vs = page(ctx, 'vetoSelections');
  const pov = pagesOf(ctx, 'competition').find(p => p.title === 'PoV Competition');
  const vc = page(ctx, 'vetoCeremony');
  const A = vs?.day ?? ctx.from, B = pov?.day ?? A, C = vc?.day ?? ctx.to;
  during(ctx, ctx.from, Math.max(ctx.from, A - 1), () => { narr(ctx, rng1(ctx, [`The nominations are barely a day old, and the house is already shifting.`, `Life on the block starts now.`])); storylines(ctx, 3); });
  const lux = pagesOf(ctx, 'competition').find(p => p.title === 'Luxury Competition');
  if (lux) { act(ctx, 'Luxury Competition'); for (const seg of compScene(s, rng, lux)) push(ctx, seg); compReactions(ctx, lux); }
  if (vs) {
    const d = vs.data;
    act(ctx, 'Veto Player Picks');
    host(ctx, `It's time to pick players for the Power of Veto competition. Six will play: the Head of Household, the nominees, and three houseguests chosen by random draw.`);
    event(ctx, 'Picking Players', { paras: [d.everyone ? 'With so few houseguests left, everyone plays.' : `${d.draws.map(x => `${n(s, x.drawer)} draws ${x.drawn ? n(s, x.drawn) : "houseguest's choice"}`).join('; ')}.`, ...(d.chaos ? [`Then ${N(s, d.chaos.holder)} secretly plays the Chaos Power — the draw is wiped and redone.`] : [])] });
    const happy = d.draws?.find(x => getRel(s, x.drawer, x.drawn).aff > 35);
    if (happy) narr(ctx, `${n(s, happy.drawer)} couldn't have asked for a better draw: ${n(s, happy.drawn)} is a friendly face in the competition.`);
  }
  during(ctx, A, Math.max(A, B - 1), () => storylines(ctx, 3));
  let holder = null;
  if (pov) {
    act(ctx, 'Power of Veto');
    for (const seg of compScene(s, rng, pov, { stakes: stakes(ctx, pov) })) push(ctx, seg); compReactions(ctx, pov);
    holder = pov.data.result.winner;
    airDiary(ctx, holder, 'vetoWin', { onBlock: (vc?.data.nominees || []).includes(holder) });
    const lost = (vc?.data.nominees || []).find(x => x !== holder);
    // Recorded before the Veto meeting only: later sessions would already know its outcome.
    during(ctx, B, Math.max(B, C - 1), () => { if (lost) airDiary(ctx, lost, 'storyline', { about: holder }); reactions(ctx, holder, 2, [lost, holder]); }, true);
    ctx.highlights.push(`${n(s, holder)} won the Power of Veto`);
  }
  if (vc) {
    const d = vc.data;
    during(ctx, B, C, () => {
      act(ctx, 'Decision Time');
      const asks = feedPool(ctx).filter(y => (y.e.who || []).includes(d.holder) && ['campaign', 'strategy', 'hohPitch'].includes(y.e.type)).sort((a, b) => b.e.drama - a.e.drama).slice(0, 2);
      if (asks.length) { narr(ctx, `Everyone wants a word with ${n(s, d.holder)}.`); asks.forEach(x => airScene(ctx, x)); }
      const plan = s.pages.find(p => p.type === 'nominations' && p.week === ctx.week)?.data.plan;
      if (plan?.backdoor && d.holder !== d.hoh) narr(ctx, `Upstairs, ${n(s, d.hoh)} is quietly hoping the Veto gets used. A backdoor only works if the door opens.`);
      storylines(ctx, 1);
      narr(ctx, `${n(s, d.holder)} weighs it up: ${d.decision.use ? `use it — ${n(s, d.holder)} ${d.decision.reason || 'thinks it is the right move'}` : `leave the nominations the same — ${n(s, d.holder)} ${d.decision.reason || 'sees no reason to rock the boat'}`}.`);
      airDiary(ctx, d.holder, 'general', {}, { fresh: true });
      lightMoment(ctx);
    });
    act(ctx, 'The Veto Meeting');
    const lines = [];
    if (d.panic) lines.push({ sp: null, t: `Before the meeting, ${n(s, d.panic.holder)} secretly activates the Panic Power. The Golden Veto is now the Diamond Power of Veto.` });
    lines.push({ sp: d.holder, t: `I have won the Power of Veto. I'll give the nominees a chance to plead their case.` });
    for (const x of d.nominees) if (x !== d.holder) lines.push({ sp: x, t: plea(s, rng, x, d.holder) });
    lines.push({ sp: d.holder, t: `I have decided ${d.decision.use ? `to use the Power of Veto on ${d.decision.on === d.holder ? 'myself' : n(s, d.decision.on)}` : 'not to use the Power of Veto'}.` });
    if (d.replacement) lines.push({ sp: d.chooser, t: d.chooserRole === 'prankster' ? `(America's Prankster names ${n(s, d.replacement)} as the replacement nominee.)` : (d.replacementSpeech || `${n(s, d.replacement)}, I'm naming you as the replacement nominee.`), q: d.replacementSpeech ? 1 : 0 });
    if (d.noReplacement) lines.push({ sp: null, t: `Because the Field Trip nominee was saved, there is no replacement.` });
    event(ctx, 'Veto Meeting', { lines });
    if (d.replacement || d.decision.use) airDiary(ctx, d.hoh, 'general', {}, { fresh: true });
    reactions(ctx, d.replacement || d.holder, 5, [d.replacement, d.holder].filter(Boolean));
    if (d.replacement) { airDiary(ctx, d.replacement, 'replacement', { by: d.chooser }); ctx.highlights.push(`${n(s, d.replacement)} was named the replacement nominee`); }
    else if (d.decision.use) ctx.highlights.push(`${n(s, d.holder)} used the Veto on ${n(s, d.decision.on)}`);
    else ctx.highlights.push(`${n(s, d.holder)} kept the nominations the same`);
    const fin = d.finalNominees || d.nominees;
    const out = fin.find(x => x !== d.replacement && s.hg[x]?.status === 'active');
    if (out && !d.replacement) airDiary(ctx, out, 'campaign', { when: 'week' }, { fresh: true });
    cliff(ctx, d.backdoor ? `The backdoor worked. ${listNames(fin.map(x => n(s, x)))} face the live vote — and ${n(s, d.replacement)} has three days to save ${n(s, d.replacement)}'s game.` : `${listNames(fin.map(x => n(s, x)))} will face the house on Thursday. The campaigning starts now.`);
  }
}

function exitInterview(ctx, ev, d) {
  const { s, rng } = ctx;
  const E = n(s, ev);
  const vp = ctx.pages.filter(p => p.type === 'evictionVoting' && p.week === ctx.week).pop();
  const votersAgainst = vp ? Object.keys(vp.data.votes).filter(v => vp.data.votes[v] === ev) : [];
  const betrayers = votersAgainst.filter(v => getRel(s, ev, v).aff > 25 || bond(s, ev, v).strategic > 25);
  const lines = [];
  lines.push({ sp: null, t: `JULIE: ${E}, the vote was ${d.vote.replace(' Vote', '')}. Were you surprised?` });
  lines.push({ sp: ev, t: betrayers.length ? `Honestly? Yes. I thought ${listNames(betrayers.slice(0, 2).map(x => n(s, x)))} ${betrayers.length > 1 ? 'were' : 'was'} with me. That one hurts.` : rng.pick([`No. I could feel it all week. The house had decided.`, `Not really. I knew it was going to be close, and it wasn't.`]) });
  const act = activeIds(s);
  const boss = act.slice().sort((a, b) => threatOf(s, b).total - threatOf(s, a).total)[0];
  if (boss) { lines.push({ sp: null, t: `JULIE: Who do you think is running the house right now?` }); lines.push({ sp: ev, t: `${n(s, boss)}. ${betrayers.includes(boss) ? `And after tonight, I hope somebody takes ${n(s, boss)} out.` : getRel(s, ev, boss).aff > 30 ? `I love ${n(s, boss)}, but everybody should be scared.` : `Everyone in there needs to wake up before it's too late.`}` }); }
  const root = act.filter(x => !betrayers.includes(x)).sort((a, b) => (getRel(s, ev, b).aff + bond(s, ev, b).intimacy) - (getRel(s, ev, a).aff + bond(s, ev, a).intimacy))[0];
  if (root && root !== boss && getRel(s, ev, root).aff > 25) { lines.push({ sp: null, t: `JULIE: Who are you rooting for now?` }); lines.push({ sp: ev, t: `${n(s, root)}. ${bond(s, ev, root).intimacy > 30 ? `${n(s, root)} was my person in there.` : `${n(s, root)} never lied to me.`}` }); }
  const c = (s.conflicts || []).filter(x => (x.a === ev || x.b === ev) && act.includes(x.a === ev ? x.b : x.a)).sort((a, b) => b.intensity - a.intensity)[0];
  if (c) { const o = c.a === ev ? c.b : c.a; lines.push({ sp: null, t: `JULIE: Let's talk about you and ${n(s, o)}.` }); lines.push({ sp: ev, t: c.a === ev ? `${n(s, o)} ${c.aSays}. I'm not going to pretend that didn't happen.` : `I know ${n(s, o)} thinks I wronged them. From my side, ${c.bSays}.` }); }
  // More of the interview, all from the record: how they ended up on the block, their best moment
  // in the game, the plan they never got to carry out, and the person they'll miss.
  const nomP = s.pages.filter(p => p.type === 'nominations' && p.week === ctx.week).pop();
  const vcP = s.pages.filter(p => p.type === 'vetoCeremony' && p.week === ctx.week).pop();
  const putUpBy = vcP?.data.replacement === ev ? vcP.data.chooser : nomP?.data.hoh;
  const speech = vcP?.data.replacement === ev ? vcP.data.replacementSpeech : nomP?.data.speeches?.[ev];
  if (putUpBy && s.cast[putUpBy]) {
    lines.push({ sp: null, t: `JULIE: ${n(s, putUpBy)} ${vcP?.data.replacement === ev ? 'named you as the replacement' : 'nominated you'}${speech ? ` and told you, "${speech.replace(/^[A-Z][a-z]+, /, '').slice(0, 140)}"` : ''}. Did you buy that?` });
    const real = caseAgainst(s, putUpBy, ev, d.day ?? 999)[0];
    const mine = caseAgainst(s, ev, putUpBy, d.day ?? 999)[0];
    lines.push({ sp: ev, t: mine && mine.kind !== 'numbers' ? `I think it goes back further than that. ${mine.first}` : getRel(s, ev, putUpBy).aff > 30 ? `I wanted to. ${n(s, putUpBy)} and I were close, so it hurt.` : `No. ${n(s, putUpBy)} and I never really talked, and that's usually how it starts in there.` });
  }
  const wins = s.pages.filter(p => p.type === 'competition' && p.data?.result?.winner === ev);
  const hohWeek = s.pages.filter(p => p.type === 'nominations' && p.data?.hoh === ev).pop();
  lines.push({ sp: null, t: `JULIE: What are you proudest of?` });
  lines.push({ sp: ev, t: wins.length ? `Winning ${listNames(wins.slice(-2).map(p => `the Week ${p.week} ${(p.data.heading || p.title).replace('HoH', 'HOH').replace(' Competition', '')}`))}.${hohWeek ? ` And my HOH week — Week ${hohWeek.week}. I made the call I believed in.` : ''}` : `Surviving as long as I did without winning a thing. People underestimated me, and I used it.` });
  const plan = (s.hist?.plans?.[ev] || []).slice(-1)[0];
  if (plan && s.cast[plan.target] && plan.target !== ev && act.includes(plan.target)) { lines.push({ sp: null, t: `JULIE: If you'd stayed, who was next?` }); lines.push({ sp: ev, t: `${n(s, plan.target)}. ${plan.reason?.first || `I'd been saying it since Day ${plan.startedDay}.`}` }); }
  const miss = act.map(x => ({ x, m: bestMemory(s, ev, x, d.day ?? 999) })).filter(o => o.m).sort((a, b) => (getRel(s, ev, b.x).aff) - (getRel(s, ev, a.x).aff))[0];
  if (miss) { lines.push({ sp: null, t: `JULIE: Who will you miss most?` }); lines.push({ sp: ev, t: `${n(s, miss.x)}. ${cap(memoryOf(s, miss.m, ev, miss.x))}. That's the part of this I'll keep.` }); }
  event(ctx, 'Exit Interview', { lines });
  goodbyeMessages(ctx, ev, vp);
}

// Goodbye messages (from Week 4, once Camp Comeback is over). Each one is recorded by a houseguest
// still in the game before the live vote, and reflects only what that sender knows: their own
// vote, their own relationship with the evictee, their own conflicts — never other people's votes.
function goodbyeMessages(ctx, ev, vp) {
  const s = ctx.s, rng = ctx.rng;
  const t = timeline(s);
  const evPage = ctx.pages.filter(p => p.type === 'eviction' && p.data.evicted === ev).pop();
  const comebackOver = Object.values(t.comebackUntil).some(d => evPage && d <= evPage.day);
  if (ctx.week < 4 || !comebackOver || !evPage) return;
  const E = n(s, ev);
  // Every houseguest who was in the house and in the game at the moment of the vote records one.
  const senders = Object.keys(s.cast).filter(x => x !== ev && s.hg[x] && inHouse(s, x, evPage.day, evPage.idx - 1)
    && (vp ? (x in vp.data.votes || x === vp.data.hoh || vp.data.nominees.includes(x)) : true));
  if (!senders.length) return;
  const used = new Set();   // no two houseguests say the same thing
  const lines = senders.map(x => ({ sp: x, t: goodbyeFor(s, rng, x, ev, vp, used) }));
  // Heartfelt first, the cold ones last — the way the show cuts them.
  const warmth = (x) => getRel(s, x, ev).aff + bond(s, x, ev).intimacy;
  lines.sort((a, b) => warmth(b.sp) - warmth(a.sp));
  event(ctx, 'Goodbye Messages', { paras: [`Before the vote, every houseguest recorded a message for whoever would leave. Here's what they said to ${E}.`], lines });
}

// One goodbye message, built from the real relationship between sender and evictee. The sender
// knows their own vote and their own history with the evictee — never anyone else's vote.
function goodbyeFor(s, rng, x, ev, vp, used = new Set()) {
  const E = n(s, ev);
  const b = bond(s, x, ev), mine = getRel(s, x, ev).aff, theirs = getRel(s, ev, x).aff;
  const k = classify(s, x, ev).kind;
  const voted = vp?.data.votes?.[x] === ev, isHoh = vp?.data.hoh === x;
  const onBlock = (vp?.data.nominees || []).includes(x);
  const c = (s.conflicts || []).filter(c0 => (c0.a === x && c0.b === ev) || (c0.a === ev && c0.b === x)).pop();
  const al = s.alliances.find(a => a.members.includes(x) && a.members.includes(ev));
  const joke = b.jokes[b.jokes.length - 1];
  const shared = (s.profiles?.[x]?.interests || []).find(i => (s.profiles?.[ev]?.interests || []).includes(i));
  const told = (s.disclosures?.[ev] || []).find(d => d.to.includes(x));
  const wins = s.hg[ev].record.hoh.length + s.hg[ev].record.pov.length;
  const style = styleOf(s.cast[x]);
  const parts = [];
  const pk = (arr) => { const o = arr.filter(Boolean); const f = o.filter(z => !used.has(z)); const p = rng.pick(f.length ? f : o); used.add(p); return p; };
  // 1) what this relationship was
  if (onBlock) parts.push(pk([`${E}, we sat next to each other on that block, and only one of us got to stay.`, `${E}, I'm recording this not knowing if it's you or me going home.`]));
  else if (k === 'romantic') parts.push(pk([`${E}... I don't even know how to do this. I'm going to miss you every single day.`, `${E}, I didn't come here looking for you. I'm so glad I found you.`]));
  else if (c && c.a === x && !['forgiven', 'resolved'].includes(c.stage)) parts.push(pk([`${E}, you ${toYou(c.aSays)}, and I never got past it.`, `${E}, Day ${c.cause.day} is the day I stopped trusting you. You know why.`]));
  else if (c && c.a === ev && !['forgiven', 'resolved'].includes(c.stage)) parts.push(pk([`${E}, I know you think I wronged you. I'm sorry it went the way it did.`, `${E}, I wish we'd been able to fix things before you left.`]));
  else if (theirs > 40 && mine < 10) parts.push(pk([`${E}, you thought we were close. We weren't. You were a vote for me, and now you're not.`, `${E}, you always counted me as one of your people. I let you.`]));
  else if (b.intimacy > 30 && mine > 40) parts.push(pk([told ? `${E}, you told me about ${told.topic === 'family' ? 'your family' : told.topic === 'hardship' ? 'the hardest time in your life' : 'your ' + told.topic}, and I'll never forget that you trusted me with it.` : null, `${E}, you were my person in this house.`, `${E}, you saw me at my worst in here and stayed anyway.`]));
  else if (b.fun > 35 && mine > 25) parts.push(pk([joke ? `${E}, who am I supposed to do the ${joke} bit with now?` : null, shared ? `${E}, ${shared === 'chess' ? 'I finally get to win at chess' : shared === 'cooking' ? 'who\'s going to cook for me now' : 'the house is going to be so boring without you'}.` : null, `${E}, you made this place fun when it really wasn't.`, `${E}, I laughed more with you than anyone in this house.`]));
  else if (al || b.strategic > 25) parts.push(pk([al ? `${E}, ${al.name} won't be the same without you.` : null, `${E}, you were one of the few people in here I could actually count on in the game.`]));
  else if (mine < -15) parts.push(pk([`${E}, we never clicked, and I think we both knew it.`, `${E}, I'm not going to fake being sad.`]));
  else parts.push(pk([`${E}, I wish we'd spent more time together.`, `${E}, we didn't talk much, but you were always kind to me.`, `${E}, I think we would've been friends in another season.`]));
  // 2) the vote — the one thing they know for sure
  if (isHoh) parts.push(pk([`I put you on the block, and I stand by it.`, `This week was my call. I made it, and I'll own it.`, `I'm the reason you were up there, and I'm not going to hide from that.`]));
  else if (voted && mine > 25) parts.push(pk([`I'm voting to evict you tonight, and I wanted you to hear it from me.`, `My vote isn't with you this week. It was the hardest decision I've made in here.`, `I'm writing your name down tonight, and it's killing me.`, `I couldn't find a way to keep you and still protect my game. I'm sorry.`, `I went back and forth all week. In the end, my vote is against you.`]));
  else if (voted) parts.push(pk([`My vote is going against you tonight.`, `I'm not voting to keep you, and I won't pretend otherwise.`, `I'm voting you out. Nothing personal — mostly.`, `You probably already guessed where my vote is going.`]));
  else if (!onBlock && vp) parts.push(pk([`For what it's worth, I'm voting to keep you.`, `My vote is to keep you. I hope you know that.`, `If you're watching this, I fought for you.`, `I'm keeping my word — my vote is yours.`, `I'm voting to keep you, even if it costs me.`]));
  // 3) something about them
  if (wins >= 3 && mine > 0) parts.push(pk([`${wins} wins — you were a beast, and everybody knew it.`, `Nobody in here fought harder in competitions than you.`]));
  // 4) sign-off, in the sender's own voice
  const close = {
    blunt: ['See you at jury.', 'Good game.'], sarcastic: ['Enjoy the jury house. I hear they have snacks.', 'Don\'t miss me too much.'], bubbly: ['I love you! See you soon!', 'Hug me the second I get out!'],
    hesitant: ['I hope you\'re okay.', 'I\'m sorry. I really am.'], awkward: ['Okay, I\'m going to stop talking now.', 'Bye. That was weird. Bye.'], analytical: ['It was a game move. Nothing more.', 'Let\'s talk strategy at jury.'],
    warm: ['God bless you.', 'Go hug your family for me.'], cocky: ['Tell the jury I said hi.', 'You played. I just played better.'], goofy: ['Save me a seat at jury. Front row.', 'Bye, legend.'],
    smooth: ['No hard feelings. See you on the other side.', 'Respect, always.'], dramatic: ['This house will never be the same.', 'I\'m crying. I\'m literally crying.'], chill: ['Peace.', 'See you out there.'],
    passiveAggressive: ['Anyway. Bye.', 'I\'m sure you\'ll be fine.'],
  }[style] || ['See you soon.'];
  const closers = onBlock ? ['Whatever happens, it was an honor sitting up there with you.', 'If it\'s me going home, take care of this house.'] : voted || isHoh ? close : close.filter(z => !/game move|played better|Anyway/.test(z)).concat(['Take care of yourself.', 'I\'ll see you on the other side.', 'Miss you already.']);
  parts.push(pk(closers));
  return parts.join(' ');
}

function liveEviction(ctx) {
  const { s, rng } = ctx;
  const evv = pagesOf(ctx, 'evictionVoting').filter(p => p.week === ctx.week).pop();
  const ev = pagesOf(ctx, 'eviction').filter(p => p.week === ctx.week).pop();
  const noms = evv?.data.nominees || [];
  host(ctx, `Tonight on Big Brother, ${noms.length ? `${listNames(noms.map(x => n(s, x)))} face the live vote` : 'a live eviction'} — and the race for Head of Household begins again. I'm Julie Chen Moonves. Let's go to camp.`);
  recap(ctx);
  during(ctx, ctx.from, ev?.day ?? ctx.to, () => {
  act(ctx, 'Campaign Trail');
  const camps = feedPool(ctx).filter(y => y.e.type === 'campaign' && noms.some(x => (y.e.who || []).includes(x))).sort((a, b) => b.e.drama - a.e.drama);
  const shown = new Set();
  for (const c of camps) { if (shown.size >= 2) break; const who = (c.e.who || []).find(x => noms.includes(x)); if (shown.has(who)) continue; shown.add(who); airScene(ctx, c); airDiary(ctx, who, 'campaign'); }
  for (const x of noms) if (!shown.has(x)) airDiary(ctx, x, 'campaign');
  storylines(ctx, 4);
  const vt = bestScene(ctx, y => ['strategy', 'alliance', 'voteTalk'].includes(y.e.type));
  if (vt) airScene(ctx, vt, `With the vote hours away, the house counts heads.`);
  lightMoment(ctx);
  });
  const H = evv?.data.hoh;
  if (H && s.hg[H]) {
    act(ctx, 'Live in the House');
    host(ctx, `Let's check in with the houseguests.`);
    const target = (evv.data.nominees || []).slice().sort((a, b) => getRel(s, H, a).aff - getRel(s, H, b).aff)[0];
    event(ctx, 'Julie and the House', { lines: [
      { sp: null, t: `JULIE: ${n(s, H)}, how has your week as Head of Household been?` },
      { sp: H, t: rng.pick([`Stressful! But I'd do it again. I made the moves I needed to make.`, `Honestly? Lonely. Everybody wants something when you have the key.`, `Amazing. The bed is incredible and I made my decisions with my gut.`]) },
      ...(target ? [{ sp: null, t: `JULIE: ${n(s, target)}, how are you feeling going into the vote?` }, { sp: target, t: rng.pick([`Nervous, but I've done everything I can.`, `I'm ready. Whatever happens, I'm proud of how I played.`, `I'd be lying if I said I was calm.`]) }] : []),
    ] });
  }
  if (evv && ev) {
    act(ctx, 'The Live Vote');
    const d = evv.data;
    // Voters' Diary Rooms from vote day: each talks about the nominee they've decided to evict.
    const vds = s.diaries.filter(x => x.voteDay && !x.aired && x.week === ctx.week && d.nominees.includes(x.about));
    if (vds.length) narr(ctx, `On vote day, the houseguests tell the Diary Room where their heads are.`);
    for (const x of vds) { x.aired = ctx.spec.key; push(ctx, { k: 'dr', id: x.id, lines: x.lines, ref: s.diaries.indexOf(x) }); }
    // Two voters explain their vote in the Diary Room (recorded on eviction day).
    // Prefer one voter from each side when the vote is split.
    const sides = d.nominees.map(x => d.voterOrder.filter(v => d.votes[v] === x));
    const swing = [];
    for (const side of sides.sort((a, b) => a.length - b.length)) if (side.length && swing.length < 2) swing.push(rng.pick(side));
    for (const v of rng.shuffle(d.voterOrder.slice())) if (swing.length < 2 && !swing.includes(v)) swing.push(v);
    for (const v of swing) {
      const tgt = d.votes[v], keep = d.nominees.find(x => x !== tgt);
      push(ctx, { k: 'dr', id: v, day: d.day ?? evv.day, pageIdx: evv.idx, lines: [voteReason(s, rng, v, tgt, keep)] });
    }
    event(ctx, 'Final Speeches', { lines: d.nominees.map((x, i) => ({ sp: x, t: finalSpeech(s, rng, x, d.nominees.find(y => y !== x)) })) });
    const lines = d.voterOrder.map(v => ({ sp: v, t: `I vote to evict ${n(s, d.votes[v])}.` }));
    if (d.tie) lines.push({ sp: null, t: `We have a tie. As Head of Household, ${n(s, d.hoh)} will break it.` }, { sp: d.hoh, t: `I vote to evict ${n(s, d.tieVote)}.` });
    event(ctx, 'The Votes', { lines });
    const e0 = ev.data;
    host(ctx, `By a vote of ${e0.vote.replace(' Vote', '')}, ${F(s, e0.evicted)}, you have been evicted from the Big Brother house.${e0.fate === 'jury' ? ' You will be a member of the jury.' : ''}`);
    exitInterview(ctx, e0.evicted, e0);
    const mourner = s.diaries.find(x => x.moment === 'evictedAlly' && x.week === ctx.week && !x.aired);
    if (mourner) { narr(ctx, `Back inside, the house takes in the result.`); mourner.aired = ctx.spec.key; push(ctx, { k: 'dr', id: mourner.id, lines: mourner.lines, ref: s.diaries.indexOf(mourner) }); }
    reactions(ctx, e0.evicted, 5, [mourner?.id].filter(Boolean));
    if (e0.fate === 'comeback') {
      const members = s.comeback.members.filter(x => x !== e0.evicted);
      host(ctx, ctx.week === 1 ? `But ${n(s, e0.evicted)}, this isn't goodbye. Head upstairs — to Camp Comeback. ${members.length ? `${listNames(members.map(x => n(s, x)))} ${members.length > 1 ? 'are' : 'is'} already waiting.` : ''} The first four evictees will live there in secret, and one of them will get back in the game.` : `${n(s, e0.evicted)}, you're heading to Camp Comeback.`);
    }
    ctx.highlights.push(`${n(s, e0.evicted)} was evicted ${e0.vote.replace(' Vote', '')}`);
  }
  const cc = pagesOf(ctx, 'competition').find(p => p.title === 'Camp Comeback');
  if (cc) {
    act(ctx, 'Camp Comeback');
    host(ctx, `Camp Comeback, it's time to come down. One of you is getting back in the game tonight.`);
    for (const seg of compScene(s, rng, cc)) push(ctx, seg); compReactions(ctx, cc);
    airDiary(ctx, cc.data.comeback.winner, 'general', {}, { anyMoment: true });
    ctx.highlights.push(`${n(s, cc.data.comeback.winner)} won Camp Comeback and re-entered the game`);
  }
  if (ctx.spec.de) doubleEviction(ctx, ctx.spec.de);
  else if (!ctx.spec.tailHoh) cliff(ctx, ctx.week === 13 ? `Three houseguests remain. Next time: the Final Head of Household competition begins.` : `Next time on Big Brother: a new Head of Household — and a new target.`);
}

function doubleEviction(ctx, w) {
  const { s, rng } = ctx;
  const by = pagesByStep(s, w).flat();
  act(ctx, 'Double Eviction');
  host(ctx, `Houseguests, it's a double eviction! The next hour is an entire week of Big Brother — HOH, nominations, Veto and a second live eviction. Head to the backyard.`);
  const hoh = by.find(p => p.title === 'HoH Competition');
  if (hoh) { for (const seg of compScene(s, rng, hoh)) push(ctx, seg); compReactions(ctx, hoh); }
  const nm = by.find(p => p.type === 'nominations');
  if (nm) event(ctx, 'Nominations', { lines: [{ sp: nm.data.hoh, t: `I nominate ${listNames(nm.data.nominees.map(x => n(s, x)))}. I'm sorry — there's no time to explain.` }] });
  const pov = by.find(p => p.title === 'PoV Competition');
  if (pov) { for (const seg of compScene(s, rng, pov)) push(ctx, seg); compReactions(ctx, pov); }
  const vc = by.find(p => p.type === 'vetoCeremony');
  if (vc) { const d = vc.data; event(ctx, 'Veto Meeting', { lines: [{ sp: d.holder, t: `I have decided ${d.decision.use ? `to use the Power of Veto on ${d.decision.on === d.holder ? 'myself' : n(s, d.decision.on)}` : 'not to use the Power of Veto'}.` }, ...(d.replacement ? [{ sp: d.chooser, t: `${n(s, d.replacement)}, you're the replacement nominee.` }] : [])] }); }
  const evv = by.find(p => p.type === 'evictionVoting');
  if (evv) { const d = evv.data; event(ctx, 'Second Live Vote', { lines: [...d.voterOrder.map(v => ({ sp: v, t: `I vote to evict ${n(s, d.votes[v])}.` })), ...(d.tie ? [{ sp: d.hoh, t: `I vote to evict ${n(s, d.tieVote)}.` }] : [])] }); }
  const ev = by.find(p => p.type === 'eviction');
  if (ev) { host(ctx, `By a vote of ${ev.data.vote.replace(' Vote', '')}, ${F(s, ev.data.evicted)}, you have been evicted from the Big Brother house.${ev.data.fate === 'jury' ? ' You will be a member of the jury.' : ''}`); push(ctx, { k: 'scene', day: ev.day, time: 'Live', summary: `${n(s, ev.data.evicted)} has seconds to say goodbye.`, lines: [{ sp: ev.data.evicted, t: rng.pick([`That was the fastest week of my life. Love you guys.`, `Are you kidding me? Okay. Okay. Bye!`]) }] }); ctx.highlights.push(`${n(s, ev.data.evicted)} was evicted in the double eviction`); }
  cliff(ctx, `Two houseguests gone in one night. The game will never be the same.`);
}

function liveTail(ctx, w) {
  const { s, rng } = ctx;
  const hoh = pagesByStep(s, w).flat().find(p => p.type === 'competition' && p.title === 'HoH Competition');
  if (!hoh) return false;
  const endur = ['endurance', 'pairs-endurance'].includes(s.config.competitions[hoh.data.comp].format);
  act(ctx, 'Head of Household');
  host(ctx, `Houseguests, the Head of Household competition starts right now.`);
  for (const seg of compScene(s, rng, hoh, { part: endur ? 'start' : 'full', stakes: stakes(ctx, hoh) })) push(ctx, seg); if (!endur) compReactions(ctx, hoh);
  if (endur) cliff(ctx, `Who will outlast the rest? Find out Sunday.`);
  else { ctx.highlights.push(`${n(s, hoh.data.result.winner)} won Head of Household`); cliff(ctx, `${n(s, hoh.data.result.winner)} is the new Head of Household. Who's going on the block? Find out Sunday.`); }
  return true;
}

function finalHoh1(ctx) {
  const { s, rng } = ctx;
  recap(ctx);
  const f3 = activeIds(s);
  narr(ctx, `Three houseguests remain: ${listNames(f3.map(x => n(s, x)))}. Ninety-plus days of camp come down to a three-part competition.`);
  act(ctx, 'The Final Three');
  journeys(ctx, f3);
  const p1 = pagesOf(ctx, 'competition').find(p => p.title === 'Final HoH Part 1');
  during(ctx, ctx.from, ctx.to, () => storylines(ctx, 3));
  if (p1) { act(ctx, 'Final HOH, Part 1'); for (const seg of compScene(s, rng, p1)) push(ctx, seg); compReactions(ctx, p1); ctx.highlights.push(`${n(s, p1.data.result.winner)} won Part 1 of the Final HOH`); reactions(ctx, p1.data.result.winner, 2); }
  cliff(ctx, `One more competition for the other two. Then it all comes down to the finale.`);
}

function journeys(ctx, ids) {
  const s = ctx.s;
  for (const x of ids) {
    const r = s.hg[x].record;
    const bits = [];
    if (r.hoh.length) bits.push(`${r.hoh.length} Head of Household win${r.hoh.length > 1 ? 's' : ''}`);
    if (r.pov.length) bits.push(`${r.pov.length} Power of Veto win${r.pov.length > 1 ? 's' : ''}`);
    bits.push(r.nominations ? `${r.nominations} trip${r.nominations > 1 ? 's' : ''} to the block` : 'never nominated');
    const best = activeIds(s).concat(Object.keys(s.cast)).filter(y => y !== x).sort((a, b) => (getRel(s, x, b).aff + bond(s, x, b).intimacy) - (getRel(s, x, a).aff + bond(s, x, a).intimacy))[0];
    narr(ctx, `${N(s, x)}'s summer: ${listNames(bits)}.${best ? ` The closest bond of ${n(s, x)}'s game? ${n(s, best)}.` : ''}`);
    retrospective(ctx, x);
    airDiary(ctx, x, 'journey', {}, { fresh: true });
  }
}

// A look back at one houseguest's season, built entirely from the record: their competition
// wins (by name and week), every time they sat on the block and how the vote went, the
// alliances they were part of, the fights they had and how those ended — with Diary Room clips
// they recorded at the time ("From Week N"), the way the show's journey packages are cut.
function retrospective(ctx, x) {
  const s = ctx.s;
  const X = n(s, x);
  const moments = [];
  for (const p of s.pages) {
    const d = p.data || {};
    if (p.type === 'competition' && d.result?.winner === x && s.config.competitions[d.comp]) moments.push({ week: p.week, day: p.day, t: `Week ${p.week}: ${X} won ${d.heading || p.title} in "${s.config.competitions[d.comp].name}".` });
    if (p.type === 'nominations' && (d.finalNominees || d.nominees || []).includes(x)) moments.push({ week: p.week, day: p.day, t: `Week ${p.week}: ${n(s, d.hoh)} nominated ${X}.` });
    if (p.type === 'eviction' && s.pages.some(q => q.type === 'evictionVoting' && q.week === p.week && q.data.nominees.includes(x)) && d.evicted !== x) moments.push({ week: p.week, day: p.day, t: `Week ${p.week}: ${X} survived the block as ${n(s, d.evicted)} was evicted ${d.vote.replace(' Vote', '')}.` });
    if (p.type === 'vetoCeremony' && d.replacement === x) moments.push({ week: p.week, day: p.day, t: `Week ${p.week}: ${X} was named the replacement nominee by ${n(s, d.chooser)}.` });
    if (p.type === 'vetoCeremony' && d.holder === x && d.decision?.use && d.decision.on !== x) moments.push({ week: p.week, day: p.day, t: `Week ${p.week}: ${X} used the Veto to save ${n(s, d.decision.on)}.` });
  }
  for (const c of (s.conflicts || []).filter(c => c.a === x || c.b === x)) {
    const o = c.a === x ? c.b : c.a;
    moments.push({ day: c.startedDay, week: s.feeds.find(f => f.day >= c.startedDay)?.week, t: `Day ${c.startedDay}: the feud with ${n(s, o)} began, when ${c.causes[0].full}.${c.events.some(e => e.type === 'publicFight') ? ' It boiled over in front of the whole house.' : ''}${c.stage === 'forgiven' || c.stage === 'resolved' ? ' They eventually made peace.' : ''}` });
  }
  for (const al of s.alliances.filter(a => a.members.includes(x) || (a.formerMembers || []).includes(x))) if (al.name) moments.push({ day: al.formedDay || 0, week: al.formedWeek, t: `${X} was part of ${al.name}${al.members.length ? ` with ${listNames(al.members.filter(m => m !== x).map(m => n(s, m)))}` : ''}.` });
  moments.sort((a, b) => (a.day || 0) - (b.day || 0));
  if (moments.length) event(ctx, `${N(s, x)}: The Season So Far`, { paras: moments.map(m => m.t) });
  // Archive Diary Room clips: what they said at the time, one per week across their season.
  const byWeek = {};
  for (const d of s.diaries) if (d.id === x && d.aired && d.aired !== ctx.spec.key && d.lines?.length && !byWeek[d.week] && d.moment !== 'rankings') byWeek[d.week] = d;
  const weeks = Object.keys(byWeek).map(Number).sort((a, b) => a - b);
  const pickWeeks = weeks.length <= 5 ? weeks : [weeks[0], weeks[Math.floor(weeks.length / 4)], weeks[Math.floor(weeks.length / 2)], weeks[Math.floor(3 * weeks.length / 4)], weeks[weeks.length - 1]];
  for (const w of pickWeeks) { const d = byWeek[w]; push(ctx, { k: 'dr', id: x, lines: d.lines, ref: s.diaries.indexOf(d), archive: `From Week ${w}` }); }
}

function finale(ctx) {
  const { s, rng } = ctx;
  host(ctx, `Tonight, after 99 days at camp, one houseguest walks away with $500,000. Welcome to the Big Brother finale.`);
  recap(ctx);
  during(ctx, ctx.from, ctx.to, () => { act(ctx, 'The Last Days in the House'); });
  for (const t of ['Final HoH Part 2', 'Final HoH Part 3']) { const p = pagesOf(ctx, 'competition').find(x => x.title === t); if (p) { act(ctx, t.replace('HoH', 'HOH').replace('Part', ', Part').replace(' ,', ',')); for (const seg of compScene(s, rng, p)) push(ctx, seg); compReactions(ctx, p); } }
  const fe = page(ctx, 'finalEviction');
  if (fe) {
    act(ctx, 'The Final Eviction');
    event(ctx, 'One Vote', { lines: [{ sp: fe.data.hoh, t: `This is the hardest decision I've made all summer. ${n(s, fe.data.taken)}, I'm taking you to the end. I vote to evict ${n(s, fe.data.evicted)}.` }] });
    host(ctx, `${F(s, fe.data.evicted)}, you have been evicted. You will be the final member of the jury.`);
  }
  const jv = page(ctx, 'juryVote');
  if (jv) {
    const d = jv.data;
    for (const f of d.finalists) airDiary(ctx, f, 'finalist', {}, { anyMoment: true });
    act(ctx, 'The Road to the End');
    journeys(ctx, d.finalists);
    act(ctx, 'The Jury');
    narr(ctx, `Before they vote, a look back at the jurors — and how each of them left the game.`);
    for (const j of d.order) { const ev = s.pages.find(p => (p.type === 'eviction' || p.type === 'finalEviction') && p.data.evicted === j); event(ctx, `${N(s, j)}`, { paras: [ev ? `Evicted Week ${ev.week}${ev.data.vote ? ', ' + ev.data.vote.replace(' Vote', '') : ''}.` : 'Juror.', `${s.hg[j].record.hoh.length} HOH and ${s.hg[j].record.pov.length} Veto win${s.hg[j].record.pov.length === 1 ? '' : 's'}; nominated ${s.hg[j].record.nominations} time${s.hg[j].record.nominations === 1 ? '' : 's'}.`] }); retrospective(ctx, j); }
    act(ctx, 'Jury Roundtable');
    narr(ctx, `Meanwhile, at the jury house, the evicted houseguests argue about who deserves to win.`);
    const rt = [];
    for (const j of d.order) {
      const [f1, f2] = d.finalists;
      const lean = d.votes[j], other = lean === f1 ? f2 : f1;
      const c = (s.conflicts || []).find(x => x.a === j && x.b === other);
      rt.push({ sp: j, t: c ? `I can't get past how ${n(s, other)} ${c.aSays.replace(/\bme\b/g, 'me')}.` : bond(s, j, lean).intimacy > 30 ? `I'm biased, I know. ${n(s, lean)} is my person. But ${n(s, lean)} also played a real game.` : (s.hg[lean].record.hoh.length + s.hg[lean].record.pov.length) > (s.hg[other].record.hoh.length + s.hg[other].record.pov.length) ? `${n(s, lean)} won when it mattered. ${n(s, other)} rode coattails.` : `${n(s, lean)} managed the house. People don't give that enough credit.` });
      if (rt.length >= 6) break;
    }
    event(ctx, 'The Jury Debates', { lines: rt });
    act(ctx, 'Facing the Jury');
    const jq = d.order.slice(0, Math.min(3, d.order.length));
    const qlines = [];
    for (const j of jq) {
      const f = d.finalists.slice().sort((a, b) => getRel(s, j, a).aff - getRel(s, j, b).aff)[0];
      const c = (s.conflicts || []).find(x => x.a === j && x.b === f);
      qlines.push({ sp: j, t: c ? `${n(s, f)}, you ${c.aSays.replace(/\bme\b/g, 'me').replace(/^has /, 'have ').replace(/^is /, 'are ')}. Why should I reward that?` : `${n(s, f)}, what's one move you made that nobody else in this house could have made?` });
      qlines.push({ sp: f, t: c ? `Because it was a game, and I played it. I'm sorry it hurt you. I'd make the same move again.` : rng.pick([`I kept relationships with people on both sides, and nobody ever turned on me.`, `I won when I had to win. Every time my back was against the wall, I came through.`, `I made the hard calls and I owned them to your face.`]) });
    }
    event(ctx, 'Jury Questions', { lines: qlines });
    event(ctx, 'Final Pleas', { lines: d.finalists.map(f => ({ sp: f, t: `${goalLine(s, f)} I played this game ${s.hg[f].record.hoh.length + s.hg[f].record.pov.length >= 3 ? 'with my competition wins and my relationships' : 'with my relationships and my loyalty'}. Thank you for this summer. I'm asking for your vote.` })) });
    act(ctx, 'The Jury Votes');
    host(ctx, `Jurors, it's time to vote for the winner of Big Brother.`);
    const used = new Set();
    const pickU = arr => { const o = arr.filter(x => !used.has(x)); const p = rng.pick(o.length ? o : arr); used.add(p); return p; };
    const lines = d.order.map(j => {
      const f = d.votes[j], o = d.finalists.find(x => x !== f);
      const c = (s.conflicts || []).find(x => x.a === j && x.b === o);
      const F = n(s, f), O = n(s, o);
      const why = c ? pickU([`${O}, you ${toYou(c.aSays)}. I haven't forgotten.`, `I said I'd vote with my head. My head still remembers what ${O} did.`])
        : bond(s, j, f).intimacy > 30 || getRel(s, j, f).aff > 50 ? pickU([`${F}, you were my best friend in that house, and you played your heart out.`, `${F}, I'm proud of you. I know how hard this was.`, `${F}, you had my back from day one. I'm returning the favor.`])
        : (s.memory[j].grudges[o] || 0) > 30 ? pickU([`${O}, I can't reward the way you played me.`, `${O}, you made it personal with me. This is personal too.`])
        : (s.hg[f].record.hoh.length + s.hg[f].record.pov.length) >= 3 ? pickU([`${F}, you won when it mattered.`, `${F}, your competition record speaks for itself.`])
        : pickU([`I'm voting for the better game.`, `This one was close for me. I went with who controlled more of the summer.`, `I respect you both. But one of you played harder.`]);
      return { sp: j, t: `${why} I vote for ${F} to win Big Brother.` };
    });
    event(ctx, 'Jury Votes', { lines });
    host(ctx, `By a vote of ${d.tally[d.winner]}-${d.tally[d.runnerUp]}, ${F(s, d.winner)}, you are the winner of Big Brother!`);
    host(ctx, `Your runner-up is ${F(s, d.runnerUp)}!`);
    ctx.highlights.push(`${n(s, d.winner)} won Big Brother`);
  }
  const afh = page(ctx, 'afh');
  if (afh) host(ctx, `America's Favorite Houseguest is... ${F(s, afh.data.winner)}!`);
}

// What each player has riding on a competition, read from the game state.
function stakes(ctx, p) {
  const s = ctx.s, d = p.data, r = d.result;
  if (!r) return [];
  const out = [];
  if (p.title === 'PoV Competition') {
    const vc = s.pages.find(x => x.type === 'vetoCeremony' && x.week === p.week);
    const noms = vc?.data.nominees || s.pages.filter(x => x.type === 'nominations' && x.week === p.week).pop()?.data.finalNominees || [];
    const hoh = vc?.data.hoh;
    const plan = s.pages.find(x => x.type === 'nominations' && x.week === p.week)?.data.plan;
    for (const id of r.players) {
      if (noms.includes(id)) out.push(`${n(s, id)} is on the block and needs this to save ${n(s, id) === n(s, id) ? 'themselves' : ''}.`.replace(' themselves', ' ' + (s.cast[id].gender === 'F' ? 'herself' : s.cast[id].gender === 'M' ? 'himself' : 'themselves')));
      else if (id === hoh) out.push(plan?.backdoor ? `HOH ${n(s, id)} wants the Veto used — the backdoor depends on it.` : `HOH ${n(s, id)} wants to keep the nominations exactly where they are.`);
      else {
        const friend = noms.find(x => getRel(s, id, x).aff > 35);
        if (friend) out.push(`${n(s, id)} could pull ${n(s, friend)} off the block.`);
        else if (ctx.rng.chance(0.5)) out.push(`${n(s, id)} could be the replacement nominee if the Veto is used, so ${n(s, id)} wants control of it.`);
      }
    }
    return [out.join(' ')].filter(Boolean);
  }
  if (p.title === 'HoH Competition') {
    const prev = s.pages.filter(x => x.type === 'eviction' && x.week === p.week - 1).pop();
    const ranked = r.players.slice().sort((a, b) => (s.hg[b].record.nominations || 0) - (s.hg[a].record.nominations || 0));
    for (const id of ranked.slice(0, 2)) if (s.hg[id].record.nominations >= 2) out.push(`${n(s, id)} has been on the block ${s.hg[id].record.nominations} times and badly needs safety.`);
    if (prev) { const mourner = r.players.slice().sort((a, b) => getRel(s, b, prev.data.evicted).aff - getRel(s, a, prev.data.evicted).aff)[0]; if (mourner && getRel(s, mourner, prev.data.evicted).aff > 35) out.push(`${n(s, mourner)} just lost ${n(s, prev.data.evicted)} and wants revenge.`); }
    const al = s.alliances.filter(a => a.active).map(a => ({ a, m: a.members.filter(x => r.players.includes(x)) })).sort((x, y) => y.m.length - x.m.length)[0];
    if (al && al.m.length >= 3) out.push(`${al.a.name} has ${al.m.length} players in this competition. If any of them wins, the alliance runs the week.`);
    return [out.join(' ')].filter(Boolean);
  }
  return [];
}

// Coverage check: an episode below 10,000 words gets every Diary Room session its houseguests
// recorded during these days that hasn't aired yet — real sessions, recorded at the time, each
// placed in a chapter about the person it's about. Nothing is repeated and nothing is invented.
const EP_MIN_WORDS = 10000;
function coverageCheck(ctx) {
  const s = ctx.s;
  if (words(s, ctx.segs) >= EP_MIN_WORDS) return;
  // Keep the cliffhanger at the very end.
  const tail = ctx.segs.length && ctx.segs[ctx.segs.length - 1].k === 'cliff' ? ctx.segs.pop() : null;
  try { fillCoverage(ctx); } finally { if (tail) ctx.segs.push(tail); }
}
function fillCoverage(ctx) {
  const s = ctx.s;
  // Still short: real Live Feed conversations from these days that were held back only because
  // the same people had already been shown doing the same kind of thing. Each one is a different
  // conversation (the feeds' own story ledger keeps a situation from repeating within days), so
  // they air in time order under their own heading rather than being cut.
  if (words(s, ctx.segs) < EP_MIN_WORDS) {
    // Every feed scene from these days (and the night before) that no episode has aired yet.
    const airedAnywhere = new Set();
    for (const ep of allEpisodes(s)) for (const g of ep.segments || []) if (g.k === 'scene' && g.ref) airedAnywhere.add(g.ref.day + ':' + g.ref.i);
    for (const g of ctx.segs) if (g.k === 'scene' && g.ref) airedAnywhere.add(g.ref.day + ':' + g.ref.i);
    const extra = [];
    for (const f of s.feeds) {
      if (f.day < ctx.from - 1 || f.day > ctx.to) continue;
      f.entries.forEach((e, i) => { const key = f.day + ':' + i; if (!ctx.used[key] && !airedAnywhere.has(key) && !(e.airedIn && e.airedIn !== ctx.spec.key) && e.type !== 'update' && (e.lines || []).some(l => l.sp) && !validateFeedEntry(s, e, f.day).length) extra.push({ e, day: f.day, i, key }); });
    }
    extra.sort((a, b) => a.day - b.day || a.e.hour - b.e.hour);
    if (extra.length) act(ctx, 'More From the Live Feeds');
    let lastDay = null;
    for (const x of extra) {
      if (words(s, ctx.segs) >= EP_MIN_WORDS * 1.1) break;
      ctx.used[x.key] = true;
      if (x.day !== lastDay) { lastDay = x.day; narr(ctx, `Day ${x.day}.`); }
      x.e.airedIn = ctx.spec.key;
      push(ctx, { k: 'scene', day: x.day, hour: x.e.hour, time: x.e.time, where: x.e.where && x.e.where !== 'house' && x.e.where !== 'private' ? x.e.where : null, who: (x.e.who || []).slice(0, 6), summary: x.e.summary, ref: { day: x.day, i: x.i } });
    }
  }
  const pool = s.diaries.filter(d => !d.aired && (d.day ?? 0) >= ctx.from - 3 && (d.day ?? 0) <= ctx.to
    && !['evictedAlly', 'finalist', 'comp'].includes(d.moment) && !(d.voteDay && ctx.spec.kind !== 'live') && d.lines?.length && !validateDiary(s, d).length);
  // Group by who/what the session is about, so each chapter is one storyline.
  const groups = {};
  for (const d of pool) (groups[d.about || d.id] ||= []).push(d);
  const order = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length);
  if (pool.length) act(ctx, 'In the Diary Room');
  for (const k of order) {
    if (words(s, ctx.segs) >= EP_MIN_WORDS * 1.2) break;
    const ds = groups[k].sort((a, b) => (a.day - b.day) || ((a.pageIdx || 0) - (b.pageIdx || 0)));
    if (s.cast[k] && ds.length >= 2) narr(ctx, rng1(ctx, [`Around the house, everyone has an opinion about ${n(s, k)}.`, `This week, ${n(s, k)} is on a lot of minds.`, `The house sizes up ${n(s, k)}.`]).replace(/^(.)/, c => c.toUpperCase()));
    for (const d of ds) { d.aired = ctx.spec.key; push(ctx, { k: 'dr', id: d.id, lines: d.lines, ref: s.diaries.indexOf(d) }); }
  }
  // Still short and the jury has started: the jury house. The newest juror arrives and tells the
  // others how they went out (from the game record), and each juror gives their read on the people
  // still in the house — from what they knew and felt on the day they left, nothing later.
  if (words(s, ctx.segs) < EP_MIN_WORDS) juryHouse(ctx);
  // Late in the season: each remaining houseguest makes their case in the Diary Room (their real
  // record, and how they think the jury sees them).
  if (words(s, ctx.segs) < EP_MIN_WORDS) {
    const left = ctx.spec.kind === 'finale' ? Object.keys(s.hg).filter(x => ['winner', 'runnerUp', 'active'].includes(s.hg[x].status)) : activeIds(s).filter(x => inHouse(s, x, ctx.to));
    if (left.length <= 7 && Object.values(s.hg).some(h => h.status === 'jury')) {
      let opened = false;
      for (const x of left) {
        if (words(s, ctx.segs) >= EP_MIN_WORDS * 1.05) break;
        const d = diarySession(s, ctx.rng, x, 'resume', {});
        d.day = ctx.to; d.week = ctx.week; d.forBroadcast = true; d.pageIdx = s.pages.length; d.aired = ctx.spec.key;
        if (!d.lines.length || validateDiary(s, d).length) continue;
        if (!opened) { act(ctx, 'Making Their Case'); opened = true; }
        s.diaries.push(d);
        push(ctx, { k: 'dr', id: x, lines: d.lines, ref: s.diaries.length - 1 });
      }
    }
  }
  // The final few: each remaining houseguest on each of the others — how it started, what
  // happened between them, and where it stands — all from the season record.
  if (words(s, ctx.segs) < EP_MIN_WORDS) {
    const left = ctx.spec.kind === 'finale' ? Object.keys(s.hg).filter(x => ['winner', 'runnerUp', 'active'].includes(s.hg[x].status)) : activeIds(s).filter(x => inHouse(s, x, ctx.to));
    if (left.length <= 4) {
      let opened = false;
      for (const x of left) for (const y of left) {
        if (x === y || words(s, ctx.segs) >= EP_MIN_WORDS * 1.05) continue;
        const d = diarySession(s, ctx.rng, x, 'arc', { about: y });
        d.day = ctx.to; d.week = ctx.week; d.forBroadcast = true; d.pageIdx = s.pages.length; d.aired = ctx.spec.key; d.about = y;
        if (d.lines.length < 2 || validateDiary(s, d).length) continue;
        if (!opened) { act(ctx, 'How We Got Here'); opened = true; }
        s.diaries.push(d);
        push(ctx, { k: 'dr', id: x, lines: d.lines, ref: s.diaries.length - 1 });
      }
    }
  }
  // With four or fewer left, the show replays the season week by week — once — from the record:
  // who won HOH, what they said at the nomination ceremony, what the Veto did, who went home.
  // (Picked up where it left off if one episode can't fit the whole season.)
  if (words(s, ctx.segs) < EP_MIN_WORDS && !s.recapDone) {
    const left = Object.keys(s.hg).filter(x => inHouse(s, x, ctx.from) && ['active', 'winner', 'runnerUp', 'jury'].includes(s.hg[x].status) && !(s.pages.some(p => (p.type === 'eviction' || p.type === 'finalEviction') && p.data.evicted === x && p.day < ctx.from)));
    const weeks = [...new Set(s.pages.filter(p => p.type === 'nominations' && p.day <= ctx.to).map(p => p.week))].filter(w => w > (s.recapUpTo || 0));
    if (left.length <= 3 && weeks.length) {
      act(ctx, s.recapUpTo ? 'The Season So Far, Continued' : 'The Season So Far');
      for (const w of weeks) {
        s.recapUpTo = w;
        const nm = s.pages.find(p => p.type === 'nominations' && p.week === w), d = nm.data;
        const vc = s.pages.find(p => p.type === 'vetoCeremony' && p.week === w);
        const ev = s.pages.find(p => p.type === 'eviction' && p.week === w);
        const paras = [`${n(s, d.hoh)} won Head of Household and nominated ${listNames((d.nominees || []).map(x => n(s, x)))}.${d.plan?.backdoor ? ` It was a backdoor: the real target was ${n(s, d.plan.target)}.` : ''}`];
        const speechLines = (d.nominees || []).filter(x => d.speeches?.[x]).map(x => ({ sp: d.hoh, t: d.speeches[x], q: 1 }));
        if (vc) paras.push(vc.data.decision.use ? `${n(s, vc.data.holder)} won the Veto and used it on ${n(s, vc.data.decision.on)}${vc.data.replacement ? `; ${n(s, vc.data.chooser)} named ${n(s, vc.data.replacement)} as the replacement${vc.data.backdoor ? ' — the backdoor worked' : ''}` : ''}.` : `${n(s, vc.data.holder)} won the Veto and didn't use it.`);
        if (ev) paras.push(`${N(s, ev.data.evicted)} was evicted${ev.data.vote ? `, ${ev.data.vote.replace(' Vote', '')}` : ''}.`);
        event(ctx, `Week ${w}`, { paras, lines: speechLines });
        if (words(s, ctx.segs) >= EP_MIN_WORDS * 1.05) break;
      }
      if (s.recapUpTo >= Math.max(...s.pages.filter(p => p.type === 'nominations').map(p => p.week))) s.recapDone = true;
    }
  }
  // Late in the season (six or fewer left), the show looks back at each remaining houseguest's
  // road so far — their real season record and archive Diary Room clips. Once per houseguest.
  if (words(s, ctx.segs) < EP_MIN_WORDS && ctx.spec.kind !== 'finale') {
    const left = activeIds(s).filter(x => inHouse(s, x, ctx.to));
    if (left.length <= 6) {
      const due = left.filter(x => !(s.roadAired ||= {})[x]);
      if (due.length) act(ctx, 'The Road So Far');
      // One houseguest's road per episode, so every late episode gets one.
      for (const x of due.slice(0, words(s, ctx.segs) < EP_MIN_WORDS * 0.75 ? 2 : 1)) {
        if (words(s, ctx.segs) >= EP_MIN_WORDS * 1.05) break;
        s.roadAired[x] = ctx.spec.key;
        retrospective(ctx, x);
      }
    }
  }
  // Still short (usually late in the season, with few houseguests left): each houseguest goes
  // through the house person by person in the Diary Room — their own read of every remaining
  // player, recorded at the end of these days and limited to what they know by then.
  if (words(s, ctx.segs) >= EP_MIN_WORDS) return;
  const people = activeIds(s).filter(x => inHouse(s, x, ctx.to));
  if (people.length < 2) return;
  act(ctx, 'Where Everyone Stands');
  narr(ctx, `Before the next twist in the game, we asked every houseguest to go through the house, one name at a time.`);
  for (const x of people) {
    if (words(s, ctx.segs) >= EP_MIN_WORDS * 1.15) break;
    const d = diarySession(s, ctx.rng, x, 'rankings', {});
    d.day = ctx.to; d.week = ctx.week; d.forBroadcast = true; d.pageIdx = s.pages.length; d.aired = ctx.spec.key;
    if (!d.lines.length || validateDiary(s, d).length) continue;
    s.diaries.push(d);
    push(ctx, { k: 'dr', id: x, lines: d.lines, ref: s.diaries.length - 1 });
  }
}

// After a competition airs, the players' own Diary Rooms about it (recorded right after).
function compReactions(ctx, page) {
  const s = ctx.s;
  const idx = page?.idx;
  if (idx === undefined) return;
  const ds = s.diaries.filter(d => d.moment === 'comp' && d.compPage === idx && !d.aired);
  // winner first, then the rest in finishing order
  ds.sort((a, b) => (a.lines[0] || '').length - (b.lines[0] || '').length);
  const win = page.data.result?.winner;
  for (const d of ds.sort((a, b) => (b.id === win) - (a.id === win))) { d.aired = ctx.spec.key; push(ctx, { k: 'dr', id: d.id, lines: d.lines, ref: s.diaries.indexOf(d) }); }
}

const BUILDERS = { premiere1, premiere2, sunday, wednesday, live: liveEviction, finalHoh1, finale };

// ---------------------------------------------------------------------------------------------
export function sceneLines(s, g) {
  if (g.lines) return g.lines;
  const f = g.ref ? s.feeds.find(x => x.day === g.ref.day) : null;
  return f?.entries[g.ref.i]?.lines || [];
}
function words(s, segs) {
  let w = 0;
  const c = t => { if (t) w += String(t).split(/\s+/).filter(Boolean).length; };
  for (const g of segs) { c(g.text); c(g.title); c(g.summary); (g.k === 'scene' ? sceneLines(s, g).filter(l => !(l.sp === null && l.t === g.summary)) : (g.lines || [])).forEach(l => c(typeof l === 'string' ? l : l.t)); (g.paras || []).forEach(c); }
  return w;
}

export function allEpisodes(s) {
  return Object.keys(s.episodes || {}).map(Number).sort((a, b) => a - b).flatMap(w => s.episodes[w] || []).filter(e => e.segments).sort((a, b) => (a.number || 0) - (b.number || 0));
}

export function refreshEpisodes(s) {
  if (s.fast) return;
  s.episodes ||= {}; s.epCursor ||= {};
  // Saves from older versions stored three generic episodes per week; replace them.
  for (const w of Object.keys(s.episodes)) if ((s.episodes[w] || []).some(e => !e.key)) delete s.episodes[w];
  const built = new Set(allEpisodes(s).map(e => e.key));
  for (const spec of planEpisodes(s)) {
    const complete = spec.steps.every(([w, steps]) => steps.every(i => stepDone(s, w, i)));
    if (!complete) break;                                   // episodes air in order
    if (built.has(spec.key)) {
      const ep = allEpisodes(s).find(e => e.key === spec.key);
      if (ep && spec.tailHoh && !ep.tailDone) {
        const hohIdx = cfgOf(s, spec.tailHoh).steps.indexOf('hoh');
        if (stepDone(s, spec.tailHoh, hohIdx)) {
          const ctx = makeCtx(s, spec, makeRng(((s.seed >>> 0) ^ (spec.key.length * 7919) ^ 0x5bd1e995) >>> 0));
          ctx.segs = [];
          // drop the provisional cliffhanger before adding the HOH
          if (ep.segments.length && ep.segments[ep.segments.length - 1].k === 'cliff') ep.segments.pop();
          liveTail(ctx, spec.tailHoh);
          ep.segments.push(...ctx.segs);
          ep.highlights.push(...ctx.highlights);
          ep.words = words(s, ep.segments);
          ep.tailDone = true;
        }
      }
      continue;
    }
    const rng = makeRng(((s.seed >>> 0) ^ Math.imul(spec.key.split('').reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7), 2654435761)) >>> 0);
    const ctx = makeCtx(s, spec, rng);
    BUILDERS[spec.kind](ctx);
    coverageCheck(ctx);
    if (spec.tailHoh) {
      const hohIdx = cfgOf(s, spec.tailHoh)?.steps.indexOf('hoh');
      if (hohIdx >= 0 && stepDone(s, spec.tailHoh, hohIdx)) { liveTail(ctx, spec.tailHoh); ctx.tailDone = true; }
      else cliff(ctx, `Next: the race for Head of Household begins.`);
    }
    s.epSeq = (s.epSeq || 0) + 1;
    const ep = { key: spec.key, number: s.epSeq, week: spec.store, title: spec.title, kind: spec.kind, segments: ctx.segs, highlights: ctx.highlights, days: [ctx.from, ctx.to], tailDone: !!ctx.tailDone };
    ep.words = words(s, ep.segments);
    (s.episodes[spec.store] ||= []).push(ep);
    if (spec.w === spec.store || spec.kind !== 'finale') s.epCursor[spec.w] = Math.max(s.epCursor[spec.w] || 0, ctx.to);
  }
}

// Kept for older callers.
export function buildWeekEpisodes(s) { refreshEpisodes(s); }

function juryHouse(ctx) {
  const s = ctx.s;
  const evDay = (j) => s.pages.find(p => (p.type === 'eviction' || p.type === 'finalEviction') && p.data.evicted === j);
  const jurors = Object.keys(s.hg).filter(j => s.hg[j].status === 'jury' || (s.juryOrder || []).includes(j)).filter(j => { const e = evDay(j); return e && e.day <= ctx.to; });
  if (!jurors.length) return;
  const house = ctx.spec.kind === 'finale' ? Object.keys(s.hg).filter(x => ['winner', 'runnerUp', 'active'].includes(s.hg[x].status)) : activeIds(s).filter(x => inHouse(s, x, ctx.to));
  if (!house.length) return;
  const said = (s.jurySaid ||= {});
  const names = Object.values(s.cast).map(c => c.nickname).sort((a, b) => b.length - a.length);
  const norm = (x) => names.reduce((a, nm) => a.split(nm).join('X'), x).toLowerCase().replace(/\d+/g, 'n').replace(/[^a-z ]/g, '').trim();
  const pickNew = (opts) => { const o = opts.filter(Boolean).find(x => !said[norm(x)]); if (o) said[norm(o)] = 1; return o || null; };
  const lines = [];
  // The newest juror, if they arrived during these days.
  const newest = jurors.slice().sort((a, b) => evDay(b).day - evDay(a).day)[0];
  const ne = evDay(newest);
  if (ne.day >= ctx.from - 1 && !(s.juryArrived ||= {})[newest]) {
    s.juryArrived[newest] = true;
    const noms = s.pages.find(p => p.type === 'nominations' && p.week === ne.week);
    const vc = s.pages.find(p => p.type === 'vetoCeremony' && p.week === ne.week);
    const by = vc?.data.replacement === newest ? vc.data.chooser : noms?.data.hoh;
    const how = vc?.data.replacement === newest ? `${n(s, by)} named me as the replacement nominee${vc.data.backdoor ? ' — it was a backdoor the whole time' : ''}` : by ? `${n(s, by)} nominated me` : `I lost the vote`;
    const others = jurors.filter(j => j !== newest);
    lines.push({ sp: null, t: `${n(s, newest)} walks into the jury house${others.length ? `. ${listNames(others.map(j => n(s, j)))} ${others.length > 1 ? 'are' : 'is'} waiting` : ''}.` });
    if (others.length) lines.push({ sp: others[0], t: pickNew([`Okay, sit down. What happened?`, `Tell us everything. Who did it?`, `We watched you walk out. Talk.`]) || 'Tell us.' });
    lines.push({ sp: newest, t: `${how}, and it was ${ne.data.vote ? ne.data.vote.replace(' Vote', '') : 'not close'}.${ne.data.vote && /\d+-0/.test(ne.data.vote) ? ' Nobody even pretended.' : ''}` });
  }
  // Each remaining houseguest, discussed juror by juror — every juror's read frozen at the day
  // they left. A second round goes deeper (a different true thing each time) if there's time.
  for (let round = 0; round < 2; round++) for (const h of house) for (const j of jurors) {
    const d = evDay(j).day;
    {
      if (words(s, ctx.segs) + lines.reduce((a, l) => a + String(l.t).split(/\s+/).length, 0) >= EP_MIN_WORDS * 1.05) break;
      const neg = getRel(s, j, h).aff < 0 || (s.conflicts || []).some(c => c.a === j && c.b === h);
      const cs = caseAgainst(s, j, h, d)[0];
      const vr = cs && cs.kind !== 'numbers' ? voicedReason(s, ctx.rng, j, cs) : null;
      const opts = neg ? [grievanceNote(s, ctx.rng, j, h, d), ...(vr ? [vr.t, ...vr.alts] : [])] : relationshipNotes(s, ctx.rng, j, h, d);
      const lead = (x) => x ? `${n(s, h)}? ${x}` : null;
      const line = pickNew(opts.map(lead));
      if (line) lines.push({ sp: j, t: line });
    }
  }
  // Jury house conversations: each juror tells the others how they went out (once), and where
  // their vote is leaning tonight among the people left — with their reason.
  for (const j of jurors) {
    if (words(s, ctx.segs) + lines.reduce((a, l) => a + String(l.t).split(/\s+/).length, 0) >= EP_MIN_WORDS * 1.05) break;
    const e = evDay(j);
    if (!(s.juryStory ||= {})[j]) {
      s.juryStory[j] = ctx.spec.key;
      const nm = s.pages.find(p => p.type === 'nominations' && p.week === e.week), vc = s.pages.find(p => p.type === 'vetoCeremony' && p.week === e.week);
      const by = vc?.data.replacement === j ? vc.data.chooser : nm?.data.hoh;
      const asker = jurors.find(x => x !== j);
      if (asker) lines.push({ sp: asker, t: pickNew([`${n(s, j)}, you never told us the whole story. Week ${e.week} — what actually happened?`, `${n(s, j)}, walk us through Week ${e.week}.`, `Okay ${n(s, j)}, your turn. How did Week ${e.week} go so wrong?`]) || `${n(s, j)}, what happened in Week ${e.week}?` });
      const blame = by ? caseAgainst(s, j, by, e.day)[0] : null;
      lines.push({ sp: j, t: `${by ? `${n(s, by)} ${vc?.data.replacement === j ? 'named me as the replacement' : 'put me up'}` : 'I ended up on the block'}, and the vote was ${e.data.vote ? e.data.vote.replace(' Vote', '') : 'what it was'}.${blame && blame.kind !== 'numbers' ? ` And I know why — ${blame.first.charAt(0).toLowerCase() + blame.first.slice(1)}` : ''}` });
    }
    const lean = house.map(h => ({ h, sc: getRel(s, j, h).aff - (s.conflicts || []).filter(c => c.a === j && c.b === h).length * 40 })).sort((a, b) => b.sc - a.sc);
    if (lean.length >= 2) {
      const top = lean[0].h, low = lean[lean.length - 1].h;
      const why = relationshipNotes(s, ctx.rng, j, top, e.day);
      const against = caseAgainst(s, j, low, e.day)[0];
      const line = pickNew([...why.map(w => `If the vote were tonight, it's ${n(s, top)}. ${w}`), ...(against && against.kind !== 'numbers' ? [against.first, ...(against.alts || [])].map(f => `Tonight? Anyone but ${n(s, low)}. ${f}`) : [])]);
      if (line) lines.push({ sp: j, t: line });
    }
  }
  // With time to fill, the jurors look back together — moments two of them actually shared in
  // the house, each brought up once.
  const usedEv = (s.juryEvUsed ||= {});
  const total = () => words(s, ctx.segs) + lines.reduce((a, l) => a + String(l.t).split(/\s+/).length, 0);
  for (let guard = 0; guard < 40 && total() < EP_MIN_WORDS * 1.02 && jurors.length >= 2; guard++) {
    const a = ctx.rng.pick(jurors), b = ctx.rng.pick(jurors.filter(x => x !== a));
    const ev = (s.hist?.events || []).find(e => !usedEv[e.id] && e.who.includes(a) && e.who.includes(b) && memoryOf(s, e, a, b));
    if (!ev) continue;
    usedEv[ev.id] = 1;
    const m = memoryOf(s, ev, a, b), B = n(s, b);
    const you = m.replace(new RegExp(`^${B} and I `), 'we ').replace(new RegExp(`^${B} `), 'you ').replace(new RegExp(`\\b${B}\\b`, 'g'), 'you');
    const la = pickNew([`${B}, do you remember when ${you}?`, `Remember Day ${ev.day}, ${B}? ${cap(you.replace(/ on Day \d+$/, ''))}.`, `I was thinking about Day ${ev.day} — ${you.replace(/ on Day \d+$/, '')}.`, `${B}. Day ${ev.day}. ${cap(you.replace(/ on Day \d+$/, ''))}. Seems like years ago.`]);
    if (!la) continue;
    lines.push({ sp: a, t: la });
    const back = memoryOf(s, ev, b, a);
    const lb = back ? pickNew([`I remember. ${cap(back.replace(new RegExp(`\\b${n(s, a)}\\b`, 'g'), 'you'))}.`, `How could I forget? ${cap(back.replace(new RegExp(`\\b${n(s, a)}\\b`, 'g'), 'you'))}.`, `That was back when we both still thought we'd win.`]) : null;
    if (lb) lines.push({ sp: b, t: lb });
  }
  if (lines.length < 2) return;
  act(ctx, 'At the Jury House');
  push(ctx, { k: 'scene', day: ctx.to, time: 'Jury house', where: 'the jury house', who: jurors.slice(0, 6), summary: `At the jury house, ${listNames(jurors.map(j => n(s, j)))} talk about the people still in the game.`, lines });
}
