// Ask an AI model about a chess position. Two ways to reach one:
//  - inside Claude (the published artifact): the page's `sample` capability, no key needed;
//  - anywhere else (the open-source app): the person's own Anthropic API key, kept on their device.
// The model gets tools that run on this device (legal-move checks and Stockfish), so it can verify
// a variation before it writes it down.

const KEY = 'fianchetto.ai';
export function settings() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; }
}
export function saveSettings(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* storage blocked */ }
}

let samplePromise = null;
function claudeSample() {
  if (!samplePromise) {
    samplePromise = (async () => {
      try { return window.claude && window.claude.use ? await window.claude.use('sample') : null; } catch (e) { return null; }
    })();
  }
  return samplePromise;
}

/** Which way the app can reach a model right now: 'claude', 'key' or null. */
export async function available() {
  if (await claudeSample()) return 'claude';
  return settings().apiKey ? 'key' : null;
}

/**
 * Ask. prompt: string. tools: [{ name, description, inputSchema, execute(input) }].
 * onText(text) gets the whole answer so far. Returns the final text.
 */
export async function ask(prompt, { tools = [], onText, signal } = {}) {
  const sample = await claudeSample();
  if (sample) {
    const r = await sample(prompt, { tools, signal, modelTier: 'default', onText: ({ text }) => onText && onText(text) });
    return r.text;
  }
  const s = settings();
  if (!s.apiKey) throw Object.assign(new Error('No AI connection: add an Anthropic API key in AI settings.'), { code: 'no_key' });
  return askAnthropic(prompt, tools, s, onText, signal);
}

async function askAnthropic(prompt, tools, s, onText, signal) {
  const messages = [{ role: 'user', content: prompt }];
  const apiTools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema || { type: 'object', properties: {} } }));
  let shown = '';
  for (let round = 0; round < 8; round++) {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': s.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({ model: s.model || 'claude-sonnet-5-5', max_tokens: 1500, messages, tools: apiTools }),
    });
    if (!res.ok) {
      let msg = `The AI service answered ${res.status}.`;
      try { const j = await res.json(); if (j.error && j.error.message) msg = j.error.message; } catch (e) { /* not JSON */ }
      throw new Error(msg);
    }
    const j = await res.json();
    const text = j.content.filter((c) => c.type === 'text').map((c) => c.text).join('');
    if (text) { shown = text; onText && onText(shown); }
    const uses = j.content.filter((c) => c.type === 'tool_use');
    if (j.stop_reason !== 'tool_use' || !uses.length) return shown;
    messages.push({ role: 'assistant', content: j.content });
    const results = [];
    for (const u of uses) {
      const tool = tools.find((t) => t.name === u.name);
      let out;
      try { out = tool ? await tool.execute(u.input) : { error: 'unknown tool' }; } catch (e) { out = { error: String(e.message || e) }; }
      results.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out) });
    }
    messages.push({ role: 'user', content: results });
  }
  return shown;
}
