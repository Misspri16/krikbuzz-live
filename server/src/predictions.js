import { Router } from 'express';
import { q } from './db.js';
import { requireAuth } from './auth.js';

const BUCKETS = ['0-5', '6-10', '11+'];
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

export const bucketOf = (runs) => (runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+');

// 10 points for the right bucket, 3 for the neighbouring one, 0 otherwise.
export function pointsFor(predicted, actualRuns) {
  const gap = Math.abs(BUCKETS.indexOf(predicted) - BUCKETS.indexOf(bucketOf(actualRuns)));
  return gap === 0 ? 10 : gap === 1 ? 3 : 0;
}

export const predictionsRouter = Router({ mergeParams: true });

predictionsRouter.post('/predictions', requireAuth, wrap(async (req, res) => {
  const matchId = req.params.id;
  const { innings, over, bucket } = req.body || {};
  if (!BUCKETS.includes(bucket) || !Number.isInteger(innings) || !Number.isInteger(over) || over < 0) {
    return res.status(400).json({ error: 'innings, over and bucket (0-5, 6-10, 11+) are required' });
  }

  const { rows: [cur] } = await q(
    'SELECT COALESCE(MAX(innings),1)::int AS innings FROM balls WHERE match_id=$1', [matchId]);
  const { rows: [last] } = await q(
    'SELECT COALESCE(MAX(over),0)::int AS over FROM balls WHERE match_id=$1 AND innings=$2',
    [matchId, cur.innings]);
  if (innings !== cur.innings) return res.status(409).json({ error: 'innings is not the current one' });
  if (over > last.over + 1) return res.status(400).json({ error: 'you can only predict the next over' });

  try {
    // The NOT EXISTS check makes "is this over still unstarted?" and the insert one atomic step.
    const { rows } = await q(
      `INSERT INTO predictions(user_id, match_id, innings, over, bucket)
       SELECT $1, $2, $3, $4, $5
        WHERE NOT EXISTS (SELECT 1 FROM balls WHERE match_id=$2 AND innings=$3 AND over=$4)
       RETURNING id, match_id, innings, over, bucket`,
      [req.user.id, matchId, innings, over, bucket]);
    if (!rows[0]) return res.status(409).json({ error: 'this over has started, predictions are locked' });
    res.status(201).json({ prediction: rows[0] });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'you already predicted this over' });
    if (e.code === '23503') return res.status(404).json({ error: 'match not found' });
    throw e;
  }
}));

predictionsRouter.get('/leaderboard', wrap(async (req, res) => {
  const { rows } = await q(
    `SELECT u.id AS user_id, u.name, COALESCE(SUM(p.points),0)::int AS points, COUNT(p.id)::int AS predictions
       FROM predictions p JOIN users u ON u.id = p.user_id
      WHERE p.match_id=$1
      GROUP BY u.id, u.name
      ORDER BY points DESC, u.name
      LIMIT 50`,
    [req.params.id]);
  res.json({ leaderboard: rows });
}));

// Called after every ball: scores predictions whose over has finished.
export async function scoreFinishedOvers(matchId) {
  const { rows } = await q(
    `SELECT p.id, p.bucket,
            (SELECT COALESCE(SUM(b.runs + b.extra_runs),0)::int FROM balls b
              WHERE b.match_id=p.match_id AND b.innings=p.innings AND b.over=p.over) AS runs
       FROM predictions p
      WHERE p.match_id=$1 AND NOT p.scored
        AND EXISTS (SELECT 1 FROM balls b WHERE b.match_id=p.match_id AND b.innings=p.innings AND b.over=p.over)
        AND (
          (SELECT COUNT(*) FROM balls b WHERE b.match_id=p.match_id AND b.innings=p.innings AND b.over=p.over AND b.legal) >= 6
          OR EXISTS (SELECT 1 FROM balls b WHERE b.match_id=p.match_id
                      AND (b.innings > p.innings OR (b.innings=p.innings AND b.over > p.over)))
        )`,
    [matchId]);
  for (const r of rows) {
    await q('UPDATE predictions SET points=$2, scored=true WHERE id=$1 AND NOT scored',
      [r.id, pointsFor(r.bucket, r.runs)]);
  }
}