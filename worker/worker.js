// Camp BB Simulator — AI dialogue proxy (Cloudflare Worker).
// Keeps your API key out of the website. The site sends a structured "packet" describing a scene
// that the simulation ALREADY decided; the model only rewrites the dialogue. Output is JSON lines,
// which the site validates again before using.
//
// Secrets / vars (set with `wrangler secret put ANTHROPIC_API_KEY`, vars in wrangler.toml):
//   ANTHROPIC_API_KEY  (secret)  your Anthropic API key
//   MODEL              (var)     default "claude-haiku-5-5"
//   ALLOWED_ORIGIN     (var)     your site, e.g. "https://yourname.github.io" ("*" to allow any)

const SYSTEM = `You write dialogue for a Big Brother live-feeds simulator.
You are given a scene that has ALREADY happened in the simulation: who is present, each person's personality and voice, what each person knows, the outline of what was said, and the outcome.
Rewrite the dialogue so it sounds like real, unscripted live feeds: natural speech, interruptions, humor, hesitation and emotion that fit each person's personality. Different people must sound different.
Hard rules:
- Only the listed participants speak. Use their "id" values exactly as "sp". Use null for short stage directions.
- Keep the same outcome and the same information. Do not add events, votes, nominations, competition results, powers, alliances or promises that are not in the outline.
- A person may only mention facts listed under their own "knows". Never reveal anything they don't know.
- Do not name any houseguest who is not in "mentionable".
- 4 to 12 lines. Each line under 220 characters. No emojis. Mild profanity only if the voice allows it; write strong profanity as [bleep].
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
