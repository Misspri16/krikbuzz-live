import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';

const MATCH = 'demo';

export default function Chat({ user, state, dispatch }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [state.chat.length]);

  async function send(e) {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setBusy(true); setErr('');
    try {
      const { message } = await api(`/matches/${MATCH}/chat`, { method: 'POST', body: { text: t } });
      dispatch({ type: 'chat', message }); // shows at once; the WebSocket copy is ignored as a duplicate
      setText('');
    } catch (e2) {
      setErr(e2.status === 429 ? 'Slow down: you can send 5 messages every 10 seconds.'
        : e2.status === 422 ? 'That message was blocked by moderation.' : e2.message);
    } finally { setBusy(false); }
  }

  return (
    <section className="card">
      <h2>Fan chat</h2>
      {state.chat.length === 0 ? (
        <p className="muted empty">No messages yet. Say hello!</p>
      ) : (
        <ul className="chat" aria-live="polite">
          {state.chat.map((m) => (
            <li key={m.id} className={m.user_id === user.id ? 'mine' : ''}><b>{m.name}</b><span>{m.text}</span></li>
          ))}
        </ul>
      )}
      <div ref={end} />
      <form className="row" onSubmit={send}>
        <label className="sr-only" htmlFor="chat-text">Message</label>
        <input id="chat-text" value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder="Say something about the match" />
        <button className="primary" disabled={busy || !text.trim()}>Send</button>
      </form>
      {err && <p className="err" role="alert">{err}</p>}
    </section>
  );
}
