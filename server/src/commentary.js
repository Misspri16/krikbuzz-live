import { q } from './db.js';
import { hub } from './hub.js';
import { complete } from './llm.js';

let cooldownUntil = 0; // after an LLM rate-limit, use templates for a minute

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
      if (Date.now() < cooldownUntil) throw new Error('cooldown');
      const facts = { over: b.over, batter: b.batter, bowler: b.bowler, runs: b.runs,
        extra: b.extra_type, extra_runs: b.extra_runs, wicket: b.is_wicket };
      text = await complete(
        'You are a cricket commentator. Write ONE lively line, max 20 words, about this delivery. Use only the data given. Never invent names, numbers or events.',
        JSON.stringify(facts), { timeoutMs: 6000 });
      text = text.split('\n')[0].slice(0, 200);
    } catch (e) {
      if (e.status === 429) cooldownUntil = Date.now() + 60000;
    }
    if (!text) text = template(b);
    await q('UPDATE balls SET commentary=$3 WHERE match_id=$1 AND seq=$2', [matchId, b.seq, text]);
    hub.broadcast(matchId, { type: 'commentary', seq: b.seq, commentary: text });
  } catch (e) {
    console.error('commentary error', e.message);
  }
}
