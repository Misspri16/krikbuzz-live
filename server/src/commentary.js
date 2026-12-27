import { q } from './db.js';
import { hub } from './hub.js';
import { complete } from './llm.js';

// Free-tier quota is tiny, so AI lines are rationed: about 5 a minute, with room kept for key moments.
const BUDGET = Number(process.env.COMMENTARY_PER_MIN) || 3;
const DAILY = Number(process.env.COMMENTARY_PER_DAY) || 150;
let day = new Date().toDateString();
let dayCount = 0;
const used = [];
function takeBudget(b) {
  const now = Date.now();
  const today = new Date().toDateString();
  if (today !== day) { day = today; dayCount = 0; }
  if (dayCount >= DAILY) return false;
  while (used.length && now - used[0] > 60000) used.shift();
  const key = b.is_wicket || b.runs >= 4;
  if (used.length >= (key ? BUDGET : BUDGET - 2)) return false;
  used.push(now);
  dayCount++;
  return true;
}

function template(b) {
  if (b.is_wicket) return `WICKET! ${b.bowler} removes ${b.batter}.`;
  if (b.extra_type === 'wide') return `Wide from ${b.bowler}, one extra.`;
  if (b.extra_type === 'noball') return `No-ball from ${b.bowler}, free hit energy.`;
  if (b.runs === 6) return `SIX! ${b.batter} sends it over the rope.`;
  if (b.runs === 4) return `FOUR! ${b.batter} finds the gap.`;
  if (b.runs === 0) return `Dot ball. ${b.bowler} keeps ${b.batter} quiet.`;
  return `${b.batter} takes ${b.runs} off ${b.bowler}.`;
}

// Runs in the background after the ball is already saved and broadcast. Never throws.
export async function commentate(matchId, b) {
  try {
    let text;
    try {
      if (hub.count(matchId) === 0 || !takeBudget(b)) throw new Error('skip AI'); // protect the free-tier quota
      const facts = { over: b.over, batter: b.batter, bowler: b.bowler, runs: b.runs,
        extra: b.extra_type, extra_runs: b.extra_runs, wicket: b.is_wicket };
      text = await complete(
        'You are a cricket commentator. Write ONE lively line, max 20 words, about this delivery. Use only the data given. Never invent names, numbers or events.',
        JSON.stringify(facts), { timeoutMs: 6000, maxTokens: 400, reverse: true });
      text = text.split('\n')[0].slice(0, 200);
    } catch { /* fall back to the template below */ }
    if (!text) text = template(b);
    await q('UPDATE balls SET commentary=$3 WHERE match_id=$1 AND seq=$2', [matchId, b.seq, text]);
    hub.broadcast(matchId, { type: 'commentary', seq: b.seq, commentary: text });
  } catch (e) {
    console.error('commentary error', e.message);
  }
}
