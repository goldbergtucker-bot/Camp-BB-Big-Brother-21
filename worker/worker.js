// Camp BB Simulator — AI dialogue proxy (Cloudflare Worker).
// Keeps your API key out of the website. The site sends a structured "packet" describing a scene
// that the simulation ALREADY decided; the model writes fresh dialogue for those events. Output is JSON lines,
// which the site validates again before using.
//
// Secrets / vars (set with `wrangler secret put ANTHROPIC_API_KEY`, vars in wrangler.toml):
//   ANTHROPIC_API_KEY  (secret)  your Anthropic API key
//   MODEL              (var)     default "claude-haiku-5-5"
//   ALLOWED_ORIGIN     (var)     your site, e.g. "https://yourname.github.io" ("*" to allow any)

const SYSTEM = `You write dialogue for a Big Brother live-feeds simulator.
The simulation has ALREADY decided what happens in this scene. You are given:
- "beats": what happens and what information changes hands. Every beat must happen in your dialogue, with the same outcome.
- "participants": each person's personality, speaking style, background, mood, and an explicit "pronouns" object (subject, object, determiner, possessive, reflexive). Different people must sound different.
- "relationships": how each pair actually relates (fun friends, confidants, strategic allies, romance, betrayed, rivals).
- "knows": the facts each person knows. A person may only state facts listed for them.
- "recentlyDiscussed": what these people already talked about in the last few days. Do not repeat those conversations; move on from them.
- Names: call every houseguest by their "nickname" (their chosen display name) only. Never use last names or full names in dialogue or narration.
- "alreadySaid": sentences these people have already said this season. Never reuse any of them, their stock expressions, or the same sentence with names or synonyms swapped. Every sentence must be new; the site rejects any response that recycles dialogue from earlier in the season.
- "referenceOnly": the simulator's placeholder lines. Do NOT copy or paraphrase them line by line — write new, natural dialogue.
Avoid stock phrases ("it is what it is", "lift a finger", "close since Day 1", "nothing personal", "bank on it"); say the specific thing instead.
Write it like real, unscripted live feeds: people interrupt, joke, hedge, change the subject, ramble, get emotional or awkward, and say things in their own way.
Hard rules:
- Use each participant's supplied pronouns exactly when referring to that person. Never default everyone to they/them. Never transfer one person's pronouns to another person. If the referent is ambiguous, repeat the person's nickname instead of guessing.
- A speaking Houseguest speaks about themself in first person (I/me/my), not by their own name or nickname in third person. Diary Room answers are always first person. Third-person self-reference is allowed only for an unmistakable joke or deliberate bit.
- Only the listed participants speak. Use their "id" values exactly as "sp". Use null for short stage directions.
- Do not add events, votes, nominations, competition results, powers, alliances, promises or secrets that are not in the beats.
- Never reveal anything a speaker doesn't know. Guesses must sound like guesses ("I think", "maybe").
- Do not name any houseguest who is not in "mentionable".
- 4 to 14 lines. Each line under 240 characters. No emojis. Mild profanity only if the voice allows it; write strong profanity as [bleep].
Respond with JSON only: {"lines":[{"sp":"<id or null>","t":"<text>"}]}`;

function cors(env) {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

export default {
  async fetch(request, env) {
    const headers = { 'Content-Type': 'application/json', ...cors(env) };
    if (request.method === 'OPTIONS') return new Response(null, { headers });
    if (request.method !== 'POST') return new Response(JSON.stringify({ error: 'POST only' }), { status: 405, headers });
    const origin = request.headers.get('Origin') || '';
    if (env.ALLOWED_ORIGIN && env.ALLOWED_ORIGIN !== '*' && origin !== env.ALLOWED_ORIGIN) {
      return new Response(JSON.stringify({ error: 'Origin not allowed' }), { status: 403, headers });
    }
    const text = await request.text();
    if (text.length > 20000) return new Response(JSON.stringify({ error: 'Packet too large' }), { status: 413, headers });
    let packet;
    try { packet = JSON.parse(text); } catch { return new Response(JSON.stringify({ error: 'Bad JSON' }), { status: 400, headers }); }

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: env.MODEL || 'claude-haiku-5-5',
        max_tokens: 1200,
        system: SYSTEM,
        messages: [{ role: 'user', content: 'Scene packet:\n' + JSON.stringify(packet) }],
      }),
    });
    if (!res.ok) return new Response(JSON.stringify({ error: 'Model error', status: res.status }), { status: 502, headers });
    const data = await res.json();
    const out = (data.content || []).map(c => c.text || '').join('');
    const json = out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1);
    try {
      const parsed = JSON.parse(json);
      return new Response(JSON.stringify({ lines: parsed.lines || [] }), { headers });
    } catch {
      return new Response(JSON.stringify({ error: 'Model returned invalid JSON' }), { status: 502, headers });
    }
  },
};
