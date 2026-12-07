// Central name formatting. The houseguest's id is their identity everywhere; names are only
// presentation.
//
//   h.first, h.last      the person's real names (kept in the data, never deleted)
//   h.name               "First Last" (kept in sync; used for portraits, saves, imports)
//   h.displayAs          'first' (default) | 'last' | 'nickname' — what the house calls them
//   h.nick               the nickname, when displayAs is 'nickname'
//   h.nickname           the resolved display name. Every generator (Live Feeds, Diary Room,
//                        episodes, game pages) reads this one field, so a houseguest is always
//                        called the same thing. It is recomputed by resolveDisplayNames().
//
// Contexts for nameOf():
//   'short'  — the display name ("Tucker"). The default for all generated content and labels.
//   'full'   — first and last name ("Tucker Anderson"), for the cast/profile screens.
//   'formal' — full name for official announcements: evictions, the winner, runner-up,
//              America's Favorite, final placements.
const clean = (x) => String(x ?? '').replace(/\s+/g, ' ').trim();

export function splitName(h) {
  const parts = clean(h?.name).split(' ').filter(Boolean);
  const first = clean(h?.first) || parts[0] || clean(h?.nickname) || 'Houseguest';
  const last = h?.last !== undefined ? clean(h.last) : parts.slice(1).join(' ');
  return { first, last };
}

export function fullName(h) {
  const { first, last } = splitName(h);
  return last ? `${first} ${last}` : first;
}

// What the house calls them, before duplicates are resolved.
export function baseDisplay(h) {
  const { first, last } = splitName(h);
  if (h?.displayAs === 'last' && last) return last;
  if (h?.displayAs === 'nickname' && clean(h.nick)) return clean(h.nick);
  return first;
}

// Fill in first/last/displayAs for older records without changing what they were called, then
// resolve every display name for the cast. Two people who would be called the same thing get the
// initial of their last name ("Alex B." / "Alex C."), or a number if they have no last name.
export function resolveDisplayNames(cast) {
  const list = Array.isArray(cast) ? cast : Object.values(cast || {});
  for (const h of list) {
    if (!h) continue;
    const { first, last } = splitName(h);
    if (h.first === undefined) h.first = first;
    if (h.last === undefined) h.last = last;
    if (!h.displayAs) {
      // Older casts: a nickname the user typed that isn't the first name becomes their nickname.
      const old = clean(h.nickname);
      if (old && old !== first && old !== last && !/ [A-Z]\.$/.test(old)) { h.displayAs = 'nickname'; h.nick = old; }
      else if (old && old === last && last) h.displayAs = 'last';
      else h.displayAs = 'first';
    }
    h.name = fullName(h);
  }
  const groups = {};
  for (const h of list) if (h) (groups[baseDisplay(h).toLowerCase()] ||= []).push(h);
  for (const g of Object.values(groups)) {
    if (g.length === 1) { g[0].nickname = baseDisplay(g[0]); continue; }
    const initials = g.map(h => splitName(h).last.charAt(0).toUpperCase());
    const distinct = new Set(initials).size === g.length && initials.every(Boolean);
    g.forEach((h, i) => { h.nickname = distinct ? `${baseDisplay(h)} ${initials[i]}.` : `${baseDisplay(h)} ${i + 1}`; });
  }
  return cast;
}

export function nameOf(s, id, ctx = 'short') {
  const h = s?.cast?.[id];
  if (!h) return '?';
  if (ctx === 'full' || ctx === 'formal') return fullName(h);
  return h.nickname || baseDisplay(h);
}
