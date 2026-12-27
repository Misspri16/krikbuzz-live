import { Router } from 'express';
import { q } from './db.js';
import { complete } from './llm.js';
import { limiter } from './ratelimit.js';
import { fallbackAnswer } from './fallback.js';

const allow = limiter(10, 60000);
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

// Every fact the AI may use comes from these queries on stored balls.
async function gatherFacts(matchId) {
  const { rows: [m] } = await q('SELECT name FROM matches WHERE id=$1', [matchId]);
  if (!m) return null;
  const { rows: [c] } = await q('SELECT COALESCE(MAX(innings),1)::int AS n FROM balls WHERE match_id=$1', [matchId]);
  const inn = c.n;
  const { rows: innings } = await q(
    `SELECT innings, SUM(runs+extra_runs)::int AS runs, COUNT(*) FILTER (WHERE is_wicket)::int AS wickets,
            COUNT(*) FILTER (WHERE legal)::int AS legal_balls
       FROM balls WHERE match_id=$1 GROUP BY innings ORDER BY innings DESC LIMIT 2`, [matchId]);
  const { rows: batters } = await q(
    `SELECT batter, SUM(runs)::int AS runs, COUNT(*) FILTER (WHERE legal)::int AS balls,
            COUNT(*) FILTER (WHERE runs=4)::int AS fours, COUNT(*) FILTER (WHERE runs=6)::int AS sixes
       FROM balls WHERE match_id=$1 AND innings=$2 AND batter IS NOT NULL
      GROUP BY batter ORDER BY runs DESC LIMIT 8`, [matchId, inn]);
  const { rows: bowlers } = await q(
    `SELECT bowler, COUNT(*) FILTER (WHERE is_wicket)::int AS wickets, SUM(runs+extra_runs)::int AS runs_conceded
       FROM balls WHERE match_id=$1 AND innings=$2 AND bowler IS NOT NULL
      GROUP BY bowler ORDER BY wickets DESC, runs_conceded LIMIT 8`, [matchId, inn]);
  return { match: m.name, current_innings: inn, innings_totals: innings,
    scope_note: 'batters and bowlers cover the current innings only', batters, bowlers };
}

export const askRouter = Router({ mergeParams: true });

askRouter.post('/ask', wrap(async (req, res) => {
  if (!allow(req.ip)) return res.status(429).json({ error: 'too many questions, try again in a minute' });
  const question = String(req.body?.question ?? '').trim();
  if (!question || question.length > 300) return res.status(400).json({ error: 'question required, max 300 characters' });
  const facts = await gatherFacts(req.params.id);
  if (!facts) return res.status(404).json({ error: 'match not found' });
  try {
    const answer = await complete(
      'You answer questions about a cricket match using ONLY the JSON facts provided. Never invent numbers, names or events. If the facts do not contain the answer, reply exactly: I do not have that data. Keep answers to one or two sentences.',
      `FACTS:\n${JSON.stringify(facts)}\n\nQUESTION: ${question}`);
    res.json({ answer: answer || 'I do not have that data.' });
  } catch (e) {
    console.error('ask error', e.message);
    const fb = fallbackAnswer(question, facts); // grounded answer straight from the stored facts
    if (fb) return res.json({ answer: fb });
    res.status(503).json({ error: 'AI is unavailable right now' });
  }
}));
