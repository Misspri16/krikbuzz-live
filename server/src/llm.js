// The ONLY place that talks to LLM providers. Free-tier quotas are per model, so we keep a list of
// models across Groq and Gemini, try them in order, and skip any that is limited or missing.
const GROQ_DEFAULT = [
  'openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'llama-3.3-70b-versatile',
  'meta-llama/llama-4-scout-17b-16e-instruct', 'qwen/qwen3-32b', 'llama-3.1-8b-instant',
];
const GEMINI_DEFAULT = ['gemini-2.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'];
const cooldown = new Map(); // "provider:model" -> time before which we skip it

const list = (v, d) => {
  const a = (v || '').split(',').map((s) => s.trim()).filter(Boolean);
  return a.length ? a : d;
};
function targets() {
  const t = [];
  if (process.env.GROQ_API_KEY) for (const model of list(process.env.GROQ_MODELS, GROQ_DEFAULT)) t.push({ provider: 'groq', model });
  if (process.env.GEMINI_API_KEY) for (const model of list(process.env.GEMINI_MODELS, GEMINI_DEFAULT)) t.push({ provider: 'gemini', model });
  return t;
}
const pause = (id, ms, why) => {
  cooldown.set(id, Date.now() + ms);
  console.error(`LLM ${id}: ${why}, skipping it for ${Math.round(ms / 1000)}s`);
};
const httpError = (res) => {
  const e = new Error(`LLM ${res.status}`);
  e.status = res.status;
  e.retryAfter = Number(res.headers.get('retry-after')) || 0;
  return e;
};

async function callGroq(model, system, user, { timeoutMs, maxTokens }) {
  const body = {
    model, temperature: 0.3, max_completion_tokens: maxTokens,
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
  };
  if (model.includes('gpt-oss')) body.reasoning_effort = 'low';
  if (model.includes('qwen3')) body.reasoning_format = 'hidden';
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw httpError(res);
  const data = await res.json();
  return data.choices?.[0]?.message?.content || '';
}

async function callGemini(model, system, user, { timeoutMs, maxTokens }) {
  const generationConfig = { temperature: 0.3, maxOutputTokens: maxTokens };
  if (model.includes('2.5-flash')) generationConfig.thinkingConfig = { thinkingBudget: 0 }; // no hidden thinking tokens
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw httpError(res);
  const data = await res.json();
  return (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
}

export async function complete(system, user, { timeoutMs = 8000, maxTokens = 600, reverse = false } = {}) {
  let order = targets();
  if (!order.length) { const e = new Error('no LLM API key set'); e.status = 0; throw e; }
  if (reverse) order = order.reverse(); // commentary starts from the other end so it does not drain Ask's quota
  let last;
  for (const { provider, model } of order) {
    const id = `${provider}:${model}`;
    if ((cooldown.get(id) || 0) > Date.now()) continue;
    try {
      const raw = await (provider === 'gemini' ? callGemini : callGroq)(model, system, user, { timeoutMs, maxTokens });
      const text = raw.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
      if (text) return text;
    } catch (e) {
      last = e;
      if (e.status === 429) pause(id, Math.min(e.retryAfter || 60, 900) * 1000, 'rate limited');
      else if ([400, 401, 403, 404].includes(e.status)) pause(id, 3600 * 1000, `not usable (${e.status})`);
      else pause(id, 10 * 1000, e.status ? `error ${e.status}` : 'timeout');
    }
  }
  const err = new Error(last ? `all models failed (${last.message})` : 'all models cooling down');
  err.status = last?.status || 429;
  throw err;
}
