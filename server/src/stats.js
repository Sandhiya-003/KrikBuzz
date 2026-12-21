import { batRuns, computeScoreboard, formatOvers, isLegal } from './scoreboard.js';

function filterInnings(balls, innings) {
  if (!balls || balls.length === 0) return [];
  return innings ? balls.filter((b) => b.innings === innings) : balls;
}

export function topScorers(balls, innings = null) {
  const list = filterInnings(balls, innings);
  if (list.length === 0) return null;

  const byBatter = new Map();
  for (const b of list) {
    let entry = byBatter.get(b.batter);
    if (!entry) {
      entry = { runs: 0, ballsFaced: 0 };
      byBatter.set(b.batter, entry);
    }
    entry.runs += batRuns(b);
    if (b.extra_type !== 'wide') {
      entry.ballsFaced += 1;
    }
  }

  let maxRuns = -1;
  for (const entry of byBatter.values()) {
    if (entry.runs > maxRuns) maxRuns = entry.runs;
  }

  const players = [];
  for (const [name, entry] of byBatter.entries()) {
    if (entry.runs === maxRuns) players.push(name);
  }
  players.sort((a, b) => a.localeCompare(b));

  return {
    runs: maxRuns,
    ballsFaced: byBatter.get(players[0]).ballsFaced,
    players,
  };
}

export function topBowlers(balls, innings = null) {
  const list = filterInnings(balls, innings);
  if (list.length === 0) return null;

  const byBowler = new Map();
  for (const b of list) {
    let entry = byBowler.get(b.bowler);
    if (!entry) {
      entry = { wickets: 0, runsConceded: 0, legalBalls: 0 };
      byBowler.set(b.bowler, entry);
    }
    if (b.wicket) entry.wickets += 1;
    entry.runsConceded += b.runs;
    if (isLegal(b)) entry.legalBalls += 1;
  }

  const ranked = Array.from(byBowler.entries()).sort((a, b) => {
    if (b[1].wickets !== a[1].wickets) return b[1].wickets - a[1].wickets;
    return a[1].runsConceded - b[1].runsConceded;
  });

  const best = ranked[0][1];
  const players = ranked
    .filter(([, s]) => s.wickets === best.wickets && s.runsConceded === best.runsConceded)
    .map(([name]) => name)
    .sort((a, b) => a.localeCompare(b));

  return {
    wickets: best.wickets,
    runsConceded: best.runsConceded,
    overs: formatOvers(best.legalBalls),
    players,
  };
}

export function playerBatting(balls, name) {
  if (!balls || balls.length === 0) return null;
  let runs = 0;
  let ballsFaced = 0;
  let seen = false;

  for (const b of balls) {
    if (b.batter === name) {
      seen = true;
      runs += batRuns(b);
      if (b.extra_type !== 'wide') ballsFaced += 1;
    }
  }
  return seen ? { name, runs, ballsFaced } : null;
}

export function playerBowling(balls, name) {
  if (!balls || balls.length === 0) return null;
  let wickets = 0;
  let runsConceded = 0;
  let legalBalls = 0;
  let seen = false;

  for (const b of balls) {
    if (b.bowler === name) {
      seen = true;
      if (b.wicket) wickets += 1;
      runsConceded += b.runs;
      if (isLegal(b)) legalBalls += 1;
    }
  }
  return seen
    ? { name, wickets, runsConceded, overs: formatOvers(legalBalls) }
    : null;
}

export function findPlayer(balls, query) {
  if (!balls || balls.length === 0 || typeof query !== 'string') {
    return { status: 'unknown' };
  }
  const q = query.trim().toLowerCase();
  if (!q) return { status: 'unknown' };

  const names = new Set();
  for (const b of balls) {
    names.add(b.batter);
    names.add(b.bowler);
  }

  for (const name of names) {
    if (name.toLowerCase() === q) {
      return { status: 'found', name };
    }
  }

  const matches = [];
  for (const name of names) {
    const parts = name.toLowerCase().split(/\s+/);
    if (parts.includes(q)) {
      matches.push(name);
    }
  }

  if (matches.length === 1) return { status: 'found', name: matches[0] };
  if (matches.length > 1) {
    matches.sort((a, b) => a.localeCompare(b));
    return { status: 'ambiguous', names: matches };
  }
  return { status: 'unknown' };
}

export function boundaries(balls, innings = null) {
  const list = filterInnings(balls, innings);
  let fours = 0;
  let sixes = 0;
  for (const b of list) {
    if (b.extra_type === 'wide') continue;
    const bat = batRuns(b);
    if (bat === 4) fours += 1;
    else if (bat === 6) sixes += 1;
  }
  return { fours, sixes };
}

export function wicketsFallen(balls, innings = null) {
  const list = filterInnings(balls, innings);
  let count = 0;
  for (const b of list) {
    if (b.wicket) count += 1;
  }
  return count;
}

export function lastWicket(balls) {
  if (!balls || balls.length === 0) return null;
  for (let i = balls.length - 1; i >= 0; i--) {
    const b = balls[i];
    if (b.wicket) {
      return {
        batter: b.batter,
        bowler: b.bowler,
        innings: b.innings,
        overBall: `${b.over}.${b.ball}`,
      };
    }
  }
  return null;
}

export function inningsSummary(balls, innings) {
  const sb = computeScoreboard(balls);
  return sb.innings.find((i) => i.innings === innings) || null;
}

export function currentInnings(balls) {
  if (!balls || balls.length === 0) return null;
  return balls[balls.length - 1].innings;
}

export function battingTeam(match, innings) {
  if (innings === 1) return match?.team_a || match?.teamA || 'India';
  return match?.team_b || match?.teamB || 'Australia';
}
