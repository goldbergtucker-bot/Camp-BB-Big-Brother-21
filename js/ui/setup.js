// Pre-season editors: cast, stats, personalities, relationships, alliances, season options.
import { escapeHtml as e } from '../core/util.js';
import { TRAITS, suggestTraits } from '../cast/traits.js';
import { editableProfile, INTERESTS, TOPIC_INTERESTS, PERSONALITY, COMM_STYLES, CONFLICT_STYLES, PARTIES, OUTLOOKS, LIFE_FIELDS, PREF_FIELDS, VALUE_FIELDS, personalityOf } from '../social/profile.js';
import { splitName, fullName } from '../core/names.js';
import { STYLES, STYLE_LABELS } from '../narrative/phrases.js';
import { REL_TYPES } from '../social/relationships.js';
import { placeholderPortrait, makeHouseguest } from '../cast/defaults.js';
import { PRIORITIES } from '../game/case.js';
import { ATTRACT_LABELS } from '../social/romance.js';

const COMP = [['general', 'General'], ['skill', 'Skill'], ['physical', 'Physical'], ['endurance', 'Endurance'], ['mental', 'Mental']];
const SOCIAL = [['social', 'Social'], ['strategic', 'Strategic'], ['likability', 'Likability'], ['loyalty', 'Loyalty'], ['deception', 'Deception'], ['temperament', 'Temperament']];
const STAT_HELP = {
  general: 'Overall competition ability (small modifier in every comp)', skill: 'Dexterity, precision, balance', physical: 'Strength, speed, athleticism',
  endurance: 'Stamina and patience in long comps', mental: 'Memory, puzzles, logic, trivia', social: 'Ability to connect with people',
  strategic: 'Planning, reading threats, decision quality', likability: 'How others (and viewers) warm to them', loyalty: 'How consistently they honor alliances',
  deception: 'Ability to lie and conceal', temperament: 'Composure under pressure (low = volatile)',
};

const statRow = (hg, group, key, label) => `<div class="stat" title="${e(STAT_HELP[key])}"><label>${label}</label>
  <input type="range" min="0" max="100" value="${hg[group][key]}" data-stat="${group}.${key}">
  <input type="number" min="0" max="100" value="${hg[group][key]}" data-stat="${group}.${key}"></div>`;

export function castEditor(app) {
  const { cast } = app.setup;
  const editing = cast.find(h => h.id === app.view.editing);
  let html = `<p class="desc">Click a houseguest to edit their name, portrait, personality and stats. The default BB21 format uses <b>16</b> houseguests (you have ${cast.length}).</p>
    <div class="btns">
      <button class="btn" data-action="addHG">Add Houseguest</button>
      <button class="btn" data-action="randomizeAll">Randomize All Stats</button>
      <button class="btn" data-action="saveCast">Save Cast to Library</button>
      <button class="btn" data-action="openCasts">Load Saved Cast</button>
      <button class="btn" data-action="exportCast">Export Cast</button>
      <button class="btn" data-action="importCast">Import Cast</button>
      <button class="btn danger" data-action="resetCast">Reset to Default Cast</button>
    </div>`;
  if (app.view.castLibrary) html += castLibrary(app);
  html += `<div class="grid">${cast.map(h => `<div class="hg clickable ${editing?.id === h.id ? 'selected' : ''}" data-action="editHG" data-id="${h.id}"><img src="${h.portrait}" alt="">${e(h.name)}<div class="sub" style="font-weight:normal;font-size:12px;color:#ccc">${e(h.traits.slice(0, 3).join(', '))}</div></div>`).join('')}</div>`;
  if (editing) html += hgForm(editing, cast);
  return html;
}

function castLibrary(app) {
  const list = app.castLibrary || [];
  return `<div class="form"><h3>Saved casts</h3>${list.length ? list.map(c => `<div class="row"><b>${e(c.name)}</b> <span class="note" style="margin:0">${new Date(c.savedAt).toLocaleString()} · ${c.setup.cast.length} houseguests</span>
    <button class="btn" data-action="loadCast" data-id="${c.id}">Load</button><button class="btn danger" data-action="deleteCast" data-id="${c.id}">Delete</button></div>`).join('') : '<p class="note">No saved casts yet.</p>'}
    <div class="btns"><button class="btn" data-action="closeCasts">Close</button></div></div>`;
}

function hgForm(h, cast = []) {
  return `<div class="form" id="hgform">
    <div class="row" style="align-items:flex-start;gap:18px">
      <div class="portrait-edit"><img src="${h.portrait}" alt=""><div class="btns" style="justify-content:flex-start">
        <label class="btn" style="display:inline-block">Upload<input type="file" accept="image/*" data-upload="${h.id}" style="display:none"></label>
        <button class="btn" data-action="resetPortrait" data-id="${h.id}">Default</button></div></div>
      <div style="flex:1;min-width:260px">
        ${(() => { const nm = splitName(h); return `<div class="row"><label>First name</label><input type="text" data-field="first" value="${e(nm.first)}" style="flex:1">
          <label>Last name</label><input type="text" data-field="last" value="${e(nm.last)}" style="flex:1"></div>
        <div class="row"><label>Goes by</label><select data-field="displayAs">${[['first', 'First name'], ['last', 'Last name'], ['nickname', 'Nickname']].map(([v, l]) => `<option value="${v}" ${(h.displayAs || 'first') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <label>Nickname</label><input type="text" data-field="nick" value="${e(h.nick || '')}" placeholder="only if they go by a nickname">
          <span class="note" id="namenote" style="margin:0">Called <b>${e(h.nickname || nm.first)}</b> in the feeds, Diary Room and episodes; <b>${e(fullName(h))}</b> for evictions and final results.</span></div>
        <div class="row">`; })()}
          <label>Gender</label><select data-field="gender">${[['M', 'Male'], ['F', 'Female'], ['NB', 'Non-binary']].map(([v, l]) => `<option value="${v}" ${h.gender === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <label>Pronouns</label><select data-field="pronouns.set">${[['he','he/him'],['she','she/her'],['they','they/them']].map(([v,l]) => `<option value="${v}" ${(h.pronouns?.set || (h.gender === 'M' ? 'he' : h.gender === 'F' ? 'she' : 'they')) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <label>Description / personality</label>
        <textarea data-field="description">${e(h.description)}</textarea>
        <div class="row"><button class="btn" data-action="suggestTraits" data-id="${h.id}">Detect traits from description</button><span class="note" style="margin:0">Traits change how they nominate, vote, react and (in Phase 3) talk.</span></div>
      </div>
    </div>
    <h3>Personality traits</h3>
    <div class="traits">${TRAITS.map(t => `<label><input type="checkbox" data-trait="${t}" ${h.traits.includes(t) ? 'checked' : ''}> ${t}</label>`).join('')}</div>
    <div class="row" style="align-items:flex-start;gap:30px">
      <div style="flex:1;min-width:280px"><h3>Competition stats</h3>${COMP.map(([k, l]) => statRow(h, 'comp', k, l)).join('')}</div>
      <div style="flex:1;min-width:280px"><h3>Social &amp; strategic stats</h3>${SOCIAL.map(([k, l]) => statRow(h, 'social', k, l)).join('')}</div>
    </div>
    <h3>Background &amp; personal life</h3>
    <p class="note" style="margin:0 0 6px">Used for the premiere introductions, personal conversations on the Live Feeds, homesick moments and the Diary Room. Leave a field blank to use the suggestion shown in grey.</p>
    ${(() => { const pr = editableProfile({ ...h, profile: {} }), u = h.profile || {}; return `
    <div class="row"><label>Hometown</label><input type="text" data-field="profile.hometown" value="${e(u.hometown || '')}" placeholder="${e(pr.hometown)}" style="flex:1">
      <label>Occupation</label><input type="text" data-field="profile.occupation" value="${e(u.occupation || '')}" placeholder="${e(pr.occupation)}" style="flex:1"></div>
    <div class="row"><label>Family</label><input type="text" data-field="profile.family" value="${e(u.family || '')}" placeholder="${e(pr.family)}" style="flex:1"></div>
    <div class="row"><label>Why they want to win</label><input type="text" data-field="profile.whyWin" value="${e(u.whyWin || '')}" placeholder="${e(pr.whyWin)}" style="flex:1"></div>
    <label>Interests (what they do with their days)</label>
    <div class="traits">${Object.keys(INTERESTS).map(k => `<label><input type="checkbox" data-interest="${k}" ${(u.interests?.length ? u.interests : pr.interests).includes(k) ? 'checked' : ''}> ${e(INTERESTS[k])}</label>`).join('')}</div>
    <label>Personal stories (one per line: topic|story in first person|depth 1–3)</label>
    <textarea data-field="profile.stories" placeholder="${e(pr.stories.join('\n'))}">${e((u.stories || []).join('\n'))}</textarea>`; })()}
    ${expandedProfile(h, cast)}
    <h3>Game priorities and romance</h3>
    <div class="row"><label>Strategic priority</label><select data-field="priority" style="flex:1"><option value="">Automatic (from traits)</option>${Object.entries(PRIORITIES).map(([k, l]) => `<option value="${k}" ${h.priority === k ? 'selected' : ''}>${e(l)}</option>`).join('')}</select></div>
    <div class="row"><label>Attracted to</label>${Object.entries(ATTRACT_LABELS).map(([k, l]) => `<label><input type="checkbox" data-attract="${k}" ${(h.romance?.attractedTo || (h.gender === 'M' ? ['F'] : h.gender === 'F' ? ['M'] : ['M', 'F', 'NB'])).includes(k) ? 'checked' : ''}> ${e(l)}</label>`).join(' ')}
      <label>Open to a showmance (0–100)</label><input type="number" min="0" max="100" data-field="romance.openness" value="${h.romance?.openness ?? ''}" placeholder="auto"></div>
    <p class="note">Flirting and showmances only happen between people who are attracted to each other. Untick everything for someone who isn't interested in anyone in the house.</p>
    <h3>Voice (used by Live Feeds and Diary Room)</h3>
    <div class="row"><label>Speaking style</label><select data-field="voice.style"><option value="">Automatic (from traits)</option>${STYLES.map(st => `<option value="${st}" ${h.voice?.style === st ? 'selected' : ''}>${e(STYLE_LABELS[st])}</option>`).join('')}</select></div>
    <div class="row"><label>Catchphrases</label><input type="text" data-field="voice.catchphrases" value="${e((h.voice?.catchphrases || []).join('; '))}" style="flex:1" placeholder="separate with semicolons"></div>
    <div class="row"><label>Profanity</label><input type="number" min="0" max="100" data-field="voice.profanity" value="${h.voice?.profanity ?? 30}">
      <label>Humor</label><input type="number" min="0" max="100" data-field="voice.humor" value="${h.voice?.humor ?? 40}">
      <label>Talkativeness</label><input type="number" min="0" max="100" data-field="voice.verbosity" value="${h.voice?.verbosity ?? 50}"></div>
    <div class="btns">
      <button class="btn" data-action="randomizeHG" data-id="${h.id}">Randomize Stats</button>
      <button class="btn" data-action="resetHG" data-id="${h.id}">Reset Stats</button>
      <button class="btn danger" data-action="removeHG" data-id="${h.id}">Remove Houseguest</button>
      <button class="btn" data-action="closeEdit">Done</button>
    </div></div>`;
}

// The expanded profile: every field optional. Free-text fields take several items, one per line
// (or separated by semicolons); write them the way the houseguest would say them.
function expandedProfile(h, cast) {
  const u = h.profile || {}, P = personalityOf({ ...h, personality: {} }), me = h.personality || {};
  const txt = (k, label, ph = '') => `<div class="row"><label style="min-width:150px">${e(label)}</label><input type="text" data-field="profile.${k}" value="${e(u[k] ?? '')}" placeholder="${e(ph)}" style="flex:1"></div>`;
  const area = (k, label) => `<label>${e(label)}</label><textarea data-field="profile.${k}" rows="2" placeholder="one per line, in their own words">${e(u[k] ?? '')}</textarea>`;
  const chk = (path, label, on) => `<label><input type="checkbox" data-bool="${path}" ${on ? 'checked' : ''}> ${e(label)}</label>`;
  const sel = (path, opts, cur) => `<select data-field="${path}">${Object.entries(opts).map(([v, l]) => `<option value="${v}" ${(cur || '') === v ? 'selected' : ''}>${e(l)}</option>`).join('')}</select>`;
  const pol = u.politics || {}, rel = u.religion || {}, rom = h.romance || {};
  return `
    <details class="pform"><summary>Basic information</summary>
      <div class="row"><label>Age</label><input type="number" min="18" max="99" data-field="profile.age" value="${e(u.age ?? '')}">
        <label>Education</label><input type="text" data-field="profile.education" value="${e(u.education ?? '')}" style="flex:1"></div>
      ${area('background', LIFE_FIELDS.background)}
    </details>
    <details class="pform"><summary>Personality</summary>
      <p class="note">Leave a value blank to use the one suggested from their traits (shown in grey). These shape how they talk, joke, argue and make up — not who they ally with.</p>
      <div class="pgrid">${Object.entries(PERSONALITY).map(([k, l]) => `<div class="stat"><label>${e(l)}</label><input type="number" min="0" max="100" data-field="personality.${k}" value="${e(me[k] ?? '')}" placeholder="${P[k]}"></div>`).join('')}</div>
      <div class="row"><label>Communication style</label>${sel('personality.communication', { '': `Automatic (${COMM_STYLES[P.communication]})`, ...COMM_STYLES }, me.communication)}
        <label>Conflict style</label>${sel('personality.conflict', { '': `Automatic (${CONFLICT_STYLES[P.conflict]})`, ...CONFLICT_STYLES }, me.conflict)}</div>
    </details>
    <details class="pform"><summary>Interests &amp; hobbies</summary>
      <div class="traits">${Object.entries(TOPIC_INTERESTS).map(([k, l]) => `<label><input type="checkbox" data-topic="${k}" ${(u.topics || []).includes(k) ? 'checked' : ''}> ${e(l)}</label>`).join('')}</div>
      ${txt('customInterests', 'Other interests', 'e.g. thrifting; birdwatching; fantasy football')}
    </details>
    <details class="pform"><summary>Background &amp; life experiences</summary>
      ${Object.entries(LIFE_FIELDS).filter(([k]) => k !== 'background').map(([k, l]) => area(k, l)).join('')}
    </details>
    <details class="pform"><summary>Preferences &amp; habits</summary>
      ${Object.entries(PREF_FIELDS).map(([k, l]) => txt(k, l)).join('')}
    </details>
    <details class="pform"><summary>Values &amp; ambitions</summary>
      ${Object.entries(VALUE_FIELDS).map(([k, l]) => txt(k, l)).join('')}
      <p class="note">Fears, insecurities and regrets are private: they only come up with people they've grown close to, and in the Diary Room.</p>
    </details>
    <details class="pform"><summary>Politics (optional)</summary>
      <div class="row"><label>Affiliation</label>${sel('profile.politics.party', PARTIES, pol.party)}<label>Outlook</label>${sel('profile.politics.outlook', OUTLOOKS, pol.outlook)}</div>
      <div class="row"><label>In their words</label><input type="text" data-field="profile.politics.views" value="${e(pol.views ?? '')}" placeholder="optional, e.g. what matters most to them" style="flex:1"></div>
      <div class="row">${chk('profile.politics.enjoys', 'Enjoys talking politics', pol.enjoys)} ${chk('profile.politics.discloses', 'Comfortable sharing their views', pol.discloses)}</div>
      <p class="note">Politics never decides personality, alliances, votes or strategy. It only comes up in conversation, and only with people willing to talk about it.</p>
    </details>
    <details class="pform"><summary>Religion &amp; beliefs (optional)</summary>
      <div class="row"><label>Tradition</label><input type="text" list="religions" data-field="profile.religion.tradition" value="${e(rel.tradition ?? '')}" placeholder="e.g. Catholic, Jewish, Muslim, none, agnostic, prefers not to say" style="flex:1">
        <label>Denomination</label><input type="text" data-field="profile.religion.denomination" value="${e(rel.denomination ?? '')}"></div>
      <datalist id="religions">${['Christian', 'Catholic', 'Baptist', 'Methodist', 'Lutheran', 'Orthodox Christian', 'Latter-day Saint', 'Jewish', 'Muslim', 'Hindu', 'Buddhist', 'Sikh', 'spiritual but not religious', 'agnostic', 'atheist', 'none', 'undisclosed'].map(x => `<option value="${x}">`).join('')}</datalist>
      <div class="row">${chk('profile.religion.practicing', 'Actively practices', rel.practicing)} ${chk('profile.religion.spiritual', 'Spiritual but not religious', rel.spiritual)} ${chk('profile.religion.comfortable', 'Comfortable discussing it', rel.comfortable)}</div>
      <p class="note">Beliefs never decide behavior, relationships or game decisions; they come up only when the houseguest is comfortable discussing them.</p>
    </details>
    <details class="pform"><summary>Romance</summary>
      <div class="row">${chk('romance.interested', 'Interested in romance in the house', rom.interested !== false)}
        <label>Orientation (optional)</label><input type="text" data-field="romance.orientation" value="${e(rom.orientation ?? '')}" placeholder="only if they choose to share"></div>
      <p class="note">Attraction uses "Attracted to" above. Friendship and closeness are never treated as romance. Tick anyone they're drawn to:</p>
      <div class="traits">${cast.filter(o => o.id !== h.id).map(o => `<label><input type="checkbox" data-crush="${o.id}" ${(rom.crushOn || []).includes(o.id) ? 'checked' : ''}> ${e(o.nickname)}</label>`).join('')}</div>
    </details>`;
}

export function relationshipEditor(app) {
  const { cast, relationships } = app.setup;
  const focus = cast.find(h => h.id === app.view.relFocus) || cast[0];
  if (!focus) return '<p>Add houseguests first.</p>';
  const opt = (sel) => Object.entries(REL_TYPES).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${v.label}</option>`).join('');
  const entry = (a, b) => relationships?.[a]?.[b] || { type: 'acquaintance', aff: REL_TYPES.acquaintance.aff, trust: REL_TYPES.acquaintance.trust, unset: true };
  const rows = cast.filter(h => h.id !== focus.id).map(o => {
    const ab = entry(focus.id, o.id), ba = entry(o.id, focus.id);
    const cell = (x, a, b) => `<td><select data-rel="${a}|${b}|type">${opt(x.type)}</select></td>
      <td><input type="number" min="-100" max="100" value="${x.aff}" data-rel="${a}|${b}|aff" title="Closeness (-100 to 100)"></td>
      <td><input type="number" min="0" max="100" value="${x.trust}" data-rel="${a}|${b}|trust" title="Trust (0 to 100)"></td>`;
    return `<tr><td><img src="${o.portrait}"> ${e(o.nickname)}</td>${cell(ab, focus.id, o.id)}<td><button class="btn" data-action="mirrorRel" data-a="${focus.id}" data-b="${o.id}" title="Make the relationship mutual">⇄</button></td>${cell(ba, o.id, focus.id)}</tr>`;
  }).join('');
  return `<p class="desc">Relationships are <b>one-directional</b>: how ${e(focus.nickname)} sees someone can differ from how they see ${e(focus.nickname)}. Pick a type to load sensible defaults, then fine-tune closeness (−100 to 100) and trust (0 to 100). ⇄ copies the left side to the right to make it mutual. Anything left as "Acquaintances" gets random first impressions.</p>
    <div class="grid">${cast.map(h => `<div class="hg tiny clickable ${h.id === focus.id ? 'selected' : ''}" data-action="relFocus" data-id="${h.id}"><img src="${h.portrait}">${e(h.nickname)}</div>`).join('')}</div>
    <div class="form"><table class="rel-table"><tr><th></th><th colspan="3">How ${e(focus.nickname)} sees them</th><th></th><th colspan="3">How they see ${e(focus.nickname)}</th></tr>
    <tr><th>Houseguest</th><th>Type</th><th>Close</th><th>Trust</th><th></th><th>Type</th><th>Close</th><th>Trust</th></tr>${rows}</table>
    <div class="btns"><button class="btn danger" data-action="clearRels">Clear all relationships</button></div></div>`;
}

export function allianceEditor(app) {
  const { cast, alliances } = app.setup;
  const types = [['strategic', 'Strategic alliance'], ['friendship', 'Friendship alliance'], ['final2', 'Final Two deal']];
  return `<p class="desc">Create alliances that exist before the season begins. Alliances can overlap, be secret, or be Final Two deals. Members each start with their own loyalty level, and alliances can grow, fracture or dissolve during the season. (Showmances, ride-or-dies and other personal bonds are set in Relationships.)</p>
    <div class="btns"><button class="btn" data-action="addAlliance">Add Alliance</button></div>
    ${alliances.map((a, i) => `<div class="form" style="margin-bottom:12px">
      <div class="row"><label>Name</label><input type="text" data-al="${i}|name" value="${e(a.name)}">
        <select data-al="${i}|type">${types.map(([v, l]) => `<option value="${v}" ${a.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <label><input type="checkbox" data-al="${i}|secret" ${a.secret ? 'checked' : ''}> Secret</label>
        <button class="btn danger" data-action="removeAlliance" data-idx="${i}">Delete</button></div>
      <div class="grid">${cast.map(h => `<div class="hg tiny clickable ${a.members.includes(h.id) ? 'selected' : ''}" data-action="alToggle" data-idx="${i}" data-id="${h.id}"><img src="${h.portrait}">${e(h.nickname)}</div>`).join('')}</div>
      ${a.members.length < 2 ? '<p class="err">An alliance needs at least two members.</p>' : ''}</div>`).join('') || '<p class="note">No pre-season alliances.</p>'}`;
}

export function optionsEditor(app, inGame = false) {
  const st = inGame ? app.season.settings : app.setup.settings;
  return `<div class="form">
    ${inGame ? '' : `<div class="row"><label>Season name</label><input type="text" data-setup="name" value="${e(app.setup.name)}"></div>
    <div class="row"><label>Random seed</label><input type="text" data-setup="seed" value="${e(app.setup.seed || '')}" placeholder="blank = random"><span class="note" style="margin:0">Same cast + same seed = same season.</span></div>`}
    <div class="row"><label>America's votes (Field Trip, Prankster)</label><select data-setting="americaVotes"><option value="simulate" ${st.americaVotes === 'simulate' ? 'selected' : ''}>Simulated from popularity</option><option value="manual" ${st.americaVotes === 'manual' ? 'selected' : ''}>I'll choose</option></select></div>
    <div class="row"><label><input type="checkbox" data-setting="afhEnabled" ${st.afhEnabled ? 'checked' : ''}> America's Favorite Houseguest</label></div>
    <div class="row"><label><input type="checkbox" data-setting="showStrategy" ${st.showStrategy ? 'checked' : ''}> Show behind-the-scenes notes (HOH targets, secret powers, alliances)</label></div>
    <div class="row"><label><input type="checkbox" data-setting="powersExpireOnEviction" ${st.powersExpireOnEviction ? 'checked' : ''}> Secret powers expire when their holder leaves the house</label></div>
    <div class="row"><label>Weekly odds accuracy</label><select data-setting="oddsSims">${[[30, 'Fast (30 simulations)'], [60, 'Normal (60 simulations)'], [120, 'Detailed (120 simulations)']].map(([v, l]) => `<option value="${v}" ${Number(st.oddsSims || 60) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <h3>AI dialogue (optional)</h3>
    <p class="note" style="text-align:left;margin:4px 0">The simulation, Live Feeds and Diary Rooms work without AI. To have a model rewrite the dialogue, deploy the included Cloudflare Worker (see README) and paste its URL here. Your API key stays in the Worker, never in this site.</p>
    <div class="row"><label>AI endpoint URL</label><input type="text" data-setting="aiEndpoint" value="${e(st.aiEndpoint || '')}" placeholder="https://campbb-ai.yourname.workers.dev" style="flex:1"></div>
    <div class="stat" style="grid-template-columns:220px 1fr 60px"><label>Competition randomness</label><input type="range" min="0.4" max="2" step="0.1" value="${st.randomness}" data-setting="randomness"><span>${st.randomness}×</span></div>
    ${inGame ? '<div class="btns"><button class="btn" data-action="closeView">Back to the season</button></div>' : ''}
  </div>`;
}

export function beginScreen(app) {
  const problems = validateSetup(app.setup);
  return `<p class="desc">Ready to move into Camp BB? The season follows the Big Brother 21 format: Camp Director and Hit the Road, Whacktivities, Camp Comeback, Have-Nots in Weeks 4–5, America's Field Trip, Prank Week, the double eviction, a three-part Final HOH and a nine-person jury.</p>
    <div class="grid">${app.setup.cast.map(h => `<div class="hg small"><img src="${h.portrait}">${e(h.name)}</div>`).join('')}</div>
    ${problems.map(p => `<p class="err">${e(p)}</p>`).join('')}
    ${problems.length ? '' : '<p><a class="proceed" data-action="beginSeason">Begin the season.</a></p>'}`;
}

export function validateSetup(setup) {
  const out = [];
  if (setup.cast.length !== 16) out.push(`The BB21 format needs exactly 16 houseguests (currently ${setup.cast.length}).`);
  const names = setup.cast.map(h => h.name.trim().toLowerCase());
  if (names.some(n => !n)) out.push('Every houseguest needs a name.');
  if (new Set(names).size !== names.length) out.push('Two houseguests share the same name.');
  for (const a of setup.alliances) if (a.members.length < 2) out.push(`Alliance "${a.name}" needs at least two members.`);
  return out;
}

export function newHouseguest(cast) {
  const i = cast.length;
  const h = makeHouseguest('New Houseguest ' + (i + 1), 'F', '', ['friendly'], i);
  h.id = 'hg_' + Date.now().toString(36) + i;
  return h;
}

export function resetPortrait(h, i) { h.portrait = placeholderPortrait(h.name, i); h.portraitIsPlaceholder = true; }

export function resizeImage(file, size = 240) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas'); c.width = size; c.height = size;
        const ctx = c.getContext('2d');
        const sq = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - sq) / 2, Math.max(0, (img.height - sq) / 3), sq, sq, 0, 0, size, size);
        resolve(c.toDataURL('image/jpeg', 0.86));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export { suggestTraits };
