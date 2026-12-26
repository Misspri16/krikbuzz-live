// Pure function: the scoreboard is always computed from stored balls.
export function scoreboard(balls) {
  let runs = 0, wickets = 0, legal = 0;
  for (const b of balls) {
    runs += b.runs + b.extra_runs;
    if (b.is_wicket) wickets++;
    if (b.legal) legal++;
  }
  return {
    runs,
    wickets,
    overs: `${Math.floor(legal / 6)}.${legal % 6}`,
    legalBalls: legal,
    runRate: legal ? Number(((runs * 6) / legal).toFixed(2)) : 0,
  };
}
