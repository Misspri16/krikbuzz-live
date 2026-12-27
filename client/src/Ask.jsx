import { useState } from 'react';
import { api } from './api.js';

const MATCH = 'demo';
const EXAMPLES = ['Who is the top scorer?', 'How many wickets have fallen?', 'Who has taken the most wickets?'];

export default function Ask() {
  const [q, setQ] = useState('');
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);

  async function ask(question) {
    const text = question.trim();
    if (!text || busy) return;
    setBusy(true); setQ('');
    try {
      const { answer } = await api(`/matches/${MATCH}/ask`, { method: 'POST', body: { question: text } });
      setItems((a) => [{ q: text, a: answer }, ...a]);
    } catch (e) {
      setItems((a) => [{ q: text, err: e.status === 429 ? 'Too many questions, try again in a minute.' : 'The AI is unavailable right now. Please try again.' }, ...a]);
    } finally { setBusy(false); }
  }

  return (
    <section className="card">
      <h2>Ask the match</h2>
      <p className="muted">Answers come only from this match’s stored data. If it isn’t there, the AI says so.</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
        <label className="sr-only" htmlFor="ask-q">Your question</label>
        <input id="ask-q" value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder="e.g. Who is the top scorer?" />
        <button className="primary" disabled={busy || !q.trim()}>{busy ? 'Thinking…' : 'Ask'}</button>
      </form>
      <div className="examples">
        {EXAMPLES.map((x) => <button key={x} className="ghost" onClick={() => ask(x)} disabled={busy}>{x}</button>)}
      </div>
      {items.length === 0 && <p className="muted empty">Ask anything about runs, wickets or players.</p>}
      <ul className="qa" aria-live="polite">
        {items.map((it, i) => (
          <li key={i}><b>{it.q}</b><p className={it.err ? 'err' : ''}>{it.a || it.err}</p></li>
        ))}
      </ul>
    </section>
  );
}
