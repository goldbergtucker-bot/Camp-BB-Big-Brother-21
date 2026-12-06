// Non-page screens: statistics, houseguest profiles, season library.
import { escapeHtml as e, ordinal } from '../core/util.js';
import { totals, leaders } from '../analytics/stats.js';
import { portrait } from './pages.js';
import { REL_TYPES } from '../social/relationships.js';
import { describeBond } from '../social/bonds.js';

const statusText = (s, id) => {
  const h = s.hg[id];
  if (h.status === 'active') return 'Active';
  if (h.status === 'comeback') return 'Camp Comeback';
  if (h.status === 'winner') return 'Winner';
  if (h.status === 'runnerup') return 'Runner-up';
  return h.placement ? `${ordinal(h.placement)} Place` : 'Evicted';
};

export function statsScreen(s) {
  const ids = s.order.slice().sort((a, b) => (s.hg[a].placement || 0) - (s.hg[b].placement || 0) || (s.hg[b].status === 'active') - (s.hg[a].status === 'active'));
  const rows = ids.map(id => {
    const t = totals(s, id);
    return `<tr><td><img src="${s.cast[id].portrait}"><a data-action="profile" data-id="${id}">${e(s.cast[id].name)}</a></td><td>${statusText(s, id)}</td>
      <td class="num">${t.hoh}</td><td class="num">${t.pov}</td><td class="num">${t.whack}</td><td class="num">${t.other}</td><td class="num">${t.total}</td>
      <td class="num">${t.appearances}</td><td class="num">${t.losses}</td><td class="num">${t.noms}</td><td class="num">${t.survived}</td><td class="num">${t.votesReceived}</td></tr>`;
  }).join('');
  const lead = leaders(s).map(l => `<tr><td>${e(l.label)}</td><td>${l.ids.length ? l.ids.map(id => e(s.cast[id].nickname)).join(', ') : '—'}</td><td class="num">${l.value || 0}</td></tr>`).join('');
  const als = s.alliances.map(a => `<li><b>${e(a.name)}</b>${a.type === 'final2' ? ' <span class="badge">Final 2</span>' : ''}${a.secret ? ' <span class="badge">secret</span>' : ''}${a.active ? '' : ' <span class="badge">dissolved</span>'} — ${[...a.members, ...a.formerMembers].map(id => e(s.cast[id].nickname) + (a.members.includes(id) ? '' : ' (out)')).join(', ')}<br><span class="note" style="margin:0">${a.history.map(h => `Day ${h.day}: ${e(h.event)}${h.who ? ' — ' + e(s.cast[h.who]?.nickname || '') : ''}`).join(' · ')}</span></li>`).join('');
  const jury = s.result ? `<p class="cat">Final jury vote</p><table class="results"><tr><th>Juror</th><th>Voted for</th></tr>${Object.entries(s.result.juryVotes).map(([j, f]) => `<tr><td>${e(s.cast[j].name)}</td><td>${e(s.cast[f].name)}</td></tr>`).join('')}</table>` : '';
  return `<p class="cat">Houseguest records (click a name for their profile)</p>
    <div style="overflow-x:auto"><table class="results"><tr><th>Houseguest</th><th>Status</th><th class="num">HoH</th><th class="num">PoV</th><th class="num">Whack.</th><th class="num">Other</th><th class="num">Total</th><th class="num">Comps played</th><th class="num">Comps lost</th><th class="num">Noms</th><th class="num">Survived</th><th class="num">Votes rec'd</th></tr>${rows}</table></div>
    <p class="cat">Season leaders</p><table class="results">${lead}</table>
    ${jury}
    <details><summary>Alliance history</summary><ul class="rounds">${als || '<li>No alliances.</li>'}</ul></details>
    <details><summary>Twist and power history</summary><ul class="rounds">${s.powers.map(p => `<li><b>${e(p.type)}</b>: ${e(s.cast[p.holder].nickname)} (Week ${p.acquiredWeek}) — ${p.used ? (p.usedWeek ? 'used in Week ' + p.usedWeek : 'used') : p.expired ? 'expired: ' + e(p.expiredWhy || '') : 'unused'}</li>`).join('') || '<li>None yet.</li>'}</ul></details>`;
}

export function profileScreen(s, id) {
  const h = s.cast[id], st = s.hg[id], r = st.record, t = totals(s, id);
  const others = s.order.filter(o => o !== id);
  const rels = others.map(o => ({ o, aff: s.rel[id][o].aff, back: s.rel[o][id].aff, type: s.rel[id][o].type })).sort((a, b) => b.aff - a.aff);
  const relRow = x => `<tr><td><img src="${s.cast[x.o].portrait}">${e(s.cast[x.o].nickname)}</td><td class="num">${x.aff}</td><td class="num">${x.back}</td><td>${x.type !== 'acquaintance' ? e(REL_TYPES[x.type]?.label || x.type) : ''}${(s.memory[id].grudges[x.o] || 0) > 20 ? ' <span class="badge">grudge</span>' : ''}</td></tr>`;
  const pop = s.popHistory.map(p => `<tr><td>${e(p.label)}</td><td class="num">${p.scores[id]}</td><td><span class="bar" style="width:${p.scores[id] * 2}px"></span></td></tr>`).join('');
  const als = s.alliances.filter(a => a.members.includes(id) || a.formerMembers.includes(id)).map(a => `<li>${e(a.name)} (${a.type})${a.members.includes(id) && a.active ? '' : ' — no longer part of it'}</li>`).join('');
  const votes = r.votes.map(v => `<tr><td>${e(v.label)}</td><td>${e(s.cast[v.votedFor].nickname)}</td><td>${v.votedFor === v.evicted ? '' : 'minority'}</td></tr>`).join('');
  const stats = (g) => Object.entries(h[g]).map(([k, v]) => `<tr><td>${k}</td><td class="num">${v}</td><td><span class="bar" style="width:${v}px"></span></td></tr>`).join('');
  return `<div class="grid">${portrait(s, id, [statusText(s, id), st.evictedWeek ? `Left in ${e(s.config.weeks[st.evictedWeek - 1].label)}` : ''], 'big')}</div>
    <p class="desc">${e(h.description)}</p><p class="cat">${e(h.traits.join(' · '))}</p>
    <table class="results"><tr><th>HoH wins</th><th>PoV wins</th><th>Whacktivity</th><th>Other wins</th><th>Total wins</th><th>Comps played</th><th>Nominations</th><th>Survived block</th><th>Votes received</th><th>Have-Not</th></tr>
      <tr><td class="num">${t.hoh}</td><td class="num">${t.pov}</td><td class="num">${t.whack}</td><td class="num">${t.other}</td><td class="num">${t.total}</td><td class="num">${t.appearances}</td><td class="num">${t.noms}</td><td class="num">${t.survived}</td><td class="num">${t.votesReceived}</td><td class="num">${t.haveNot}</td></tr></table>
    <div class="columns">
      <div class="column"><h3>Competition stats</h3><table class="results">${stats('comp')}</table></div>
      <div class="column"><h3>Social stats</h3><table class="results">${stats('social')}</table></div>
    </div>
    <div class="columns">
      <div class="column"><h3>Nomination history</h3>${r.nomWeeks.length ? r.nomWeeks.map(w => e(s.config.weeks[w - 1].label)).join(', ') : 'Never nominated'}
        <h3>Wins</h3><ul class="rounds">${[...r.hoh.map(x => `HoH — ${e(s.config.competitions[x.comp].name)}`), ...r.pov.map(x => `PoV — ${e(s.config.competitions[x.comp].name)}`), ...r.whack.map(x => `${e(x.power)} Power`), ...r.other.map(x => e(x.what))].map(x => `<li>${x}</li>`).join('') || '<li>None</li>'}</ul>
        <h3>Alliances</h3><ul class="rounds">${als || '<li>None</li>'}</ul></div>
      <div class="column"><h3>Eviction votes cast</h3><table class="results"><tr><th>Week</th><th>Voted to evict</th><th></th></tr>${votes || '<tr><td colspan=3>None</td></tr>'}</table>
        <h3>Popularity</h3><table class="results">${pop || '<tr><td>No data yet</td></tr>'}</table></div>
      <div class="column"><h3>Relationships</h3><table class="results"><tr><th>With</th><th class="num">Feels</th><th class="num">Felt back</th><th></th></tr>${rels.map(relRow).join('')}</table></div>
    </div>
    ${bondSection(s, id, others)}`;
}

// What each closeness actually means: fun, personal trust, strategy, romance, or a recent betrayal.
function bondSection(s, id, others) {
  if (!s.bonds?.[id]) return '';
  const p = s.profiles?.[id];
  const close = others.map(o => ({ o, d: describeBond(s, id, o) })).filter(x => x.d.kind !== 'acquaintance').sort((a, b) => (b.d.strands.fun + b.d.strands.intimacy + b.d.strands.strategic + b.d.strands.romance + b.d.strands.betrayal) - (a.d.strands.fun + a.d.strands.intimacy + a.d.strands.strategic + a.d.strands.romance + a.d.strands.betrayal)).slice(0, 8);
  const bar = (label, v, cls = '') => `<div class="bstrand"><span>${label}</span><span class="track"><span class="fill ${cls}" style="width:${Math.max(0, Math.min(100, v))}%"></span></span><span class="num">${v}</span></div>`;
  const row = x => `<div class="bondcard"><div class="bc-head"><img src="${s.cast[x.o].portrait}" alt=""><div><b>${e(s.cast[x.o].nickname)}</b><div class="bc-kind">${e(x.d.label)}</div></div></div>${bar('Fun', x.d.strands.fun)}${bar('Trust', x.d.strands.intimacy)}${bar('Game', x.d.strands.strategic)}${x.d.strands.romance ? bar('Romance', x.d.strands.romance) : ''}${x.d.strands.betrayal ? bar('Betrayal', x.d.strands.betrayal, 'warn') : ''}${x.d.jokes.length ? `<div class="note" style="margin:4px 0 0">Inside joke: ${e(x.d.jokes[0])}</div>` : ''}${x.d.why.length ? `<details class="bc-why"><summary>Recent history</summary>${x.d.why.map(w => `<div>${e(w)}</div>`).join('')}</details>` : ''}</div>`;
  const cons = (s.conflicts || []).filter(c => c.a === id || c.b === id);
  const conRow = c => { const o = c.a === id ? c.b : c.a; const last = c.events[c.events.length - 1]; return `<li><b>${e(s.cast[o].nickname)}</b> — started Day ${c.startedDay}: ${e(c.causes[0].full)}. ${c.ended ? 'Ended' : c.stage === 'resolved' ? 'Resolved' : 'Now: ' + e(c.stage)}${last ? ` (Day ${last.day}: ${e(last.summary)})` : ''}${c.apologies?.length ? ` · ${c.apologies.length} apolog${c.apologies.length > 1 ? 'ies' : 'y'}` : ''}${c.influenced?.length ? ` · affected: ${e(c.influenced.map(x => x.what).join(', '))}` : ''}</li>`; };
  const told = (s.disclosures?.[id] || []).map(d => `<li>${e(d.topic)} (told ${e(d.to.map(x => s.cast[x]?.nickname).join(', '))}, Day ${d.day}): "${e(d.text)}"</li>`).join('');
  return `<div class="columns">
    <div class="column" style="flex:2"><h3>What their relationships mean</h3><p class="note" style="margin:0 0 4px">Two bonds can have the same closeness score and mean very different things. Fun = laughs and hanging out; Trust = personal things shared; Game = strategic protection; Romance; Betrayal = recent hurt.</p>
      <div class="bondgrid">${close.map(row).join('') || '<p class="note">No close bonds yet</p>'}</div></div>
    <div class="column"><h3>Conflicts</h3><ul class="rounds">${cons.map(conRow).join('') || '<li>None</li>'}</ul>
      ${p ? `<h3>Background</h3><p style="margin:2px 0">${e(p.occupation)} from ${e(p.hometown)}. Family: ${e(p.family)}. Why they're here: "I came here ${e(p.whyWin)}."</p>` : ''}
      <h3>Personal stories shared</h3><ul class="rounds">${told || '<li>None yet</li>'}</ul></div>
  </div>`;
}

export function seasonsScreen(app) {
  const list = app.seasonList || [];
  return `<div class="form">
    <div class="btns"><button class="btn" data-action="newSeason">Create New Season</button><button class="btn" data-action="importSeason">Import Season</button></div>
    ${list.length ? `<table class="rel-table"><tr><th>Season</th><th>Progress</th><th>Saved</th><th></th></tr>${list.map(x => `<tr><td><b>${e(x.name)}</b></td><td>${x.finished ? 'Complete' : e(x.week)}</td><td>${new Date(x.savedAt).toLocaleString()}</td>
      <td><button class="btn" data-action="loadSeason" data-id="${x.id}">Load</button> <button class="btn" data-action="duplicateSeason" data-id="${x.id}">Duplicate</button> <button class="btn" data-action="exportSaved" data-id="${x.id}">Export</button> <button class="btn danger" data-action="deleteSeason" data-id="${x.id}">Delete</button></td></tr>`).join('')}</table>` : '<p class="note">No saved seasons yet. Use "Save Season" during a season to add it here.</p>'}
    <div class="btns"><button class="btn" data-action="closeView">Back</button></div></div>`;
}
