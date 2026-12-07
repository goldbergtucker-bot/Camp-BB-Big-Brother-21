// A test cast with fully expanded profiles: different personalities, interests, backgrounds,
// politics, religion, communication styles, preferences and romance settings. One houseguest has
// almost nothing filled in, to test missing data.
import { defaultCast } from '../../js/cast/defaults.js';

export function profileCast() {
  const c = defaultCast();
  const P = (i, o) => { c[i].profile = { ...(c[i].profile || {}), ...o.profile }; if (o.personality) c[i].personality = o.personality; if (o.romance) c[i].romance = { ...(c[i].romance || {}), ...o.romance }; if (o.first) { c[i].first = o.first; c[i].last = o.last; c[i].name = `${o.first} ${o.last}`; delete c[i].nickname; } };
  P(0, { profile: { favSports: 'the Tampa Bay Lightning', favMusic: 'Dolly Parton', customInterests: 'thrifting; hosting murder-mystery dinners', childhood: 'I sold friendship bracelets out of a shoebox at recess and made forty dollars', ambitions: 'I want to open a venue in my grandmother\'s old church', values: 'show up early and stay late', topics: ['music', 'fashion'] }, personality: { humor: 85, sarcasm: 15, extroversion: 95, empathy: 90, communication: 'storyteller' } });
  P(1, { profile: { favSports: 'Alabama football; the Atlanta Braves', topics: ['sports', 'fitness'], challenges: 'I rebuilt my knee for two years and learned to walk without a limp again', politics: { party: 'republican', outlook: 'conservative', enjoys: true, discloses: true }, regrets: 'not calling my brother before he deployed' }, personality: { patience: 20, temperament: 25, assertiveness: 85, humor: 30, conflict: 'confront' } });
  P(2, { profile: { topics: ['tv', 'technology'], favShows: 'every season of Big Brother; British baking shows', customInterests: 'spreadsheets of past seasons', politics: { party: 'undisclosed', enjoys: false, discloses: false }, religion: { tradition: 'Hindu', practicing: true, comfortable: true }, insecurities: 'that people think I am cold' }, personality: { extroversion: 20, sarcasm: 70, humor: 55, openness: 20, communication: 'analytical' } });
  P(3, { profile: { favMusic: '90s R&B', topics: ['music', 'sports'], favSports: 'the Denver Broncos', politics: { party: 'democrat', outlook: 'progressive', enjoys: true, discloses: true, views: 'healthcare is the thing I care about most' } }, personality: { humor: 80, sarcasm: 85, empathy: 30, communication: 'playful' } });
  P(4, { profile: { religion: { tradition: 'Catholic', practicing: true, comfortable: true }, topics: ['reading', 'cooking', 'animals'], favFoods: 'enchiladas with green chile', milestones: 'I taught my first class at twenty-two and cried in my car after', politics: { party: 'undisclosed', enjoys: false, discloses: false } }, personality: { empathy: 95, patience: 90, conflict: 'mediate', communication: 'diplomatic' } });
  P(5, { profile: { politics: { party: 'libertarian', outlook: 'libertarianLean', enjoys: true, discloses: true }, topics: ['technology', 'travel'], customInterests: 'day trading; cold plunges' }, personality: { confidence: 95, patience: 15, risk: 90 } });
  P(6, { profile: { religion: { tradition: 'Christian', denomination: 'AME', practicing: true, comfortable: true }, topics: ['fitness', 'music'], favMusic: 'Afrobeats', accomplishments: 'I ran the Boston Marathon on a broken toe' } });
  P(7, { profile: { topics: ['videoGames', 'technology', 'movies'], freeTime: 'building mechanical keyboards', socialPref: 'small groups', religion: { tradition: 'none', comfortable: true }, politics: { party: 'independent', outlook: 'moderate', enjoys: false, discloses: true } }, personality: { extroversion: 10, sociability: 20, humor: 60, communication: 'reserved', conflict: 'avoid' } });
  P(8, { profile: { topics: ['fashion', 'entertainment'], peeves: 'people who clap when they laugh', insecurities: 'that people only see the pageant girl' }, personality: { sarcasm: 90, humor: 70, empathy: 25, conflict: 'grudge' } });
  P(9, { profile: { favSports: 'the Phoenix Suns', topics: ['sports', 'cooking'], laughs: 'bad puns', favFoods: 'carne asada' }, personality: { humor: 95, sarcasm: 10, empathy: 80 } });
  P(10, { profile: { religion: { tradition: 'spiritual but not religious', spiritual: true, comfortable: true }, topics: ['outdoors', 'music', 'fitness'] }, romance: { interested: false } });
  P(11, { profile: { politics: { party: 'independent', outlook: 'moderate', enjoys: true, discloses: true }, favSports: 'the Atlanta Hawks', topics: ['sports', 'reading'] } });
  P(12, { profile: { topics: ['art', 'photography'], passions: 'drawing faces', politics: { party: 'undisclosed', enjoys: false, discloses: false }, religion: { tradition: 'undisclosed', comfortable: false } } });
  P(13, { profile: { favSports: 'the Minnesota Vikings', topics: ['outdoors', 'animals'], politics: { party: 'republican', outlook: 'conservative', enjoys: false, discloses: true }, religion: { tradition: 'Lutheran', practicing: true, comfortable: true } } });
  P(14, { profile: { topics: ['fashion', 'photography'] }, romance: { crushOn: [c[3].id] } });
  // Almost nothing filled in.
  c[15].profile = {}; c[15].description = ''; c[15].first = 'Owen'; c[15].last = ''; c[15].name = 'Owen';
  return c;
}
