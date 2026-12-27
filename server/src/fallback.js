// Used only when every AI model is unavailable: answers common questions straight from the
// stored match facts (no AI involved, so nothing can be invented). Returns null if it can't answer.
export function fallbackAnswer(question, facts) {
  const q = question.toLowerCase();
  const cur = facts.innings_totals?.[0];
  const bat = facts.batters?.[0];
  const bowl = facts.bowlers?.[0];
  if (/(top|best|highest).*(scor|run)|most runs/.test(q)) {
    return bat ? `${bat.batter} is the top scorer this innings with ${bat.runs} runs.` : 'No runs have been scored this innings yet.';
  }
  if (/(most|top|best).*wicket|wickets.*(most|top)/.test(q)) {
    return bowl && bowl.wickets > 0
      ? `${bowl.bowler} has taken the most wickets this innings (${bowl.wickets}).`
      : 'No wickets have fallen this innings yet.';
  }
  if (/wicket/.test(q) && cur) {
    return `${cur.wickets} wicket${cur.wickets === 1 ? ' has' : 's have'} fallen this innings.`;
  }
  if (/score|runs|total/.test(q) && cur) {
    return `The score is ${cur.runs}/${cur.wickets} after ${Math.floor(cur.legal_balls / 6)}.${cur.legal_balls % 6} overs.`;
  }
  return null;
}
