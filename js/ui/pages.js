// Renderers for gameplay pages (center panel). Each returns an HTML string.
import { escapeHtml as e, ordinal, listNames } from '../core/util.js';
import { compCategories } from '../seasons/bb21.js';
import { POWER_TEXT } from '../twists/bb21.js';
import { nameOf } from '../core/names.js';

let S = null; // current season during a render
// Names: the display name everywhere (nameOf 'short'); full names only for formal results
// (evictions, winner, runner-up, America's Favorite, final placements) and the cast pages.
const nm = id => e(nameOf(S, id, 'short'));
const nk = nm;
const fm = id => e(nameOf(S, id, 'formal'));

export function portrait(s, id, lines = [], cls = '', attrs = '', ctx = 'short') {
  const h = s.cast[id];
  if (!h) return '';
  const extra = lines.filter(Boolean).map(l => `<div class="sub">${l}</div>`).join('');
  return `<div class="hg ${cls}" ${attrs}><img src="${h.portrait}" alt="${e(nameOf(s, id, 'full'))}">${e(nameOf(s, id, ctx))}${extra}</div>`;
}
const P = (id, lines, cls, attrs, ctx) => portrait(S, id, lines, cls, attrs, ctx);
const grid = (ids, linesFn = () => [], cls = '') => `<div class="grid">${ids.map(id => P(id, linesFn(id), cls)).join('')}</div>`;
const strategy = (html) => S.settings.showStrategy ? `<div class="strategy"><b>Behind the scenes:</b> ${html}</div>` : '';

function compHeader(compId) {
  const c = S.config.competitions[compId];
  return `<p class="cat">${e(c.name)}${c.aka ? ` <span style="font-weight:normal">(${e(c.aka)})</span>` : ''} — ${compCategories(c).join(' / ')} competition</p><p class="desc">${e(c.description)}</p>`;
}

function resultsTable(res) {
  if (res.format === 'pairs-endurance') {
    return `<table class="results"><tr><th>Pair</th><th>Result</th></tr>${res.pairResults.map((r, i) =>
      `<tr class="${i === 0 ? 'win' : ''}"><td>${r.pair.map(id => `<img src="${S.cast[id].portrait}">${nk(id)}`).join(' &amp; ')}</td><td>${e(r.display)}</td></tr>`).join('')}</table>`;
  }
  return `<table class="results"><tr><th class="num">#</th><th>Houseguest</th><th>Result</th></tr>${res.rows.map((r, i) =>
    `<tr class="${i === 0 ? 'win' : ''}"><td class="num">${i + 1}</td><td><img src="${S.cast[r.id].portrait}">${nm(r.id)}</td><td>${e(r.display)}</td></tr>`).join('')}</table>`;
}

function roundsList(res) {
  if (!res.rounds?.length) return '';
  const items = res.rounds.map((r, i) => `<li><b>Q${i + 1}.</b> ${e(r.q.text)} <i>(${e(r.q.answer)})</i> — ${r.everyoneWrong ? 'everyone missed it, nobody eliminated' : r.wrong.length ? 'Missed: ' + r.wrong.map(nk).join(', ') : 'everyone correct'}</li>`).join('');
  return `<details><summary>Show the questions</summary><ol class="rounds">${items}</ol></details>`;
}

function notes(res) {
  const out = [];
  for (const n of res.notes || []) {
    if (n.type === 'deal') out.push(`<p class="note">${nk(n.dropper)} made a deal and dropped so ${nk(n.winner)} could win.</p>`);
    if (n.type === 'throw') out.push(`<p class="note">${n.ids.map(nk).join(', ')} appeared to throw the competition.</p>`);
    if (n.type === 'tiebreaker') out.push(`<p class="note">A tiebreaker decided it between ${n.ids.map(nk).join(' and ')}.</p>`);
  }
  return out.join('');
}

const statusLine = (snap) => {
  const lines = [];
  if (snap.hoh) lines.push(`HoH Wins: ${snap.hoh}`);
  if (snap.pov) lines.push(`PoV Wins: ${snap.pov}`);
  return lines;
};

const R = {
  houseStatus(pg) {
    const d = pg.data;
    const activeIds = d.snapshot.filter(x => x.status === 'active');
    const comeback = d.snapshot.filter(x => x.status === 'comeback');
    const gone = d.snapshot.filter(x => !['active', 'comeback'].includes(x.status));
    const card = (x, cls) => P(x.id, [...x.tags.map(t => `<span class="tag">${e(t)}</span>`), ...statusLine(x), x.placement && cls === 'out' ? `${ordinal(x.placement)} Place` : ''], cls);
    let html = `<div class="grid">${activeIds.map(x => card(x, '')).join('')}</div>`;
    if (comeback.length) html += `<p class="cat">Camp Comeback</p><div class="grid">${comeback.map(x => card(x, 'small comeback')).join('')}</div>`;
    if (gone.length) html += `<p class="cat">Evicted</p><div class="grid">${gone.map(x => card(x, 'small out')).join('')}</div>`;
    if (d.alliances?.length && S.settings.showStrategy) {
      html += `<details><summary>Alliances (${d.alliances.length})</summary><ul class="rounds">${d.alliances.map(a => `<li><b>${e(a.name)}</b>${a.type === 'final2' ? ' <span class="badge">Final 2</span>' : ''}${a.secret ? ' <span class="badge">secret</span>' : ''}${d.newAlliances?.includes(a.id) ? ' <span class="badge">new this week</span>' : ''}: ${a.members.map(nk).join(', ')}</li>`).join('')}</ul></details>`;
    }
    if (d.powers?.length && S.settings.showStrategy) {
      html += `<details><summary>Secret powers in play</summary><ul class="rounds">${d.powers.map(p => `<li><b>${e(p.type[0].toUpperCase() + p.type.slice(1))} Power</b>: ${nk(p.holder)} — known by ${p.knownBy.map(nk).join(', ')}</li>`).join('')}</ul></details>`;
    }
    return html;
  },

  campDirector(pg) {
    const d = pg.data;
    const order = Object.keys(d.tally).sort((a, b) => d.tally[b] - d.tally[a]);
    return `<p class="desc">For the first time ever, the campers elect a <b>Camp Director</b>. ${e(d.rules)}</p>
      <p>${d.volunteers.map(nk).join(', ')} put their names forward.</p>
      ${grid(order, id => [`${d.tally[id]} vote${d.tally[id] === 1 ? '' : 's'}`])}
      <details><summary>Show every vote</summary><ul class="rounds">${Object.entries(d.votes).map(([v, c]) => `<li>${nk(v)} voted for ${nk(c)}</li>`).join('')}</ul></details>
      <div class="grid">${P(d.director, ['Camp Director'], 'big')}</div>
      <p>${nm(d.director)} is the Camp Director${d.tiebreak ? ' after a random tiebreak' : ''}. They are safe this week and cannot play in the first Head of Household competition.</p>`;
  },

  banishSelect(pg) {
    const d = pg.data;
    return `<div class="grid">${P(d.director, ['Camp Director'], 'big')}</div>
      <p>The Camp Director's first job: banish four campers. They will be dropped in the woods for <b>Hit the Road</b>, and only three will make it back into the game.</p>
      ${grid(d.banished, id => [d.reasons?.[id] ? `${nk(d.director)} ${e(d.reasons[id])}` : ''])}`;
  },

  banishment(pg) {
    const d = pg.data;
    return `<p>${d.banished.map(nk).join(', ')} are dropped in a pitch-black forest and race back to camp.</p>
      <p class="title-box" style="font-size:18px">Hit the Road</p>
      ${compHeader(d.comp)}
      ${resultsTable(d.result)}
      <div class="grid">${P(d.loser, ['Out of the game — for now'], 'big out')}</div>
      <p>${fm(d.loser)} was the last camper out of the woods and does not re-enter the house. They will wait in <b>Camp Comeback</b>.</p>`;
  },

  competition(pg) {
    const d = pg.data, res = d.result;
    let html = `<p class="cat">${e(d.heading)}</p>${compHeader(d.comp)}`;
    if (d.ineligible?.length) html += `<p class="note">Ineligible to compete: ${d.ineligible.map(nk).join(', ')}</p>`;
    if (res.format === 'pairs-endurance') {
      html += `<p>${res.pairsChosenBy ? `The Camp Director ${nk(res.pairsChosenBy)} chose the pairs.` : ''}</p>`;
    } else html += grid(res.players, () => [], 'small');
    html += resultsTable(res) + roundsList(res) + notes(res);
    if (res.pairDecision) html += `<p>${nk(res.pairDecision.winner)} and ${nk(res.pairDecision.partner)} are the last pair standing. ${nk(res.pairDecision.winner)} takes Head of Household.</p>`;
    const label = d.heading === 'Head of Household' ? 'Head of Household' : d.heading === 'Power of Veto' ? 'Power of Veto' : d.prize ? `Winner — ${e(d.prize)}` : 'Winner';
    html += `<div class="grid">${P(res.winner, [label], 'big')}</div>`;
    if (d.comeback) html += `<p>${d.comeback.losers.map(nk).join(', ')} ${d.comeback.losers.length === 1 ? 'is' : 'are'} permanently eliminated.</p>`;
    if (d.advance) html += `<p>${e(d.advance)}</p>`;
    else if (d.heading === 'Head of Household') html += `<p>${nm(res.winner)} is the new Head of Household!</p>`;
    else if (d.heading === 'Power of Veto') html += `<p>${nm(res.winner)} has won the Golden Power of Veto!</p>`;
    return html;
  },

  whacktivitySignup(pg) {
    const d = pg.data;
    const label = { nightmare: 'Nightmare (Week 1)', chaos: 'Chaos (Week 2)', panic: 'Panic (Week 3)' };
    return `<p class="desc">Big Brother unveils the <b>Whacktivity Competitions</b>: over the next three weeks, five campers will play each week for a secret, game-changing power. Everyone signs up for one category. Sign up for a later week and you must survive until then to play.</p>
      <div class="columns">${Object.entries(d.signups).map(([c, ids]) => `<div class="column"><h3>${label[c] || c}</h3>${ids.map(id => P(id, [], 'tiny')).join('')}</div>`).join('')}</div>
      ${S.settings.showStrategy ? `<details><summary>Why they signed up where they did</summary><ul class="rounds">${d.order.map(id => `<li>${nk(id)} ${e(d.reasons[id])}</li>`).join('')}</ul></details>` : ''}`;
  },

  whacktivity(pg) {
    const d = pg.data;
    const title = { nightmare: 'Nightmare', chaos: 'Chaos', panic: 'Panic' }[d.cat];
    let html = `<p class="cat">Whacktivity — ${title} Competition</p>${compHeader(d.comp)}`;
    if (d.gone.length) html += `<p class="note">${d.gone.map(nk).join(', ')} signed up for this week but ${d.gone.length === 1 ? 'is' : 'are'} no longer in the game and cannot compete.</p>`;
    if (d.unclaimed) return html + `<p>No eligible players remain — the ${title} Power goes unclaimed.</p>`;
    html += resultsTable(d.result) + `<div class="grid">${P(d.winner, [`${title} Power`], 'big')}</div>
      <p>${nm(d.winner)} wins the <b>${title} Power</b>. The power is awarded in secret.</p>
      <p class="desc">${e(d.rules)}</p>`;
    if (S.settings.showStrategy) html += strategy(d.knownBy.length > 1 ? `${nk(d.winner)} confided in ${d.knownBy.slice(1).map(nk).join(', ')}.` : `${nk(d.winner)} is keeping it completely to themself.`);
    return html;
  },

  haveNots(pg) {
    const d = pg.data;
    return `<div class="grid">${P(d.hoh, ['Head of Household'], 'big')}</div>
      <p>${nk(d.hoh)} names this week's Have-Nots. They eat slop, take cold showers, and sleep in the former Camp Comeback room.</p>
      ${grid(d.picks, id => [d.volunteers.includes(id) ? 'Volunteered' : 'Chosen'])}`;
  },

  nominations(pg) {
    const d = pg.data;
    const byLine = id => d.nominatedBy[id] === 'america' ? "America's Field Trip" : d.nominatedBy[id] === 'prankster' ? "America's Prankster" : '';
    let html = `<div class="grid">${P(d.hoh, ['Head of Household'], 'big')}</div>`;
    const hohNoms = d.nominees.filter(n => d.nominatedBy[n] === 'hoh');
    if (d.prankster) {
      const pn = d.nominees.find(n => d.nominatedBy[n] === 'prankster');
      html += `<p>${nk(d.hoh)} has nominated ${listNames(hohNoms.map(nm))} for eviction. America's Prankster has nominated ${nm(pn)}.</p>`;
    } else {
      html += `<p>${nm(d.hoh)} has nominated ${listNames(hohNoms.map(nm))} for eviction.${d.third ? ` ${nm(d.third)} is already on the block as the third nominee from America's Field Trip.` : ''}</p>`;
    }
    html += grid(d.nominees, id => ['Nominee', byLine(id)]);
    if (d.plan) html += strategy(d.plan.backdoor ? `${nk(d.hoh)}'s real target is <b>${nk(d.plan.target)}</b> (${e(d.plan.reason)}). These nominees are pawns — the plan is a backdoor.` : `${nk(d.hoh)} wants <b>${nk(d.plan.target)}</b> out — ${nk(d.hoh)} ${e(d.plan.reason)}.`);
    return html;
  },

  nightmare(pg) {
    const d = pg.data;
    return `<p class="desc">In the middle of the night, alarms blare and the house is woken up. Someone has used the <b>Nightmare Power</b>!</p>
      <div class="grid">${P(d.holder, ['Nightmare Power'], 'big')}</div>
      <p>${nm(d.holder)} ${e(d.reason)}. The nominations of ${listNames(d.voided.map(nm))} are void, and ${nk(d.hoh)} must immediately name two new nominees.</p>
      ${grid(d.voided, () => ['Off the block'], 'small')}
      <p>${nm(d.hoh)} nominates ${listNames(d.newNominees.map(nm))}.</p>
      ${grid(d.newNominees, () => ['Nominee'])}
      ${strategy(`${nk(d.hoh)}'s new target: <b>${nk(d.plan.target)}</b>.`)}`;
  },

  vetoSelections(pg) {
    const d = pg.data;
    let html = `<div class="grid">${d.fixed.map(id => P(id)).join('')}</div>`;
    if (d.everyone) return html + `<p>With so few houseguests left, everyone will play in the Power of Veto competition.</p>${grid(d.players.filter(p => !d.fixed.includes(p)))}`;
    html += `<p class="caption">The Head of Household and the nominees will participate.</p>`;
    if (d.chaos) {
      html += `<p class="note">First draw: ${d.chaos.firstDraw.map(x => `${nk(x.drawer)} drew ${nk(x.drawn)}`).join('; ')}.</p>
        <div class="grid">${P(d.chaos.holder, ['Chaos Power'], 'big')}</div>
        <p>${nm(d.chaos.holder)} plays the <b>Chaos Power</b> and ${e(d.chaos.reason)}. Everyone redraws!</p>`;
    }
    for (const x of d.draws) html += `<div class="draw-row">${P(x.drawer)}${P(x.drawn)}</div><p class="caption">${nk(x.drawer)} draws ${nk(x.drawn)} to participate.</p>`;
    return html;
  },

  vetoCeremony(pg) {
    const d = pg.data;
    let html = `<div class="grid">${P(d.holder, [d.diamond ? 'Diamond Power of Veto' : 'Power of Veto'], 'big')}</div>`;
    if (d.panic) html += `<p class="desc">Before the meeting, ${nm(d.panic.holder)} secretly activates the <b>Panic Power</b> and ${e(d.panic.reason)}. The Golden Power of Veto becomes the <b>Diamond Power of Veto</b>: if it is used, ${nk(d.holder)} — not the Head of Household — names the replacement.</p>`;
    html += grid(d.nominees, () => ['Nominee'], 'small');
    if (!d.decision.use) {
      html += `<p>${nm(d.holder)} has decided <b>not</b> to use the Power of Veto.</p>`;
      if (S.settings.showStrategy && d.decision.reason) html += strategy(`${nk(d.holder)} ${e(d.decision.reason)}.`);
    } else {
      html += `<p>${nm(d.holder)} has decided to use the Power of Veto on ${d.decision.on === d.holder ? 'themself' : nm(d.decision.on)}.</p>`;
      if (d.noReplacement) html += `<p>${e(d.noReplacement)} — there will be only two nominees this week.</p>`;
      if (d.replacement) {
        const who = d.chooserRole === 'diamond' ? `${nm(d.chooser)}, holding the Diamond Power of Veto,` : d.chooserRole === 'prankster' ? "America's Prankster" : nm(d.chooser);
        html += `<p>${who} names ${nm(d.replacement)} as the replacement nominee.</p><div class="grid">${P(d.replacement, ['Replacement nominee'], 'big')}</div>`;
        if (d.backdoor) html += strategy(`The backdoor worked — ${nk(d.replacement)} was the target all along.`);
      }
    }
    html += `<p class="cat">Final nominees</p>${grid(d.finalNominees, () => ['Nominee'])}`;
    return html;
  },

  evictionVoting(pg) {
    const d = pg.data;
    let html = grid(d.nominees, id => ['Nominee'], 'small');
    if (!d.voterOrder.length) return html + `<p>There are no eligible voters.</p>`;
    html += `<div class="grid">${d.voterOrder.map(v => P(v, [`votes to evict ${nk(d.votes[v])}`], 'small')).join('')}</div>`;
    html += `<p>${d.nominees.map(n => `${nk(n)}: ${d.tally[n]}`).join(' &nbsp;·&nbsp; ')}</p>`;
    if (d.tie) html += `<div class="grid">${P(d.hoh, ['Head of Household'], 'small')}</div><p>We have a tie! The Head of Household, ${nm(d.hoh)}, must break it — and votes to evict <b>${nm(d.tieVote)}</b>.</p>`;
    return html;
  },

  eviction(pg) {
    const d = pg.data;
    const fate = d.fate === 'comeback' ? `${nk(d.evicted)} is evicted — but heads upstairs to <b>Camp Comeback</b>, where they will stay in the house and wait for a chance to return.`
      : d.fate === 'jury' ? `${nk(d.evicted)} finishes in ${ordinal(d.placement)} place and becomes a member of the jury.`
        : `${nk(d.evicted)} finishes in ${ordinal(d.placement)} place.`;
    return `<div class="grid">${P(d.evicted, [d.vote, d.fate === 'comeback' ? 'Camp Comeback' : `${ordinal(d.placement)} Place`], 'big out', '', 'formal')}</div>
      <p>${d.tie ? `By the Head of Household's tie-breaking vote` : `By a vote of ${e(d.vote.replace(' Vote', ''))}`}, ${fm(d.evicted)} has been evicted from the Big Brother house.</p><p>${fate}</p>`;
  },

  fieldTrip(pg) {
    const d = pg.data;
    return `<p class="desc">America has voted to send three houseguests on <b>America's Field Trip</b>${d.manual ? ' (chosen by you)' : ''}. The Head of Household, ${nk(d.hoh)}, cannot take part.</p>
      ${grid(d.chosen)}${compHeader(d.comp)}${resultsTable(d.result)}
      <div class="grid">${P(d.immune, ['Immunity'], 'big')}${P(d.punished, ['Punishment'], 'big')}${P(d.third, ['Third nominee'], 'big')}</div>
      <p>${nm(d.immune)} wins immunity for the week. ${nm(d.punished)} must wear a chicken costume all week. ${nm(d.third)} is automatically the third nominee — if the Veto is used on them, no replacement will be named.</p>`;
  },

  prankster(pg) {
    const d = pg.data;
    return `<p class="desc">It's Prank Week! America has secretly chosen <b>America's Prankster</b>${d.manual ? ' (chosen by you)' : ''}. ${e(d.rules)}</p>
      <div class="grid">${P(d.prankster, ["America's Prankster"], 'big')}</div>
      <p>${nm(d.prankster)} is America's Prankster — and the house does not know. Their nominee this week: ${nm(d.nominee)}.</p>
      <ul class="rounds">${d.pranks.map(p => `<li><b>${e(p.what)}</b>${p.victims.length ? ': ' + p.victims.map(nk).join(', ') : ''}</li>`).join('')}</ul>`;
  },

  finalEviction(pg) {
    const d = pg.data;
    return `<div class="grid">${P(d.hoh, ['Final Head of Household'], 'big')}</div>
      <p>As the Final Head of Household, ${nm(d.hoh)} casts the sole vote to evict.</p>
      <div class="grid">${P(d.taken, ['Final Two'])}${P(d.evicted, ['Evicted', '3rd Place'], 'out', '', 'formal')}</div>
      <p>${nm(d.hoh)} votes to evict <b>${fm(d.evicted)}</b> and takes ${nm(d.taken)} to the Final Two. ${nk(d.evicted)} becomes the final member of the jury.</p>
      ${strategy(`${nk(d.hoh)} believed they had about a ${Math.round(d.predicted * 100)}% chance of winning against ${nk(d.taken)}.`)}`;
  },

  juryVote(pg) {
    const d = pg.data;
    let html = `<div class="grid">${d.finalists.map(f => P(f, ['Finalist'], 'big')).join('')}</div><p>The jury votes for a winner:</p><div class="grid">`;
    html += d.order.map(j => P(j, [`votes for ${nk(d.votes[j])}`], 'small')).join('') + '</div>';
    html += `<p>${d.finalists.map(f => `${nk(f)}: ${d.tally[f]}`).join(' &nbsp;·&nbsp; ')}</p>
      <div class="grid">${P(d.winner, ['Winner'], 'big', '', 'formal')}${d.runnerUp ? P(d.runnerUp, ['Runner Up'], '', '', 'formal') : ''}</div>
      <p>By a vote of ${d.tally[d.winner]}-${d.tally[d.runnerUp]}, <b>${fm(d.winner)}</b> has won ${e(S.name)}! ${fm(d.runnerUp)} is the runner-up.</p>`;
    return html;
  },

  afh(pg) {
    const d = pg.data;
    return `<div class="grid">${P(d.winner, ["America's Favorite"], 'big', '', 'formal')}</div>
      <p>${fm(d.winner)} is America's Favorite Houseguest!</p>
      <table class="results"><tr><th>Houseguest</th><th class="num">Popularity</th></tr>${d.top.map((x, i) => `<tr class="${i === 0 ? 'win' : ''}"><td><img src="${S.cast[x.id].portrait}">${nm(x.id)}</td><td class="num">${x.score}</td></tr>`).join('')}</table>`;
  },

  placements(pg) {
    return placementGrid(S, pg.data.rows, pg.data.result);
  },
};

// BrantSteele-style final placements: winner through 5th on top, 6th–11th in the middle, and the
// first five out (12th–16th) on the bottom, each row centered. Other cast sizes keep five on top
// and five on the bottom when there are enough people, with the rest in rows of up to six.
export function placementRows(n) {
  if (n <= 6) return [n];
  if (n === 16) return [5, 6, 5];
  if (n <= 11) return [5, n - 5];
  const mid = n - 10, rows = [5];
  for (let left = mid, k = Math.ceil(mid / 6); k > 0; k--) { const r = Math.ceil(left / k); rows.push(r); left -= r; }
  rows.push(5);
  return rows;
}
export function placementGrid(s, rows, result) {
  S = s;
  const ordered = rows.slice().sort((a, b) => (a.placement ?? 99) - (b.placement ?? 99));
  const label = r => {
    if (r.placement === 1) return ['Winner', `${result?.tally?.[r.id] ?? 0} Vote${(result?.tally?.[r.id] ?? 0) === 1 ? '' : 's'}`];
    if (r.placement === 2) return ['Runner Up', `${result?.tally?.[r.id] ?? 0} Vote${(result?.tally?.[r.id] ?? 0) === 1 ? '' : 's'}`];
    return [`${ordinal(r.placement)} Place`, r.note || ''];
  };
  const cell = r => {
    const h = s.cast[r.id];
    if (!h) return '';
    const [place, votes] = label(r);
    return `<div class="pcell" data-place="${r.placement}"><img src="${h.portrait}" alt="${e(nameOf(s, r.id, 'full'))}"><div class="pname">${fm(r.id)}</div><div class="pplace">${e(place)}</div><div class="pvotes">${e(votes)}</div></div>`;
  };
  let i = 0, html = '';
  for (const n of placementRows(ordered.length)) {
    html += `<div class="prow" data-count="${n}">${ordered.slice(i, i + n).map(cell).join('')}</div>`;
    i += n;
  }
  if (result?.afh) html += `<p class="pafh">America's Favorite Houseguest: <b>${fm(result.afh)}</b></p>`;
  return `<div class="placements">${html}</div>`;
}

export function renderPage(s, pg) {
  S = s;
  const fn = R[pg.type];
  return fn ? fn(pg) : `<p>(${e(pg.type)})</p>`;
}

export function pageSubtitle(s, pg) {
  if (pg.type === 'houseStatus') return s.config.weeks[pg.week - 1].label + ' — House Status';
  return pg.title;
}
