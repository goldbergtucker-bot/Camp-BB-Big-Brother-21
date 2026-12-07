// Screens: Live Feeds, Episodes (with Diary Room), Popularity, Odds.
import { escapeHtml as e, ordinal } from '../core/util.js';
import { timeline } from '../game/continuity.js';
import { validateEntry, logFeedProblem } from '../social/feedcheck.js';

const nk = (s, id) => e(s.cast[id]?.nickname ?? '?');
const pic = (s, id) => s.cast[id] ? `<img class="mini" src="${s.cast[id].portrait}" alt="" title="${e(s.cast[id].nickname)}">` : '';

const FILTERS = {
  all: () => true,
  updates: x => x.type === 'update',
  game: x => ['strategy', 'hohPitch', 'alliance', 'allianceForm', 'final2', 'campaign', 'gossip', 'leak', 'paranoia', 'speculation', 'voteTalk', 'comeback'].includes(x.type),
  drama: x => x.type === 'conflict' || (['fight', 'confrontation', 'apology', 'reaction'].includes(x.type) && x.drama >= 1.5) || x.drama >= 3,
  emotional: x => ['emotional', 'friendship', 'personal', 'breakdown', 'comfort', 'homesick', 'bonding', 'aftermath'].includes(x.type),
  showmance: x => x.type === 'flirt',
  social: x => ['activity', 'group', 'solo', 'chat', 'cooking', 'workout', 'hangout', 'chores', 'joke', 'hohRoom', 'haveNot', 'celebration'].includes(x.type),
};
const FILTER_LABELS = { all: 'Everything', updates: 'Feed updates only', game: 'Game talk', drama: 'Drama', emotional: 'Emotional', showmance: 'Showmance', social: 'Everyday life' };

export function linesHtml(s, lines) {
  return (lines || []).filter(l => l && typeof l.t === 'string' && l.t.trim()).map(l => l.sp ? `<div class="ln"><b>${nk(s, l.sp)}:</b> ${e(l.t)}</div>` : `<div class="ln act">(${e(l.t)})</div>`).join('');
}

export function feedsScreen(app) {
  const s = app.season;
  if (!s.feeds.length) return `<p class="desc">The Live Feeds start once the houseguests have lived through their first day. Proceed with the season and check back.</p>`;
  const v = app.view;
  const weekFeeds = s.feeds.filter(f => f.week === v.week);
  const weeksWithFeeds = [...new Set(s.feeds.map(f => f.week))];
  const feed = weekFeeds.find(f => f.day === v.day) || weekFeeds[weekFeeds.length - 1] || s.feeds[s.feeds.length - 1];
  const filter = FILTERS[v.filter || 'all'] ? (v.filter || 'all') : 'all';
  const showAi = v.showOriginal ? false : true;
  const weekTabs = weeksWithFeeds.map(w => `<span class="chip ${w === feed.week ? 'on' : ''}" data-action="feedWeek" data-week="${w}">${e(s.config.weeks[w - 1].label)}</span>`).join('');
  const dayTabs = s.feeds.filter(f => f.week === feed.week).map(f => `<span class="chip ${f.day === feed.day ? 'on' : ''}" data-action="feedDay" data-week="${f.week}" data-day="${f.day}">Day ${f.day}</span>`).join('');
  const chips = Object.keys(FILTERS).map(k => `<span class="chip ${k === filter ? 'on' : ''}" data-action="feedFilter" data-filter="${k}">${FILTER_LABELS[k]}</span>`).join('');
  // Every entry is validated before display (a repaired copy; saved data is repaired on load).
  // Anything that can't be shown is logged with its cause — never rendered as a blank card.
  const valid = [];
  for (const raw of feed.entries || []) {
    const { entry, problems } = validateEntry(s, raw, { day: feed.day, mutate: false });
    if (!entry) { logFeedProblem(s, { day: feed.day, time: raw?.time, type: raw?.type, problems, action: 'not displayed' }); continue; }
    valid.push(entry);
  }
  const entries = valid.filter(FILTERS[filter]);
  const aiCount = feed.entries.filter(x => x.aiLines).length;
  const aiBar = s.settings.aiEndpoint
    ? `<div class="btns"><button class="btn" data-action="aiDay" data-day="${feed.day}">${aiCount ? `Rewrite the rest with AI (${aiCount}/${feed.entries.length} done)` : 'Rewrite this day\'s dialogue with AI'}</button>${aiCount ? `<button class="btn" data-action="toggleOriginal">${v.showOriginal ? 'Show AI dialogue' : 'Show simulated dialogue'}</button>` : ''}</div>${app.aiStatus ? `<p class="msg">${e(app.aiStatus)}</p>` : ''}`
    : `<p class="note">Dialogue is written by the built-in personality engine. To have an AI model rewrite it, add your AI endpoint in Advanced Options.</p>`;
  const list = entries.map(x => {
    const lines = (showAi && x.aiLines ? x.aiLines : x.lines).filter(l => !(l.sp === null && l.t === x.summary));
        if (!lines.length) {
      // Nothing beyond the summary: a one-line feed update, not an empty expandable card.
      const cls1 = x.type === 'update' ? (x.kind === 'event' ? 'hl-event' : x.kind === 'routine' ? 'hl-routine' : 'hl-game') : 'hl-scene';
      return `<div class="feed ${cls1} compact"><span class="ftime">${e(x.time)} BBT</span> – <span class="fsum">${e(x.summary)}</span></div>`;
    }
    const tl = timeline(s);
    const cb = (x.who || []).filter(id => tl.comebackFrom[id] !== undefined && feed.day >= tl.comebackFrom[id] && feed.day < (tl.comebackUntil[id] ?? Infinity));
    const tag = x.drama >= 3 ? '<span class="badge hot">big moment</span>' : '';
    const cls = x.type === 'update' ? (x.kind === 'event' ? 'hl-event' : x.kind === 'routine' ? 'hl-routine' : 'hl-game') : 'hl-scene';
    return `<details class="feed ${cls}" ${v.expandAll ? 'open' : ''}><summary><span class="ftime">${e(x.time)} BBT</span> – <span class="fsum">${e(x.summary)}</span> ${tag}${cb.length ? `<span class="badge" title="Camp Comeback members live in the house but can't compete or vote">Camp Comeback: ${cb.map(id => nk(s, id)).join(', ')}</span>` : ''}${x.aiLines && showAi ? '<span class="badge">AI</span>' : ''}</summary><div class="fwho">${x.who.slice(0, 6).map(id => pic(s, id)).join('')}${x.where && x.where !== 'house' ? ` <span class="note" style="margin:0">${e(x.where)}</span>` : ''}</div><div class="dialogue">${linesHtml(s, lines)}${x.aiRejected && !x.aiLines ? `<p class="note">AI rewrite rejected by the validator: ${e(x.aiRejected.join('; '))}</p>` : ''}</div></details>`;
  }).join('');
  return `<p class="desc">Chronological highlights from inside the house. Every entry is something that actually happened in the simulation, and each one changed relationships, information or plans. Click an entry for the full conversation.</p>
    <div class="chips">${weekTabs}</div><div class="chips">${dayTabs}</div><div class="chips">${chips}<span class="chip" data-action="expandAll">${v.expandAll ? 'Collapse all' : 'Expand all'}</span></div>
    <p class="cat">${e(feed.label || '')} · Day ${feed.day} · ${entries.length} of ${feed.entries.length} highlights</p>
    ${aiBar}
    <div class="feedlist hl-list">${list || '<p class="note">Nothing in this category today.</p>'}</div>`;
}

export function episodesScreen(app) {
  const s = app.season;
  const weeks = Object.keys(s.episodes).map(Number).filter(w => (s.episodes[w] || []).length).sort((a, b) => a - b);
  if (!weeks.length) return `<p class="desc">Episodes air as the game reaches each broadcast. Premiere Part 1 airs once the Camp Director has banished four campers.</p>`;
  const w = weeks.includes(app.view.week) ? app.view.week : weeks[weeks.length - 1];
  const eps = s.episodes[w];
  const epIdx = Math.min(app.view.ep || 0, eps.length - 1);
  const ep = eps[epIdx];
  const tabs = weeks.map(x => `<span class="chip ${x === w ? 'on' : ''}" data-action="epWeek" data-week="${x}">${e(s.config.weeks[x - 1].label)}</span>`).join('');
  const epTabs = eps.map((x, i) => `<span class="chip ${i === epIdx ? 'on' : ''}" data-action="epPick" data-ep="${i}">${x.number ? `Ep. ${x.number}: ` : ''}${e(x.title)}</span>`).join('');
  const seg = g => {
    if (g.k === 'act') return `<h3 class="ep-act">${e(g.title)}</h3>`;
    if (g.k === 'cliff') return `<p class="narr ep-cliff"><b>NEXT TIME:</b> <i>${e(g.text)}</i></p>`;
    if (g.k === 'narration') return `<p class="narr"><b>NARRATOR:</b> ${e(g.text)}</p>`;
    if (g.k === 'host') return `<p class="narr"><b>JULIE:</b> ${e(g.text)}</p>`;
    if (g.k === 'dr') {
      const d = typeof g.ref === 'number' ? s.diaries[g.ref] : null;
      const lines = (d?.aiLines?.length ? d.aiLines : g.lines || []).filter(t => typeof t === 'string' && t.trim());
      if (!lines.length || !s.cast[g.id]) return '';
      return `<div class="dr"><div class="drlabel">${g.intro ? 'MEET THE HOUSEGUEST' : g.archive ? 'DIARY ROOM · ' + e(g.archive.toUpperCase()) : g.deliberation ? 'DIARY ROOM · THE DELIBERATION' : 'DIARY ROOM'}</div>${pic(s, g.id)} <b>${nk(s, g.id)}</b>${lines.map(t => `<p>"${e(t)}"</p>`).join('')}</div>`;
    }
    if (g.k === 'event' && !g.text && !(g.paras || []).length && !(g.lines || []).length) return '';
    if (g.k === 'event') return `<div class="evt"><div class="evtitle">${e(g.title)}</div>${g.text ? `<p>${e(g.text)}</p>` : ''}${(g.paras || []).map(p => `<p>${e(p)}</p>`).join('')}${g.lines ? linesHtml(s, g.lines) : ''}</div>`;
    if (g.k === 'scene') {
      const f = g.ref ? s.feeds.find(x => x.day === g.ref.day) : null;
      const entry = f?.entries[g.ref.i];
      const ai = entry?.aiLines?.some?.(l => l && l.sp) ? entry.aiLines : null;
      const lines = (ai || g.lines || entry?.lines || []).filter(l => l && !(l.sp === null && l.t === g.summary));
      if (!g.summary && !lines.length) return '';
      return `<div class="scene"><div class="stime">${g.day ? 'Day ' + g.day + ' · ' : ''}${e(g.time || '')}${g.where ? ' · ' + e(g.where) : ''}</div><p class="ssum">${e(g.summary)}</p>${linesHtml(s, lines)}</div>`;
    }
    return '';
  };
  const total = Object.values(s.episodes).flat().length;
  const ai = s.settings.aiEndpoint ? `<div class="btns"><button class="btn" data-action="aiDiaries" data-week="${w}">Rewrite this week's Diary Rooms with AI</button></div>${app.aiStatus ? `<p class="msg">${e(app.aiStatus)}</p>` : ''}` : '';
  return `<p class="desc">Episodes follow the real Big Brother 21 broadcast schedule — a two-part premiere, then Sunday (HOH &amp; nominations), Wednesday (Veto) and Thursday (live eviction) shows. Each one is edited from what actually happened: the game, the Live Feeds from the days it covers, and Diary Rooms that reflect only what each houseguest knew at the time. ${total} episode${total === 1 ? '' : 's'} aired so far.</p>
    <div class="chips">${tabs}</div><div class="chips">${epTabs}</div>${ai}
    <div class="transcript"><h2>${ep.number ? `Episode ${ep.number}: ` : ''}${e(ep.title)}</h2><p class="note" style="margin-top:0">${ep.words ? `${ep.words.toLocaleString()} words` : ''}${ep.days ? ` · Days ${ep.days[0]}–${ep.days[1]}` : ''}</p>${ep.segments.map(seg).join('')}</div>`;
}

export function popularityScreen(app) {
  const s = app.season;
  const hist = s.popHistory;
  if (!hist.length) return `<p class="desc">Popularity is measured after each eviction. Check back after the first eviction night.</p>`;
  const i = Math.min(app.view.i ?? hist.length - 1, hist.length - 1);
  const cur = hist[i], prev = hist[i - 1];
  const ids = Object.keys(cur.scores).sort((a, b) => cur.scores[b] - cur.scores[a]);
  const prevRank = prev ? Object.keys(prev.scores).sort((a, b) => prev.scores[b] - prev.scores[a]) : null;
  const tabs = hist.map((h, k) => `<span class="chip ${k === i ? 'on' : ''}" data-action="popPick" data-i="${k}">${e(h.label)}</span>`).join('');
  const rows = ids.map((id, r) => {
    const sc = cur.scores[id], pv = prev?.scores[id];
    const d = pv == null ? null : sc - pv;
    const pr = prevRank ? prevRank.indexOf(id) + 1 : null;
    const st = s.hg[id].status;
    return `<tr><td class="num">${r + 1}${pr ? ` <span class="note" style="margin:0">(${pr})</span>` : ''}</td><td><img src="${s.cast[id].portrait}">${nk(s, id)}${st !== 'active' && st !== 'winner' && st !== 'runnerup' ? ` <span class="badge">${st === 'comeback' ? 'Camp Comeback' : 'out'}</span>` : ''}</td><td class="num">${sc}</td><td class="num">${pv ?? '—'}</td><td class="num ${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${d == null ? '—' : (d > 0 ? '▲ +' : d < 0 ? '▼ ' : '') + d}</td><td><span class="bar" style="width:${sc * 1.6}px"></span></td></tr>`;
  }).join('');
  const events = (s.popEvents || []).filter(x => x.week === cur.week).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 10);
  return `<p class="desc">How viewers feel about each houseguest, measured weekly. Popularity comes from what people actually do on the feeds and in the game — likable moments, humor, kindness, fights, lies, betrayals, underdog moments — not just from winning.</p>
    <div class="chips">${tabs}</div>
    <table class="results"><tr><th class="num">Rank (prev)</th><th>Houseguest</th><th class="num">Score</th><th class="num">Previous</th><th class="num">Change</th><th></th></tr>${rows}</table>
    ${events.length ? `<p class="cat">Moments that moved the needle this week</p><ul class="rounds">${events.map(x => `<li>${nk(s, x.id)}: ${e(x.reason)} (${x.delta > 0 ? '+' : ''}${x.delta})</li>`).join('')}</ul>` : ''}`;
}

const FACTOR_LABELS = [['comp', 'Competition'], ['social', 'Social position'], ['alliance', 'Alliance strength'], ['strategy', 'Strategic position'], ['threat', 'Threat level'], ['risk', 'Eviction risk'], ['jury', 'Jury potential']];

export function oddsScreen(app) {
  const s = app.season;
  const H = s.oddsHistory;
  if (!H.length) return `<p class="desc">Winner odds are calculated after each eviction by simulating the rest of the season from that exact moment. Check back after the first eviction.</p>`;
  const i = Math.min(app.view.i ?? H.length - 1, H.length - 1);
  const cur = H[i];
  const ids = Object.keys(cur.odds).sort((a, b) => cur.odds[b].p - cur.odds[a].p);
  const tabs = H.map((h, k) => `<span class="chip ${k === i ? 'on' : ''}" data-action="oddsPick" data-i="${k}">After ${e(h.label)}</span>`).join('');
  const cards = ids.map(id => {
    const o = cur.odds[id];
    const bars = FACTOR_LABELS.map(([k, l]) => `<div class="fbar"><span>${l}</span><span class="track"><span class="fill ${k === 'risk' || k === 'threat' ? 'warn' : ''}" style="width:${o.factors[k]}%"></span></span><span class="num">${o.factors[k]}</span></div>`).join('');
    return `<div class="oddscard"><div class="oc-head"><img src="${s.cast[id].portrait}"><div><div class="oc-name">${nk(s, id)}</div><div class="oc-tier tier-${o.tier.replace(/\s/g, '')}">${e(o.tier)}</div></div><div class="oc-pct">${Math.round(o.p * 100)}%</div></div>${bars}<p class="oc-text">${e(o.text)}</p></div>`;
  }).join('');
  return `<p class="desc">After every eviction, the engine plays out the rest of the season ${cur.sims} times from the exact current state — relationships, alliances, grudges, secret powers and competition ability — and counts who wins. The breakdown explains why.</p>
    <div class="chips">${tabs}</div><div class="oddsgrid">${cards}</div>`;
}
