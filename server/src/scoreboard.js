export function isLegal(ball) {
  return ball.extra_type !== 'wide' && ball.extra_type !== 'noball';
}

export function batRuns(ball) {
  if (ball.extra_type === 'wide') return 0;
  if (ball.extra_type === 'noball') return ball.runs - 1;
  return ball.runs;
}

export function formatOvers(legalBalls) {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

export function computeScoreboard(balls) {
  if (!balls || balls.length === 0) {
    return { innings: [], current: null, lastBall: null };
  }

  const byInnings = new Map();

  for (const b of balls) {
    let entry = byInnings.get(b.innings);
    if (!entry) {
      entry = { innings: b.innings, runs: 0, wickets: 0, legalBalls: 0 };
      byInnings.set(b.innings, entry);
    }
    entry.runs += b.runs;
    if (b.wicket) entry.wickets += 1;
    if (isLegal(b)) entry.legalBalls += 1;
  }

  const innings = Array.from(byInnings.values())
    .sort((a, b) => a.innings - b.innings)
    .map((entry) => ({
      ...entry,
      overs: formatOvers(entry.legalBalls),
      runRate: entry.legalBalls === 0 ? 0 : Number(((entry.runs * 6) / entry.legalBalls).toFixed(2)),
    }));

  const lastBall = balls[balls.length - 1];
  return {
    innings,
    current: lastBall.innings,
    lastBall,
  };
}

export function buildSnapshot(matchId, balls) {
  if (!balls || balls.length === 0) {
    return { matchId, cycle: 1, lastSeq: 0, balls: [] };
  }
  const last = balls[balls.length - 1];
  return {
    matchId,
    cycle: last.cycle,
    lastSeq: last.seq,
    balls,
  };
}
