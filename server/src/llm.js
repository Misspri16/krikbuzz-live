// The ONLY place that talks to an LLM provider. To switch to Gemini, change this function.
export async function complete(system, user, { timeoutMs = 8000 } = {}) {
  const key = process.env.GROQ_API_KEY;
  if (!key) { const e = new Error('GROQ_API_KEY not set'); e.status = 0; throw e; }
  const model = process.env.GROQ_MODEL || 'openai/gpt-oss-20b';
  const body = {
    model,
    temperature: 0.3,
    max_completion_tokens: 1024,
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
  };
  if (model.includes('gpt-oss')) body.reasoning_effort = 'low';
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) { const e = new Error(`LLM ${res.status}`); e.status = res.status; throw e; }
  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() || '';
}
