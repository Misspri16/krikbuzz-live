// The ONLY place that talks to an LLM provider. To switch to Gemini, change this file.
// Free-tier quotas are per model, so we try a list of models and skip any that are limited.
const DEFAULT_MODELS = [
  'openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'llama-3.3-70b-versatile',
  'meta-llama/llama-4-scout-17b-16e-instruct', 'qwen/qwen3-32b', 'llama-3.1-8b-instant',
];
const cooldown = new Map(); // model -> time before which we skip it

const models = () => {
  const list = (process.env.GROQ_MODELS || '').split(',').map((s) => s.trim()).filter(Boolean);
  return list.length ? list : DEFAULT_MODELS;
};
const pause = (model, ms, why) => {
  cooldown.set(model, Date.now() + ms);
  console.error(`LLM ${model}: ${why}, skipping it for ${Math.round(ms / 1000)}s`);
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
  if (!res.ok) {
    const e = new Error(`LLM ${res.status}`);
    e.status = res.status;
    e.retryAfter = Number(res.headers.get('retry-after')) || 0;
    throw e;
  }
  const data = await res.json();
  return (data.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
}

export async function complete(system, user, { timeoutMs = 8000, maxTokens = 600, reverse = false } = {}) {
  if (!process.env.GROQ_API_KEY) { const e = new Error('GROQ_API_KEY not set'); e.status = 0; throw e; }
  const order = reverse ? [...models()].reverse() : models();
  let last;
  for (const model of order) {
    if ((cooldown.get(model) || 0) > Date.now()) continue;
    try {
      const text = await callGroq(model, system, user, { timeoutMs, maxTokens });
      if (text) return text;
    } catch (e) {
      last = e;
      if (e.status === 401) throw e; // bad key: no point trying other models
      if (e.status === 429) pause(model, Math.min(e.retryAfter || 30, 900) * 1000, 'rate limited');
      else if (e.status === 404 || e.status === 400) pause(model, 3600 * 1000, `not usable (${e.status})`);
      else pause(model, 10 * 1000, e.status ? `error ${e.status}` : 'timeout');
    }
  }
  const err = new Error(last ? `all models failed (${last.message})` : 'all models cooling down');
  err.status = last?.status || 429;
  throw err;
}
