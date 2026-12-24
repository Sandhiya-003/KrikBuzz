import { batRuns, computeScoreboard, formatOvers, isLegal } from './scoreboard.js';

// keep in sync with server/src/simulator-script.js
export const OVERS_PER_INNINGS = 5;

export const PLAYER_PHOTO_SLUGS = new Set([
  'adam-zampa',
  'arshdeep-singh',
  'axar-patel',
  'glenn-maxwell',
  'hardik-pandya',
  'jasprit-bumrah',
  'josh-hazlewood',
  'josh-inglis',
  'kuldeep-yadav',
  'marcus-stoinis',
  'matthew-wade',
  'mitchell-marsh',
  'mitchell-starc',
  'pat-cummins',
  'ravindra-jadeja',
  'rishabh-pant',
  'rohit-sharma',
  'suryakumar-yadav',
  'travis-head',
  'virat-kohli',
  'yashasvi-jaiswal',
]);

export function playerSlug(name) {
  if (typeof name !== 'string') return '';
  return name
    .toLowerCase()
    .replace(/[^a-z]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function playerPhotoUrl(name) {
  const slug = playerSlug(name);
  if (!slug || !PLAYER_PHOTO_SLUGS.has(slug)) return null;
  return `/players/${slug}.jpg`;
}

export function playerInitials(name) {
  const slug = playerSlug(name);
  if (!slug) return '';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function battingState(balls, match) {
  const teamA = match?.teamA || 'India';
  const teamB = match?.teamB || 'Australia';

  if (!balls || balls.length === 0) {
    return { innings: 1, battingTeam: teamA, bowlingTeam: teamB, phase: 'not_started' };
  }

  const innings = balls[balls.length - 1].innings;
  if (innings === 1) {
    return { innings: 1, battingTeam: teamA, bowlingTeam: teamB, phase: 'innings1' };
  }

  const inn2 = balls.filter((b) => b.innings === 2);
  const legal2 = inn2.filter(isLegal).length;
  const wickets2 = inn2.filter((b) => b.wicket).length;
  const finished = legal2 >= OVERS_PER_INNINGS * 6 || wickets2 >= 10;

  return {
    innings: 2,
    battingTeam: teamB,
    bowlingTeam: teamA,
    phase: finished ? 'finished' : 'innings2',
  };
}

export function batterCard(balls, innings, name, isStriker = false) {
  if (!name) return null;
  let runs = 0;
  let ballsFaced = 0;
  let fours = 0;
  let sixes = 0;

  for (const b of balls || []) {
    if (b.innings !== innings || b.batter !== name) continue;
    if (b.extra_type === 'wide') continue;
    const br = batRuns(b);
    runs += br;
    ballsFaced += 1;
    if (br === 4) fours += 1;
    else if (br === 6) sixes += 1;
  }

  const strikeRate = ballsFaced === 0 ? 0 : Number(((runs * 100) / ballsFaced).toFixed(1));
  return { name, runs, ballsFaced, fours, sixes, strikeRate, isStriker };
}

export function currentBatters(balls) {
  if (!balls || balls.length === 0) {
    return { striker: null, nonStriker: null };
  }

  const innings = balls[balls.length - 1].innings;
  const innBalls = balls.filter((b) => b.innings === innings);
  if (innBalls.length === 0) {
    return { striker: null, nonStriker: null };
  }

  const last = innBalls[innBalls.length - 1];
  if (last.wicket) {
    return { striker: last.batter, nonStriker: null };
  }

  const striker = last.batter;
  const dismissed = new Set();
  for (const b of innBalls) {
    if (b.wicket) dismissed.add(b.batter);
  }

  let nonStriker = null;
  for (let i = innBalls.length - 2; i >= 0; i--) {
    const candidate = innBalls[i].batter;
    if (candidate !== striker && !dismissed.has(candidate)) {
      nonStriker = candidate;
      break;
    }
  }

  return { striker, nonStriker };
}

export function bowlerCard(balls, innings, name) {
  if (!name) return null;
  let legalBalls = 0;
  let runsConceded = 0;
  let wickets = 0;

  for (const b of balls || []) {
    if (b.innings !== innings || b.bowler !== name) continue;
    runsConceded += b.runs;
    if (b.wicket) wickets += 1;
    if (isLegal(b)) legalBalls += 1;
  }

  const economy = legalBalls === 0 ? 0 : Number(((runsConceded * 6) / legalBalls).toFixed(2));
  return {
    name,
    overs: formatOvers(legalBalls),
    runsConceded,
    wickets,
    economy,
  };
}

export function partnership(balls, innings) {
  const innBalls = (balls || []).filter((b) => b.innings === innings);
  let runs = 0;
  let legalBalls = 0;

  for (let i = innBalls.length - 1; i >= 0; i--) {
    const b = innBalls[i];
    if (b.wicket) break;
    runs += b.runs;
    if (isLegal(b)) legalBalls += 1;
  }

  return { runs, balls: legalBalls };
}

export function requiredRate(balls) {
  const sb = computeScoreboard(balls || []);
  if (sb.current !== 2) return null;

  const inn1 = sb.innings.find((i) => i.innings === 1);
  const inn2 = sb.innings.find((i) => i.innings === 2);
  if (!inn1 || !inn2) return null;

  const target = inn1.runs + 1;
  const need = Math.max(0, target - inn2.runs);
  const ballsLeft = Math.max(0, OVERS_PER_INNINGS * 6 - inn2.legalBalls);
  const rrr = ballsLeft > 0 ? Number(((need * 6) / ballsLeft).toFixed(2)) : 0;

  return { target, need, ballsLeft, requiredRate: rrr };
}

export function matchResultText(balls, match) {
  const sb = computeScoreboard(balls || []);
  const inn1 = sb.innings.find((i) => i.innings === 1);
  const inn2 = sb.innings.find((i) => i.innings === 2);
  if (!inn1 || !inn2) return '';

  const teamA = match?.teamA || 'India';
  const teamB = match?.teamB || 'Australia';

  if (inn2.runs > inn1.runs) {
    const wLeft = Math.max(0, 10 - inn2.wickets);
    return `${teamB} won by ${wLeft} ${wLeft === 1 ? 'wicket' : 'wickets'}`;
  }
  if (inn1.runs > inn2.runs) {
    const margin = inn1.runs - inn2.runs;
    return `${teamA} won by ${margin} ${margin === 1 ? 'run' : 'runs'}`;
  }
  return 'Match tied';
}

export function recentOvers(balls, innings, count = 3) {
  const innBalls = (balls || []).filter((b) => b.innings === innings);
  const byOver = new Map();

  for (const b of innBalls) {
    let entry = byOver.get(b.over);
    if (!entry) {
      entry = { over: b.over, runs: 0, legalBalls: 0 };
      byOver.set(b.over, entry);
    }
    entry.runs += b.runs;
    if (isLegal(b)) entry.legalBalls += 1;
  }

  return Array.from(byOver.values())
    .filter((o) => o.legalBalls >= 6)
    .sort((a, b) => a.over - b.over)
    .slice(-count)
    .map(({ over, runs }) => ({ over: over + 1, runs }));
}

export function topScorerSummary(balls) {
  if (!balls || balls.length === 0) return null;
  const map = new Map();
  for (const b of balls) {
    if (b.extra_type === 'wide') continue;
    map.set(b.batter, (map.get(b.batter) || 0) + batRuns(b));
  }
  let bestName = null;
  let bestRuns = -1;
  for (const [name, runs] of map.entries()) {
    if (runs > bestRuns) {
      bestName = name;
      bestRuns = runs;
    }
  }
  return bestName ? { name: bestName, runs: bestRuns } : null;
}
