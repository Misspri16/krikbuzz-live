import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

const MATCH = 'demo';
const BUCKETS = [['0-5', '0–5 runs'], ['6-10', '6–10 runs'], ['11+', '11+ runs']];

export default function Predict({ user, state }) {
  // The open over is always the one after the latest ball: the current over has already started.
  const latest = state.feed[state.feed.length - 1];
  const innings = latest ? latest.innings : state.score.innings;
  const over = latest ? latest.over + 1 : 0;
  const [bucket, setBucket] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setMsg(null); }, [innings, over]);

  async function submit() {
    setBusy(true); setMsg(null);
    try {
      await api(`/matches/${MATCH}/predictions`, { method: 'POST', body: { innings, over, bucket } });
      setMsg({ ok: true, text: `Locked in ${bucket} for over ${over + 1}.` });
    } catch (e) { setMsg({ ok: false, text: e.message }); }
    finally { setBusy(false); }
  }

  return (
    <>
      <section className="card">
        <h2>Predict over {over + 1}</h2>
        <p className="muted">How many runs will this over score? One guess per over, locked when the first ball is bowled. 10 points for the right bucket, 3 for the next one.</p>
        <div className="buckets" role="radiogroup" aria-label="Runs bucket">
          {BUCKETS.map(([v, l]) => (
            <button key={v} role="radio" aria-checked={bucket === v} className={bucket === v ? 'on' : ''} onClick={() => setBucket(v)}>{l}</button>
          ))}
        </div>
        <button className="primary" disabled={!bucket || busy} onClick={submit}>{busy ? 'Saving…' : 'Lock in my prediction'}</button>
        {msg && <p className={msg.ok ? 'ok' : 'err'} role="status">{msg.text}</p>}
      </section>
      <Leaderboard user={user} />
    </>
  );
}

function Leaderboard({ user }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setRows((await api(`/matches/${MATCH}/leaderboard`)).leaderboard); setError(''); }
    catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]);

  return (
    <section className="card">
      <h2>Leaderboard</h2>
      {error && <p className="err" role="alert">Couldn’t load the leaderboard: {error} <button className="link" onClick={load}>Retry</button></p>}
      {!error && rows === null && <p className="muted">Loading…</p>}
      {rows && rows.length === 0 && <p className="muted empty">No scored predictions yet. Be the first.</p>}
      {rows && rows.length > 0 && (
        <table className="board">
          <thead><tr><th>#</th><th>Fan</th><th>Points</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.user_id} className={r.user_id === user.id ? 'me' : ''}>
                <td>{i + 1}</td><td>{r.name}</td><td>{r.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
