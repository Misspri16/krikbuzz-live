import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { api } from './api.js';
import Predict from './Predict.jsx';
import Chat from './Chat.jsx';
import Ask from './Ask.jsx';

const MATCH = 'demo';
const zero = (innings) => ({ innings, runs: 0, wickets: 0, legalBalls: 0 });

// One reducer owns the scoreboard and feed, so every update goes through the same rules.
function reducer(s, a) {
  switch (a.type) {
    case 'init': {
      const lastSeq = Math.max(a.score.lastSeq || 0, ...a.balls.map((b) => b.seq), 0);
      return { score: a.score, feed: a.balls, lastSeq, chat: a.chat };
    }
    case 'ball': {
      const b = a.ball;
      if (b.seq <= s.lastSeq) return s; // already seen: ignore duplicates
      let sc = b.innings === s.score.innings ? s.score : zero(b.innings); // new innings resets the score
      sc = { ...sc, runs: sc.runs + b.runs + b.extra_runs, wickets: sc.wickets + (b.is_wicket ? 1 : 0),
        legalBalls: sc.legalBalls + (b.legal ? 1 : 0) };
      return { ...s, score: sc, feed: [...s.feed, b].slice(-60), lastSeq: b.seq };
    }
    case 'chat':
      return s.chat.some((m) => m.id === a.message.id) ? s : { ...s, chat: [...s.chat, a.message].slice(-100) };
    case 'commentary':
      return { ...s, feed: s.feed.map((b) => (b.seq === a.seq ? { ...b, commentary: a.commentary } : b)) };
    default:
      return s;
  }
}

function useLiveMatch() {
  const [state, dispatch] = useReducer(reducer, null); // null means still loading
  const [error, setError] = useState('');
  const [conn, setConn] = useState('connecting');
  const lastSeq = useRef(0);

  const load = useCallback(async () => {
    setError('');
    try {
      const { matches } = await api('/matches');
      const m = matches.find((x) => x.id === MATCH);
      const { balls } = await api(`/matches/${MATCH}/balls?last=30`);
      const { messages } = await api(`/matches/${MATCH}/chat`);
      dispatch({ type: 'init', score: m.score, balls, chat: messages });
    } catch (e) { setError(e.message); }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { lastSeq.current = state?.lastSeq ?? 0; }, [state]);

  const ready = state !== null;
  useEffect(() => {
    if (!ready) return;
    let ws, timer, tries = 0, closed = false;
    const connect = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      // "since" is the last ball we have, so the server replays anything we missed.
      ws = new WebSocket(`${proto}://${location.host}/ws?matchId=${MATCH}&since=${lastSeq.current}`);
      ws.onopen = () => { tries = 0; setConn('live'); };
      ws.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.type === 'ball') dispatch({ type: 'ball', ball: m });
        if (m.type === 'chat') dispatch({ type: 'chat', message: m });
        if (m.type === 'commentary') dispatch({ type: 'commentary', seq: m.seq, commentary: m.commentary });
      };
      ws.onclose = () => {
        if (closed) return;
        setConn('reconnecting');
        timer = setTimeout(connect, Math.min(1000 * 2 ** tries++, 10000)); // back off: 1s, 2s, 4s ... 10s
      };
    };
    connect();
    return () => { closed = true; clearTimeout(timer); ws?.close(); };
  }, [ready]);

  return { state, error, conn, retry: load, dispatch };
}

const chip = (b) => (b.is_wicket ? 'W' : b.extra_type === 'wide' ? 'Wd' : b.extra_type === 'noball' ? 'Nb' : String(b.runs));
const chipClass = (b) => (b.is_wicket ? 'w' : b.extra_type ? 'x' : b.runs === 6 ? 'six' : b.runs === 4 ? 'four' : b.runs === 0 ? 'dot' : 'run');

function Skeleton() {
  return (
    <div aria-busy="true" aria-label="Loading match">
      <div className="card skel tall" /><div className="card skel" /><div className="card skel" />
    </div>
  );
}

function Match({ state }) {
  const { score, feed } = state;
  const latest = feed[feed.length - 1];
  const thisOver = latest ? feed.filter((b) => b.innings === latest.innings && b.over === latest.over) : [];
  const overs = `${Math.floor(score.legalBalls / 6)}.${score.legalBalls % 6}`;
  const rr = score.legalBalls ? ((score.runs * 6) / score.legalBalls).toFixed(2) : '0.00';

  return (
    <>
      <section className="card score" aria-live="polite" aria-label="Scoreboard">
        <p className="muted">Demo Match · India vs Australia · Innings {score.innings}</p>
        <p className="big"><span>{score.runs}</span>/<span>{score.wickets}</span></p>
        <p className="stats"><span><b>{overs}</b> overs</span><span>Run rate <b>{rr}</b></span></p>
        {thisOver.length > 0 && (
          <ul className="chips" aria-label="This over">
            {thisOver.map((b) => <li key={b.seq} className={chipClass(b)}>{chip(b)}</li>)}
          </ul>
        )}
      </section>
      <section className="card">
        <h2>Ball by ball</h2>
        {feed.length === 0 ? (
          <p className="muted empty">No balls yet. The match is about to start.</p>
        ) : (
          <ol className="feed">
            {[...feed].reverse().map((b) => (
              <li key={b.seq}>
                <span className={`chip ${chipClass(b)}`}>{chip(b)}</span>
                <div><small className="muted">Over {b.over + 1}{b.bowler ? ` · ${b.bowler} to ${b.batter}` : ''}</small>
                  <p>{b.commentary || '…'}</p></div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}

export default function Live({ user, onLogout }) {
  const { state, error, conn, retry, dispatch } = useLiveMatch();
  const [tab, setTab] = useState('live');
  const label = conn === 'live' ? 'LIVE' : conn === 'reconnecting' ? 'Reconnecting…' : 'Connecting…';
  return (
    <div className="app">
      <header className="top">
        <div className="brand"><span className="dot" />Krikbuzz <b>Live</b></div>
        <div className="who">
          <span className={`pill ${conn}`} role="status">{label}</span>
          <button className="ghost" onClick={onLogout} aria-label={`Log out ${user.name}`}>Log out</button>
        </div>
      </header>
      <main>
        {error && (
          <div className="card" role="alert">
            <p className="err">Couldn’t load the match: {error}</p>
            <button className="primary" onClick={retry}>Try again</button>
          </div>
        )}
        {!error && !state && <Skeleton />}
        {state && tab === 'live' && <Match state={state} />}
        {state && tab === 'predict' && <Predict user={user} state={state} />}
        {state && tab === 'chat' && <Chat user={user} state={state} dispatch={dispatch} />}
        {tab === 'ask' && <Ask />}
      </main>
      <nav className="tabs" aria-label="Sections">
        {[['live', 'Live'], ['predict', 'Predict'], ['chat', 'Chat'], ['ask', 'Ask']].map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}>{l}</button>
        ))}
      </nav>
    </div>
  );
}
