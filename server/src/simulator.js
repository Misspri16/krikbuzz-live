import { q } from './db.js';
import { hub } from './hub.js';
import { scoreFinishedOvers } from './predictions.js';

const running = new Set();
const INTERVAL = () => Number(process.env.BALL_INTERVAL_MS) || 3000;
const pick = (a) => a[Math.floor(Math.random() * a.length)];

function randomBall() {
  const r = Math.random();
  if (r < 0.05) return { runs: 0, extra_type: 'wide', extra_runs: 1, is_wicket: false, legal: false };
  if (r < 0.08) return { runs: pick([0, 1, 4]), extra_type: 'noball', extra_runs: 1, is_wicket: false, legal: false };
  if (r < 0.14) return { runs: 0, extra_type: null, extra_runs: 0, is_wicket: true, legal: true };
  return { runs: pick([0, 0, 0, 1, 1, 1, 2, 3, 4, 4, 6]), extra_type: null, extra_runs: 0, is_wicket: false, legal: true };
}

// State is read from the DB every tick, so a restart resumes where it stopped.
async function tick(matchId) {
  const { rows } = await q(
    `SELECT innings,
            COUNT(*) FILTER (WHERE legal)::int AS legal,
            COUNT(*) FILTER (WHERE is_wicket)::int AS wk
       FROM balls
      WHERE match_id=$1 AND innings=(SELECT COALESCE(MAX(innings),1) FROM balls WHERE match_id=$1)
      GROUP BY innings`,
    [matchId]
  );
  let { innings = 1, legal = 0, wk = 0 } = rows[0] || {};
  if (legal >= 120 || wk >= 10) { innings += 1; legal = 0; }
  const b = randomBall();
  const over = Math.floor(legal / 6);
  const { rows: out } = await q(
    `INSERT INTO balls(match_id,seq,innings,over,runs,extra_type,extra_runs,is_wicket,legal)
     VALUES($1,(SELECT COALESCE(MAX(seq),0)+1 FROM balls WHERE match_id=$1),$2,$3,$4,$5,$6,$7,$8)
     RETURNING *`,
    [matchId, innings, over, b.runs, b.extra_type, b.extra_runs, b.is_wicket, b.legal]
  );
  hub.broadcast(matchId, { type: 'ball', ...out[0] });
    await scoreFinishedOvers(matchId);
}

export function startSimulator(matchId) {
  if (running.has(matchId)) return false;
  running.add(matchId);
  const loop = async () => {
    try { await tick(matchId); } catch (e) { console.error('simulator error', e.message); }
    setTimeout(loop, INTERVAL());
  };
  loop();
  return true;
}
