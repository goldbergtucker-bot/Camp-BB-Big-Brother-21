// Season statistics derived from the structured game record.
export function totals(s, id) {
  const r = s.hg[id].record;
  return {
    hoh: r.hoh.length, pov: r.pov.length, whack: r.whack.length, other: r.other.filter(o => o.what !== 'Camp Director').length,
    total: r.hoh.length + r.pov.length + r.whack.length + r.other.filter(o => !['Camp Director'].includes(o.what)).length,
    appearances: r.appearances, losses: r.losses, noms: r.nominations, survived: r.survivedBlock, votesReceived: r.votesReceived, haveNot: r.haveNot.length,
  };
}

export function leaders(s) {
  const ids = s.order;
  const best = (fn, label) => {
    const vals = ids.map(id => ({ id, v: fn(id) }));
    const max = Math.max(...vals.map(x => x.v));
    return { label, value: max, ids: max > 0 ? vals.filter(x => x.v === max).map(x => x.id) : [] };
  };
  const hohWeeks = id => s.hg[id].record.hoh.length; // each HOH reign lasts one week
  return [
    best(id => totals(s, id).hoh, 'Most HoH wins'),
    best(id => totals(s, id).pov, 'Most PoV wins'),
    best(id => totals(s, id).total, 'Most total competition wins'),
    best(id => totals(s, id).noms, 'Most nominations'),
    best(id => totals(s, id).survived, 'Most nominations survived'),
    best(id => totals(s, id).votesReceived, 'Most eviction votes received'),
    best(hohWeeks, 'Longest time as HoH (weeks)'),
    best(id => Math.round(s.popularity[id] || 0), 'Most popular'),
  ];
}
