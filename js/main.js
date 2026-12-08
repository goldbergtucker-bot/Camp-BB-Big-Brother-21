// App controller: owns the working setup / season, routing, persistence, and event handling.
import { BB21 } from './seasons/bb21.js';
import { defaultCast, placeholderPortrait } from './cast/defaults.js';
import { newSeasonState, attachConfig, DEFAULT_SETTINGS } from './game/state.js';
import { proceed } from './game/engine.js';
import { renderPage, pageSubtitle } from './ui/pages.js';
import * as UI from './ui/setup.js';
import { statsScreen, profileScreen, seasonsScreen } from './ui/screens.js';
import { editableProfile } from './social/profile.js';
import { refreshEpisodes } from './narrative/episodes.js';
import { feedsScreen, episodesScreen, popularityScreen, oddsScreen } from './ui/feeds.js';
import { enhanceFeedDay, enhanceDiaries } from './narrative/ai.js';
import * as DB from './storage/db.js';
import { escapeHtml as e, deepClone, clamp } from './core/util.js';
import { resolveDisplayNames, fullName } from './core/names.js';
import { REL_TYPES } from './social/relationships.js';
import { pronounDefaults } from './core/pronouns.js';

const CONFIGS = { bb21: BB21 };

const app = {
  mode: 'setup',
  setup: freshSetup(),
  season: null,
  view: { kind: 'setup', tab: 'cast', editing: null },
  changeStamp: 0, savedStamp: 0,
  msg: '', pickSel: [],
};

function freshSetup(cast) {
  return { name: 'Big Brother 21', seed: '', cast: cast || defaultCast(), relationships: {}, alliances: [], settings: { ...DEFAULT_SETTINGS } };
}

// ---------------------------------------------------------------------------
// Persistence of the working session (survives refresh).
let saveTimer = null;
function touch(seasonChanged = false) {
  if (seasonChanged) app.changeStamp++;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persistWorkspace, 300);
}
async function persistWorkspace() {
  try {
    await DB.setKV('workspace', {
      mode: app.mode, setup: app.setup, view: app.view,
      season: app.season ? JSON.parse(JSON.stringify(app.season)) : null,
      changeStamp: app.changeStamp, savedStamp: app.savedStamp,
    });
  } catch (err) { console.error('Autosave failed', err); }
}
async function restoreWorkspace() {
  try {
    const w = await DB.getKV('workspace');
    if (!w) return;
    app.mode = w.mode; app.setup = w.setup || freshSetup(); app.view = w.view || app.view;
    app.changeStamp = w.changeStamp || 0; app.savedStamp = w.savedStamp || 0;
    if (w.season) { app.season = attachConfig(w.season, CONFIGS[w.season.configId] || BB21); refreshEpisodes(app.season); }
    if (app.mode === 'game' && !app.season) app.mode = 'setup';
    if (app.view.kind === 'page' && app.season && app.view.idx >= app.season.pages.length) app.view.idx = app.season.pages.length - 1;
  } catch (err) { console.error('Restore failed', err); }
}

// ---------------------------------------------------------------------------
// Rendering
const $ = (sel) => document.querySelector(sel);

function render() {
  if (app.setup?.cast) resolveDisplayNames(app.setup.cast);
  $('#left').innerHTML = renderLeft();
  $('#right').innerHTML = renderRight();
  $('#center').innerHTML = renderCenter();
}

function renderLeft() {
  const logo = `<div class="box logo"><div class="l1">CAMP BB</div><div class="l2">SIMULATOR</div><div class="l3">SEASON ${e(app.season ? '21' : '21')} FORMAT</div></div>`;
  let nav = '';
  if (app.mode === 'setup') {
    const tabs = [['cast', 'Cast'], ['rels', 'Relationships'], ['alliances', 'Alliances'], ['options', 'Season Options'], ['begin', 'Begin Season']];
    nav = tabs.map(([k, l]) => `<span class="nav-week ${app.view.kind === 'setup' && app.view.tab === k ? 'current' : ''}" data-action="tab" data-tab="${k}">${l}</span>`).join('');
  } else {
    const s = app.season;
    const viewPage = app.view.kind === 'page' ? s.pages[app.view.idx] : null;
    const selWeek = viewPage ? viewPage.week : (app.view.kind === 'feeds' || app.view.kind === 'episodes') ? app.view.week : null;
    for (const w of s.config.weeks) {
      const reached = w.n <= s.weekIndex && s.pages.some(p => p.week === w.n);
      const isSel = reached && w.n === selWeek;
      nav += `<span class="nav-week ${reached ? '' : 'future'} ${isSel ? 'current' : ''}" ${reached ? `data-action="gotoWeek" data-week="${w.n}"` : ''}>${e(w.label)}</span>`;
      if (isSel) {
        const hasFeeds = s.feeds.some(f => f.week === w.n);
        nav += '<div class="nav-subs">' + s.pages.filter(p => p.week === w.n).map(p =>
          `<span class="nav-sub ${viewPage && p.idx === viewPage.idx ? 'current' : ''}" data-action="gotoPage" data-idx="${p.idx}">${e(navLabel(p))}</span>`).join('')
          + (hasFeeds ? `<span class="nav-sub ${app.view.kind === 'feeds' && app.view.week === w.n ? 'current' : ''}" data-action="weekFeeds" data-week="${w.n}">Live Feeds</span>` : '')
          + (s.episodes[w.n] ? `<span class="nav-sub ${app.view.kind === 'episodes' && app.view.week === w.n ? 'current' : ''}" data-action="weekEpisodes" data-week="${w.n}">Episodes</span>` : '')
          + '</div><div class="nav-sep"></div>';
      }
    }
    for (const [k, l] of [['feeds', 'Live Feeds'], ['episodes', 'Episodes'], ['popularity', 'Popularity'], ['odds', 'Weekly Odds'], ['stats', 'Statistics']]) {
      nav += `<span class="nav-week ${app.view.kind === k ? 'current' : ''}" data-action="${k}">${l}</span>`;
    }
  }
  return logo + `<nav class="box">${nav}</nav>`;
}

function navLabel(p) {
  const map = { competition: p.title, houseStatus: 'House Status', whacktivity: 'Whacktivity', whacktivitySignup: 'Whacktivity Sign-Ups' };
  if (p.type === 'competition' && p.title === 'PoV Competition') return 'PoV Competition';
  return map[p.type] || p.title;
}

function renderRight() {
  const s = app.season;
  const saved = !s || app.savedStamp === app.changeStamp;
  const week = s ? (s.finished ? 'Complete' : `${s.weekState?.label || 'Week 1'} · Day ${s.weekState?.day ?? 1}`) : 'Pre-season';
  const activeCount = s ? Object.values(s.hg).filter(h => h.status === 'active').length : app.setup.cast.length;
  const brand = `<div class="box logo brand"><div class="l1">Camp BB</div><div class="l3">ORIGINAL FAN SIMULATOR</div></div>`;
  const info = `<div class="box info"><div><span class="k">Season:</span> <span class="v">${e(s ? s.name : app.setup.name)}</span></div>
    <div><span class="k">Theme:</span> <span class="v">Camp BB (Summer Camp)</span></div>
    <div><span class="k">Now:</span> <span class="v">${e(week)}</span></div>
    <div><span class="k">${s ? 'In the house' : 'Cast'}:</span> <span class="v">${activeCount}</span></div></div>`;
  const save = `<div class="box menu">${s ? `<div>Saved: <span class="${saved ? 'saved-yes' : 'saved-no'}">${saved ? 'Yes' : 'No'}</span></div>` : '<div style="color:#b9b4b0">Autosave on</div>'}
    <span class="item ${s ? '' : 'disabled'}" data-action="${s ? 'saveSeason' : ''}">Save Season</span>
    <span class="item" data-action="openSeasons">Load Season</span>
    <span class="item" data-action="openSeasons">Your Seasons</span>
    <span class="item" data-action="advanced">Advanced Options</span></div>`;
  const tools = `<div class="box menu">
    <span class="item" data-action="newSeason">New Season</span>
    ${s ? '<span class="item" data-action="stats">Statistics</span>' : ''}
    ${s ? '<span class="item" data-action="exportSeason">Export Season</span>' : ''}
    <span class="item" data-action="importSeason">Import Season</span>
    ${s ? '<span class="item" data-action="duplicateCurrent">Duplicate Season</span>' : ''}
    <span class="item" data-action="changeBg">Change Background</span></div>`;
  const msg = app.msg ? `<div class="box"><span class="msg">${e(app.msg)}</span></div>` : '';
  return brand + info + save + tools + msg;
}

function titleBoxes(sub) {
  const name = app.season ? app.season.name : app.setup.name;
  return `<div><span class="title-box">${e(name)}</span></div>${sub ? `<div><span class="title-box">${e(sub)}</span></div>` : ''}`;
}

function renderCenter() {
  const v = app.view;
  if (v.kind === 'seasons') return titleBoxes('Your Seasons') + seasonsScreen(app);
  if (v.kind === 'advanced') return titleBoxes('Advanced Options') + UI.optionsEditor(app, app.mode === 'game');
  if (app.mode === 'setup') {
    const tabTitle = { cast: 'Cast', rels: 'Relationships', alliances: 'Alliances', options: 'Season Options', begin: 'Begin Season' }[v.tab];
    let body = '';
    if (v.tab === 'cast') body = UI.castEditor(app);
    if (v.tab === 'rels') body = UI.relationshipEditor(app);
    if (v.tab === 'alliances') body = UI.allianceEditor(app);
    if (v.tab === 'options') body = UI.optionsEditor(app);
    if (v.tab === 'begin') body = UI.beginScreen(app);
    return titleBoxes(tabTitle) + `<div class="page">${body}</div>`;
  }
  const s = app.season;
  if (v.kind === 'feeds') return titleBoxes('Live Feeds') + `<div class="page">${feedsScreen(app)}</div>`;
  if (v.kind === 'episodes') return titleBoxes('Episodes') + `<div class="page">${episodesScreen(app)}</div>`;
  if (v.kind === 'popularity') return titleBoxes('Popularity') + `<div class="page">${popularityScreen(app)}</div><a class="proceed" data-action="closeView">Back to the season.</a>`;
  if (v.kind === 'odds') return titleBoxes('Weekly Odds') + `<div class="page">${oddsScreen(app)}</div><a class="proceed" data-action="closeView">Back to the season.</a>`;
  if (v.kind === 'stats') return titleBoxes('Statistics') + `<div class="page">${statsScreen(s)}</div><a class="proceed" data-action="closeView">Back to the season.</a>`;
  if (v.kind === 'profile') return titleBoxes(s.cast[v.id].name) + `<div class="page">${profileScreen(s, v.id)}</div><a class="proceed" data-action="stats">Back to Statistics.</a>`;
  const pg = s.pages[v.idx];
  if (!pg) return titleBoxes('') + '<p>Nothing here yet.</p>';
  const atEnd = v.idx === s.pages.length - 1;
  let html = titleBoxes(pageSubtitle(s, pg)) + `<div class="page">${renderPage(s, pg)}</div>`;
  if (atEnd && s.pending) html += pendingForm(s);
  else if (atEnd && s.finished) html += `<p><a class="proceed" data-action="stats">View season statistics.</a></p>`;
  else html += `<a class="proceed" data-action="proceed">Proceed.</a>`;
  return html;
}

function pendingForm(s) {
  const p = s.pending;
  return `<div class="form" style="text-align:center"><h3>${e(p.title)}</h3><p>Select ${p.count}.</p>
    <div class="grid">${p.eligible.map(id => `<div class="hg small clickable ${app.pickSel.includes(id) ? 'selected' : ''}" data-action="pick" data-id="${id}"><img src="${s.cast[id].portrait}">${e(s.cast[id].name)}</div>`).join('')}</div>
    <div class="btns"><button class="btn" data-action="confirmPick" ${app.pickSel.length === p.count ? '' : 'disabled'}>Confirm</button><button class="btn" data-action="simulatePick">Let America decide (simulate)</button></div></div>`;
}

// ---------------------------------------------------------------------------
// Game flow
function advance(input) {
  const s = app.season;
  let guard = 0;
  const startLen = s.pages.length;
  while (guard++ < 30) {
    const out = proceed(s, input);
    input = undefined;
    if (out.needsInput || out.done) break;
    if (s.pages.length > startLen) break;
  }
  app.pickSel = [];
  app.view = { kind: 'page', idx: s.pages.length - 1 };
  touch(true);
}

function beginSeason() {
  const problems = UI.validateSetup(app.setup);
  if (problems.length) { app.msg = problems[0]; return; }
  const seed = app.setup.seed ? (Number(app.setup.seed) || hashString(app.setup.seed)) : undefined;
  // keep only real relationship presets (not untouched defaults)
  const rels = deepClone(app.setup.relationships);
  app.season = newSeasonState({ setup: { ...app.setup, relationships: rels }, config: BB21, settings: app.setup.settings, seed, name: app.setup.name });
  app.mode = 'game';
  app.changeStamp++; app.savedStamp = -1;
  advance();
  app.msg = '';
}

function hashString(str) { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
const fileSafe = (n) => n.replace(/[^A-Za-z0-9 _.-]/g, '').trim() || 'season';

function pickFile(accept) {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = accept;
    inp.onchange = () => resolve(inp.files[0] || null);
    inp.click();
  });
}

// ---------------------------------------------------------------------------
// Actions
const findHG = (id) => app.setup.cast.find(h => h.id === id);

const actions = {
  tab(el) { app.view = { kind: 'setup', tab: el.dataset.tab, editing: null, relFocus: app.view.relFocus }; },
  editHG(el) { app.view.editing = app.view.editing === el.dataset.id ? null : el.dataset.id; },
  closeEdit() { app.view.editing = null; },
  addHG() { const h = UI.newHouseguest(app.setup.cast); app.setup.cast.push(h); app.view.editing = h.id; touch(); },
  removeHG(el) {
    if (!confirm('Remove this houseguest from the cast?')) return;
    const id = el.dataset.id;
    app.setup.cast = app.setup.cast.filter(h => h.id !== id);
    delete app.setup.relationships[id];
    for (const k of Object.keys(app.setup.relationships)) delete app.setup.relationships[k][id];
    for (const a of app.setup.alliances) a.members = a.members.filter(m => m !== id);
    app.view.editing = null; touch();
  },
  randomizeHG(el) { randomizeStats(findHG(el.dataset.id)); touch(); },
  randomizeAll() { if (!confirm('Randomize every houseguest\'s stats?')) return; app.setup.cast.forEach(randomizeStats); touch(); },
  resetHG(el) {
    const h = findHG(el.dataset.id);
    const def = defaultCast().find(d => d.id === h.id);
    if (def) { h.comp = def.comp; h.social = def.social; }
    else { for (const k in h.comp) h.comp[k] = 50; for (const k in h.social) h.social[k] = 50; }
    touch();
  },
  resetPortrait(el) { const h = findHG(el.dataset.id); UI.resetPortrait(h, app.setup.cast.indexOf(h)); touch(); },
  suggestTraits(el) {
    const h = findHG(el.dataset.id);
    const found = UI.suggestTraits(h.description);
    if (!found.length) { app.msg = 'No traits detected — try words like "loyal", "hothead", "strategic", "funny".'; return; }
    h.traits = [...new Set([...h.traits, ...found])];
    app.msg = 'Added: ' + found.join(', ');
    touch();
  },
  resetCast() { if (!confirm('Replace the cast with the default placeholder cast? Relationships and alliances will be cleared.')) return; app.setup = freshSetup(); app.view = { kind: 'setup', tab: 'cast' }; touch(); },
  async saveCast() {
    const name = prompt('Name this cast:', app.setup.name + ' cast');
    if (!name) return;
    await DB.saveCast(name, { cast: app.setup.cast, relationships: app.setup.relationships, alliances: app.setup.alliances });
    app.msg = `Saved cast "${name}".`;
  },
  async openCasts() { app.castLibrary = await DB.listCasts(); app.view.castLibrary = true; },
  closeCasts() { app.view.castLibrary = false; },
  async loadCast(el) {
    const c = (app.castLibrary || []).find(x => x.id === el.dataset.id);
    if (!c) return;
    app.setup.cast = deepClone(c.setup.cast); app.setup.relationships = deepClone(c.setup.relationships || {}); app.setup.alliances = deepClone(c.setup.alliances || []);
    app.view.castLibrary = false; app.msg = `Loaded cast "${c.name}".`; touch();
  },
  async deleteCast(el) { if (!confirm('Delete this saved cast?')) return; await DB.deleteCast(el.dataset.id); app.castLibrary = await DB.listCasts(); },
  exportCast() { download(DB.exportBlob({ cast: app.setup.cast, relationships: app.setup.relationships, alliances: app.setup.alliances, name: app.setup.name }, 'cast'), fileSafe(app.setup.name) + ' cast.json'); },
  async importCast() {
    const f = await pickFile('.json,application/json'); if (!f) return;
    try {
      const p = DB.parseImport(await f.text());
      const d = p.kind === 'season' ? { cast: Object.values(p.data.cast), relationships: p.data.setupSnapshot?.relationships, alliances: p.data.setupSnapshot?.alliances } : p.data;
      app.setup.cast = d.cast; app.setup.relationships = d.relationships || {}; app.setup.alliances = d.alliances || [];
      app.msg = 'Cast imported.'; touch();
    } catch (err) { app.msg = 'Import failed: ' + err.message; }
  },
  relFocus(el) { app.view.relFocus = el.dataset.id; },
  mirrorRel(el) {
    const { a, b } = el.dataset;
    const r = app.setup.relationships;
    const src = r[a]?.[b] || { type: 'acquaintance', aff: REL_TYPES.acquaintance.aff, trust: REL_TYPES.acquaintance.trust };
    (r[b] ||= {})[a] = { ...src };
    touch();
  },
  clearRels() { if (!confirm('Clear every pre-game relationship?')) return; app.setup.relationships = {}; touch(); },
  addAlliance() { app.setup.alliances.push({ name: 'New Alliance', members: [], secret: false, type: 'strategic' }); touch(); },
  removeAlliance(el) { app.setup.alliances.splice(Number(el.dataset.idx), 1); touch(); },
  alToggle(el) {
    const a = app.setup.alliances[Number(el.dataset.idx)];
    const id = el.dataset.id;
    a.members = a.members.includes(id) ? a.members.filter(m => m !== id) : [...a.members, id];
    if (a.type === 'final2' && a.members.length > 2) a.members = a.members.slice(-2);
    touch();
  },
  beginSeason() { beginSeason(); },

  // game navigation
  proceed() {
    const s = app.season;
    if (app.view.kind !== 'page') { app.view = { kind: 'page', idx: s.pages.length - 1 }; return; }
    if (app.view.idx < s.pages.length - 1) { app.view.idx++; return; }
    if (s.pending) return;
    advance();
  },
  gotoWeek(el) {
    const w = Number(el.dataset.week);
    const first = app.season.pages.find(p => p.week === w);
    if (first) app.view = { kind: 'page', idx: first.idx };
  },
  gotoPage(el) { app.view = { kind: 'page', idx: Number(el.dataset.idx) }; },
  pick(el) {
    const id = el.dataset.id, n = app.season.pending.count;
    app.pickSel = app.pickSel.includes(id) ? app.pickSel.filter(x => x !== id) : [...app.pickSel, id].slice(-n);
  },
  confirmPick() { if (app.pickSel.length === app.season.pending.count) advance({ ids: app.pickSel.slice() }); },
  simulatePick() {
    const s = app.season; const prev = s.settings.americaVotes;
    s.settings.americaVotes = 'simulate'; s.pending = null; advance(); s.settings.americaVotes = prev;
  },
  stats() { if (app.season) app.view = { kind: 'stats', back: app.view }; },
  profile(el) { app.view = { kind: 'profile', id: el.dataset.id }; },
  closeView() {
    if (app.mode === 'game') app.view = { kind: 'page', idx: app.season.pages.length - 1 };
    else app.view = { kind: 'setup', tab: 'cast' };
  },
  advanced() { app.view = { kind: 'advanced' }; },
  feeds() { if (!app.season) return; const last = app.season.feeds[app.season.feeds.length - 1]; app.view = { kind: 'feeds', week: last?.week || 1, day: last?.day }; },
  weekFeeds(el) { const w = Number(el.dataset.week); const f = app.season.feeds.filter(x => x.week === w); app.view = { kind: 'feeds', week: w, day: f[0]?.day }; },
  feedWeek(el) { const w = Number(el.dataset.week); const f = app.season.feeds.filter(x => x.week === w); app.view = { ...app.view, week: w, day: f[0]?.day }; },
  feedDay(el) { app.view = { ...app.view, week: Number(el.dataset.week), day: Number(el.dataset.day) }; },
  feedFilter(el) { app.view = { ...app.view, filter: el.dataset.filter }; },
  expandAll() { app.view = { ...app.view, expandAll: !app.view.expandAll }; },
  toggleOriginal() { app.view = { ...app.view, showOriginal: !app.view.showOriginal }; },
  episodes() { if (!app.season) return; const ws = Object.keys(app.season.episodes).map(Number); app.view = { kind: 'episodes', week: ws.length ? Math.max(...ws) : 1, ep: 0 }; },
  weekEpisodes(el) { app.view = { kind: 'episodes', week: Number(el.dataset.week), ep: 0 }; },
  epWeek(el) { app.view = { ...app.view, week: Number(el.dataset.week), ep: 0 }; },
  epPick(el) { app.view = { ...app.view, ep: Number(el.dataset.ep) }; },
  popularity() { if (app.season) app.view = { kind: 'popularity' }; },
  popPick(el) { app.view = { ...app.view, i: Number(el.dataset.i) }; },
  odds() { if (app.season) app.view = { kind: 'odds' }; },
  oddsPick(el) { app.view = { ...app.view, i: Number(el.dataset.i) }; },
  async aiDay(el) {
    const s = app.season; const feed = s.feeds.find(f => f.day === Number(el.dataset.day));
    if (!feed || !s.settings.aiEndpoint) return;
    app.aiStatus = 'Contacting the AI endpoint…'; render();
    try {
      const r = await enhanceFeedDay(s, feed, s.settings.aiEndpoint, (i, t) => { app.aiStatus = `Rewriting scene ${i} of ${t}…`; render(); });
      app.aiStatus = `Done: ${r.ok} scenes rewritten${r.rejected ? `, ${r.rejected} rejected by the continuity validator (original kept)` : ''}${r.failed ? `, ${r.failed} failed to reach the endpoint` : ''}.`;
    } catch (err) { app.aiStatus = 'AI rewrite failed: ' + err.message; }
    touch(true);
  },
  async aiDiaries(el) {
    const s = app.season; const w = Number(el.dataset.week);
    if (!s.settings.aiEndpoint) return;
    const list = s.diaries.filter(d => d.week === w);
    app.aiStatus = 'Contacting the AI endpoint…'; render();
    const r = await enhanceDiaries(s, list, s.settings.aiEndpoint, (i, t) => { app.aiStatus = `Rewriting Diary Room ${i} of ${t}…`; render(); });
    app.aiStatus = `Done: ${r.ok} Diary Room sessions rewritten${r.rejected ? `, ${r.rejected} rejected by the validator` : ''}${r.failed ? `, ${r.failed} failed` : ''}.`;
    touch(true);
  },

  // seasons
  async saveSeason() {
    const s = app.season; if (!s) return;
    await DB.saveSeason(s);
    app.savedStamp = app.changeStamp; app.msg = 'Season saved.'; touch();
  },
  async openSeasons() { app.seasonList = await DB.listSeasons(); app.view = { kind: 'seasons' }; },
  async loadSeason(el) {
    const st = await DB.loadSeason(el.dataset.id);
    if (!st) { app.msg = 'Could not load that season.'; return; }
    app.season = attachConfig(st, CONFIGS[st.configId] || BB21); refreshEpisodes(app.season);
    app.mode = 'game'; app.changeStamp++; app.savedStamp = app.changeStamp;
    app.view = { kind: 'page', idx: app.season.pages.length - 1 }; app.msg = `Loaded "${st.name}".`; touch();
  },
  async duplicateSeason(el) {
    const st = await DB.loadSeason(el.dataset.id); if (!st) return;
    st.id = 'season_' + Date.now().toString(36); st.name = st.name + ' (copy)';
    await DB.saveSeason(attachConfig(st, BB21)); app.seasonList = await DB.listSeasons(); app.msg = 'Season duplicated.';
  },
  async duplicateCurrent() {
    const st = JSON.parse(JSON.stringify(app.season));
    st.id = 'season_' + Date.now().toString(36); st.name = st.name + ' (copy)';
    await DB.saveSeason(attachConfig(st, BB21)); app.msg = 'Saved a copy to Your Seasons.';
  },
  async deleteSeason(el) {
    if (!confirm('Delete this saved season? This cannot be undone.')) return;
    await DB.deleteSeason(el.dataset.id); app.seasonList = await DB.listSeasons();
  },
  async exportSaved(el) { const st = await DB.loadSeason(el.dataset.id); if (st) download(DB.exportBlob(st, 'season'), fileSafe(st.name) + '.json'); },
  exportSeason() { download(DB.exportBlob(JSON.parse(JSON.stringify(app.season)), 'season'), fileSafe(app.season.name) + '.json'); },
  async importSeason() {
    const f = await pickFile('.json,application/json'); if (!f) return;
    try {
      const p = DB.parseImport(await f.text());
      if (p.kind !== 'season') throw new Error('That file is a cast, not a season — import it from the Cast screen.');
      app.season = attachConfig(p.data, CONFIGS[p.data.configId] || BB21); refreshEpisodes(app.season);
      app.mode = 'game'; app.changeStamp++; app.view = { kind: 'page', idx: app.season.pages.length - 1 }; app.msg = 'Season imported.'; touch();
    } catch (err) { app.msg = 'Import failed: ' + err.message; }
  },
  newSeason() {
    if (app.season && app.savedStamp !== app.changeStamp && !confirm('Start a new season? Unsaved progress on the current season will be lost (save it first to keep it).')) return;
    const cast = app.season ? deepClone(app.season.order.map(id => app.season.cast[id])) : app.setup.cast;
    if (app.season) {
      app.setup = { ...freshSetup(cast), name: app.season.name, relationships: deepClone(app.season.setupSnapshot.relationships || {}), alliances: deepClone(app.season.setupSnapshot.alliances || []), settings: { ...app.season.settings } };
    }
    app.season = null; app.mode = 'setup'; app.view = { kind: 'setup', tab: 'cast' }; app.savedStamp = app.changeStamp; touch();
  },
  changeBg() {
    const cls = ['', 'bg-alt', 'bg-dark'];
    let cur = cls.findIndex(c => c && document.body.classList.contains(c));
    if (cur < 0) cur = 0;
    cls.forEach(c => c && document.body.classList.remove(c));
    const next = cls[(cur + 1) % cls.length];
    if (next) document.body.classList.add(next);
    try { localStorage.setItem('campbb-bg', next || ''); } catch { /* storage unavailable */ }
  },
};

function randomizeStats(h) {
  const r = () => Math.round(20 + Math.random() * 75);
  for (const k in h.comp) h.comp[k] = r();
  for (const k in h.social) h.social[k] = r();
}

// ---------------------------------------------------------------------------
// Event wiring
document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-action]');
  if (!el || !el.dataset.action || el.disabled) return;
  const fn = actions[el.dataset.action];
  if (!fn) return;
  ev.preventDefault();
  app.msg = '';
  if (!['aiDay', 'aiDiaries'].includes(el.dataset.action)) app.aiStatus = '';
  await fn(el, ev);
  render();
  if (['proceed', 'gotoPage', 'gotoWeek', 'confirmPick', 'simulatePick', 'beginSeason', 'stats', 'profile', 'feeds', 'weekFeeds', 'feedDay', 'episodes', 'weekEpisodes', 'epPick', 'popularity', 'odds'].includes(el.dataset.action)) window.scrollTo({ top: 0 });
});

document.addEventListener('input', (ev) => {
  const el = ev.target;
  if (el.dataset.field || el.dataset.stat) {
    const h = findHG(app.view.editing); if (!h) return;
    if (el.dataset.stat) {
      const [g, k] = el.dataset.stat.split('.');
      const v = clamp(Math.round(Number(el.value) || 0), 0, 100);
      h[g][k] = v;
      document.querySelectorAll(`[data-stat="${el.dataset.stat}"]`).forEach(o => { if (o !== el) o.value = v; });
    } else {
      const f = el.dataset.field;
      if (f === 'priority') { if (el.value) h.priority = el.value; else delete h.priority; }
      else if (f === 'romance.openness') { h.romance ||= {}; if (el.value === '') delete h.romance.openness; else h.romance.openness = clamp(Number(el.value) || 0, 0, 100); }
      else if (f === 'voice.style') { h.voice ||= {}; if (el.value) h.voice.style = el.value; else delete h.voice.style; }
      else if (f === 'first' || f === 'last' || f === 'nick' || f === 'displayAs') {
        h[f] = el.value.trim();
        h.name = fullName(h);
        resolveDisplayNames(app.setup.cast);
        if (h.portraitIsPlaceholder) h.portrait = placeholderPortrait(h.name, app.setup.cast.indexOf(h));
        // Show what they'll be called right away (without re-rendering the form mid-typing).
        const note = document.getElementById('namenote');
        if (note) note.innerHTML = `Called <b>${e(h.nickname)}</b> in the feeds, Diary Room and episodes; <b>${e(h.name)}</b> for evictions and final results.`;
      }
      else if (f === 'profile.stories') { h.profile ||= {}; h.profile.stories = el.value.split('\n').map(x => x.trim()).filter(Boolean); }
      else if (f.startsWith('profile.') || f.startsWith('personality.') || f.startsWith('pronouns.') || f === 'romance.orientation') {
        // Nested optional fields; blank means "not set" (the suggestion is used).
        const path = f.split('.'), root = path.shift();
        let o = (h[root] ||= {});
        if (root === 'pronouns') o.customized = true;
        while (path.length > 1) o = (o[path.shift()] ||= {});
        const k = path[0], numeric = (root === 'personality' && !['communication', 'conflict'].includes(k)) || f === 'profile.age';
        const v = el.value.trim();
        if (v === '') delete o[k]; else o[k] = numeric ? clamp(Math.round(Number(v) || 0), 0, 120) : v;
      }
      else if (f === 'voice.catchphrases') h.voice.catchphrases = el.value.split(';').map(x => x.trim()).filter(Boolean);
      else if (f.startsWith('voice.')) h.voice[f.slice(6)] = clamp(Number(el.value) || 0, 0, 100);
      else h[f] = el.value;
      if (f === 'name' && h.portraitIsPlaceholder) h.portrait = placeholderPortrait(h.name, app.setup.cast.indexOf(h));
    }
    touch(); return;
  }
  if (el.dataset.setup) { app.setup[el.dataset.setup] = el.value; touch(); return; }
  if (el.dataset.setting && el.type === 'range') {
    const st = app.mode === 'game' ? app.season.settings : app.setup.settings;
    st[el.dataset.setting] = Number(el.value);
    if (el.nextElementSibling) el.nextElementSibling.textContent = el.value + '×';
    touch(app.mode === 'game'); return;
  }
  if (el.dataset.al && el.type === 'text') { const [i, f] = el.dataset.al.split('|'); app.setup.alliances[Number(i)][f] = el.value; touch(); return; }
  if (el.dataset.rel && el.type === 'number') { setRel(el, false); return; }
});

document.addEventListener('change', async (ev) => {
  const el = ev.target;
  if (el.dataset.trait) {
    const h = findHG(app.view.editing);
    h.traits = el.checked ? [...new Set([...h.traits, el.dataset.trait])] : h.traits.filter(t => t !== el.dataset.trait);
    touch(); return;
  }
  if (el.dataset.attract) {
    const h = findHG(app.view.editing);
    h.romance ||= {};
    const cur = h.romance.attractedTo || (h.gender === 'M' ? ['F'] : h.gender === 'F' ? ['M'] : ['M', 'F', 'NB']);
    h.romance.attractedTo = el.checked ? [...new Set([...cur, el.dataset.attract])] : cur.filter(x => x !== el.dataset.attract);
    touch(); return;
  }
  if (el.dataset.interest) {
    const h = findHG(app.view.editing);
    h.profile ||= {};
    const cur = h.profile.interests?.length ? h.profile.interests : editableProfile({ ...h, profile: {} }).interests;
    h.profile.interests = el.checked ? [...new Set([...cur, el.dataset.interest])] : cur.filter(x => x !== el.dataset.interest);
    touch(); return;
  }
  if (el.dataset.bool || el.dataset.topic || el.dataset.crush) {
    const h = findHG(app.view.editing); if (!h) return;
    if (el.dataset.bool) { const path = el.dataset.bool.split('.'), root = path.shift(); let o = (h[root] ||= {}); while (path.length > 1) o = (o[path.shift()] ||= {}); o[path[0]] = el.checked; }
    if (el.dataset.topic) { h.profile ||= {}; const cur = h.profile.topics || []; h.profile.topics = el.checked ? [...new Set([...cur, el.dataset.topic])] : cur.filter(x => x !== el.dataset.topic); }
    if (el.dataset.crush) { h.romance ||= {}; const cur = h.romance.crushOn || []; h.romance.crushOn = el.checked ? [...new Set([...cur, el.dataset.crush])] : cur.filter(x => x !== el.dataset.crush); }
    touch(); return;
  }
  if (el.dataset.upload && el.files?.[0]) {
    const h = findHG(el.dataset.upload);
    try { h.portrait = await UI.resizeImage(el.files[0]); h.portraitIsPlaceholder = false; touch(); render(); }
    catch { app.msg = 'Could not read that image.'; render(); }
    return;
  }
  if (el.dataset.rel && el.tagName === 'SELECT') { setRel(el, true); render(); return; }
  if (el.dataset.al && (el.tagName === 'SELECT' || el.type === 'checkbox')) {
    const [i, f] = el.dataset.al.split('|');
    app.setup.alliances[Number(i)][f] = el.type === 'checkbox' ? el.checked : el.value;
    touch(); render(); return;
  }
  if (el.dataset.setting && el.type !== 'range') {
    const st = app.mode === 'game' ? app.season.settings : app.setup.settings;
    st[el.dataset.setting] = el.type === 'checkbox' ? el.checked : el.dataset.setting === 'oddsSims' ? Number(el.value) : el.value.trim();
    touch(app.mode === 'game'); render(); return;
  }
  if (el.dataset.field === 'gender') { const h = findHG(app.view.editing); if (h && !h.pronouns?.customized) h.pronouns = pronounDefaults(el.value); touch(); render(); return; }
});

function setRel(el, isType) {
  const [a, b, key] = el.dataset.rel.split('|');
  const r = app.setup.relationships;
  const cur = r[a]?.[b] || { type: 'acquaintance', aff: REL_TYPES.acquaintance.aff, trust: REL_TYPES.acquaintance.trust };
  if (isType) {
    const t = REL_TYPES[el.value];
    Object.assign(cur, { type: el.value, aff: t.aff, trust: t.trust });
  } else cur[key] = clamp(Number(el.value) || 0, key === 'aff' ? -100 : 0, 100);
  (r[a] ||= {})[b] = cur;
  if (cur.type === 'acquaintance' && cur.aff === REL_TYPES.acquaintance.aff && cur.trust === REL_TYPES.acquaintance.trust) delete r[a][b];
  touch();
}

window.addEventListener('beforeunload', () => { persistWorkspace(); });

// ---------------------------------------------------------------------------
(async function init() {
  try { const bg = localStorage.getItem('campbb-bg'); if (bg) document.body.classList.add(bg); } catch { /* ignore */ }
  await restoreWorkspace();
  render();
})();

// Exposed for debugging / automated tests.
window.__campbb = { app, render, actions };
