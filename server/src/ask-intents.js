import {
  battingTeam,
  boundaries,
  currentInnings,
  findPlayer,
  inningsSummary,
  lastWicket,
  playerBatting,
  playerBowling,
  topBowlers,
  topScorers,
  wicketsFallen,
} from './stats.js';

export const INTENTS = [
  'current_score',
  'run_rate',
  'wickets',
  'top_scorer',
  'top_bowler',
  'player_runs',
  'player_wickets',
  'boundaries',
  'last_wicket',
  'unsupported',
];

export const REFUSAL = 'I cannot answer that from the match data.';

const PLAYER_RE = /^[A-Za-z .-]{1,40}$/;

export function normalizeClassification(raw) {
  if (!raw || typeof raw !== 'object') {
    return { intent: 'unsupported', innings: null, player: null };
  }

  let intent = INTENTS.includes(raw.intent) ? raw.intent : 'unsupported';
  const innings = raw.innings === 1 || raw.innings === 2 ? raw.innings : null;

  let player = null;
  if (typeof raw.player === 'string') {
    const trimmed = raw.player.trim();
    if (trimmed.length >= 1 && trimmed.length <= 40 && PLAYER_RE.test(trimmed)) {
      player = trimmed;
    }
  }

  if ((intent === 'player_runs' || intent === 'player_wickets') && !player) {
    intent = 'unsupported';
  }

  return { intent, innings, player };
}

export function collectNumbers(facts) {
  const set = new Set();
  function walk(val) {
    if (val === null || val === undefined) return;
    if (typeof val === 'number' && Number.isFinite(val)) {
      set.add(String(val));
      set.add(val.toFixed(2));
      for (const part of String(val).split('.')) set.add(part);
      return;
    }
    if (typeof val === 'string') {
      const matches = val.match(/\d+(?:\.\d+)?/g);
      if (matches) {
        for (const m of matches) {
          set.add(m);
          for (const part of m.split('.')) set.add(part);
        }
      }
      return;
    }
    if (Array.isArray(val)) {
      for (const item of val) walk(item);
      return;
    }
    if (typeof val === 'object') {
      for (const v of Object.values(val)) walk(v);
    }
  }
  walk(facts);
  return set;
}

export function assertGrounded(answer, facts) {
  if (typeof answer !== 'string') return false;
  const nums = answer.match(/\d+(?:\.\d+)?/g);
  if (!nums) return true;
  const allowed = collectNumbers(facts);
  return nums.every((n) => allowed.has(n));
}

export function runIntent({ intent, innings, player }, { match, balls }) {
  if (intent === 'unsupported') {
    return { facts: {}, answer: REFUSAL };
  }

  if (!balls || balls.length === 0) {
    return {
      facts: {},
      answer: "The match hasn't started yet.",
    };
  }

  const curInn = currentInnings(balls);
  const curSummary = inningsSummary(balls, curInn);
  const asOf = `(after ${curSummary.overs} overs of innings ${curInn})`;

  if (innings !== null && !inningsSummary(balls, innings)) {
    const team = battingTeam(match, innings);
    return {
      facts: { asOfOvers: curSummary.overs, asOfInnings: curInn },
      answer: `${team} haven't batted yet ${asOf}.`,
    };
  }

  const baseFacts = {
    asOfOvers: curSummary.overs,
    asOfInnings: curInn,
  };

  switch (intent) {
    case 'current_score': {
      const targetInn = innings ?? curInn;
      const sum = inningsSummary(balls, targetInn);
      const team = battingTeam(match, targetInn);
      const rrStr = sum.runRate.toFixed(2);
      const facts = { ...baseFacts, innings: targetInn, runs: sum.runs, wickets: sum.wickets, overs: sum.overs, runRate: rrStr };

      let extra = '';
      if (innings === null && curInn === 2) {
        const first = inningsSummary(balls, 1);
        const firstTeam = battingTeam(match, 1);
        facts.firstRuns = first.runs;
        facts.firstWickets = first.wickets;
        facts.firstOvers = first.overs;
        extra = ` ${firstTeam} made ${first.runs}/${first.wickets} (${first.overs}).`;
      }
      return {
        facts,
        answer: `${team} are ${sum.runs}/${sum.wickets} after ${sum.overs} overs (run rate ${rrStr}).${extra} ${asOf}`,
      };
    }

    case 'run_rate': {
      const targetInn = innings ?? curInn;
      const sum = inningsSummary(balls, targetInn);
      const team = battingTeam(match, targetInn);
      const rrStr = sum.runRate.toFixed(2);
      const facts = { ...baseFacts, innings: targetInn, runRate: rrStr, overs: sum.overs };
      return {
        facts,
        answer: `${team}'s run rate is ${rrStr} in innings ${targetInn} ${asOf}.`,
      };
    }

    case 'wickets': {
      const targetInn = innings ?? curInn;
      const w = wicketsFallen(balls, targetInn);
      const team = battingTeam(match, targetInn);
      const facts = { ...baseFacts, innings: targetInn, wickets: w };
      return {
        facts,
        answer: `${team} have lost ${w} ${w === 1 ? 'wicket' : 'wickets'} in innings ${targetInn} ${asOf}.`,
      };
    }

    case 'top_scorer': {
      const top = topScorers(balls, innings);
      if (!top) return { facts: baseFacts, answer: `No batting data yet ${asOf}.` };
      const facts = { ...baseFacts, runs: top.runs, ballsFaced: top.ballsFaced };
      if (top.players.length === 1) {
        return {
          facts,
          answer: `${top.players[0]} is the top scorer with ${top.runs} runs off ${top.ballsFaced} balls ${asOf}.`,
        };
      }
      return {
        facts,
        answer: `${top.players.join(' and ')} are tied as top scorers with ${top.runs} runs each ${asOf}.`,
      };
    }

    case 'top_bowler': {
      const top = topBowlers(balls, innings);
      if (!top) return { facts: baseFacts, answer: `No bowling data yet ${asOf}.` };
      const facts = { ...baseFacts, wickets: top.wickets, runsConceded: top.runsConceded, overs: top.overs };
      if (top.players.length === 1) {
        return {
          facts,
          answer: `${top.players[0]} is the top bowler with ${top.wickets} ${top.wickets === 1 ? 'wicket' : 'wickets'} for ${top.runsConceded} runs (${top.overs} overs) ${asOf}.`,
        };
      }
      return {
        facts,
        answer: `${top.players.join(' and ')} are tied as top bowlers with ${top.wickets} ${top.wickets === 1 ? 'wicket' : 'wickets'} for ${top.runsConceded} runs ${asOf}.`,
      };
    }

    case 'boundaries': {
      const b = boundaries(balls, innings);
      const facts = { ...baseFacts, fours: b.fours, sixes: b.sixes };
      return {
        facts,
        answer: `There have been ${b.fours} fours and ${b.sixes} sixes ${asOf}.`,
      };
    }

    case 'last_wicket': {
      const lw = lastWicket(balls);
      if (!lw) {
        return { facts: baseFacts, answer: `No wickets have fallen yet ${asOf}.` };
      }
      const facts = { ...baseFacts, lwInnings: lw.innings, overBall: lw.overBall };
      return {
        facts,
        answer: `The last wicket was ${lw.batter}, dismissed by ${lw.bowler} at ${lw.overBall} in innings ${lw.innings} ${asOf}.`,
      };
    }

    case 'player_runs': {
      const found = findPlayer(balls, player);
      if (found.status === 'unknown') {
        return { facts: baseFacts, answer: `I can't find a player called ${player} in this match ${asOf}.` };
      }
      if (found.status === 'ambiguous') {
        return { facts: baseFacts, answer: `That name matches more than one player: ${found.names.join(', ')} ${asOf}.` };
      }
      const bat = playerBatting(balls, found.name);
      if (!bat) {
        return { facts: baseFacts, answer: `${found.name} hasn't batted yet ${asOf}.` };
      }
      const facts = { ...baseFacts, runs: bat.runs, ballsFaced: bat.ballsFaced };
      return {
        facts,
        answer: `${bat.name} has scored ${bat.runs} runs off ${bat.ballsFaced} balls ${asOf}.`,
      };
    }

    case 'player_wickets': {
      const found = findPlayer(balls, player);
      if (found.status === 'unknown') {
        return { facts: baseFacts, answer: `I can't find a player called ${player} in this match ${asOf}.` };
      }
      if (found.status === 'ambiguous') {
        return { facts: baseFacts, answer: `That name matches more than one player: ${found.names.join(', ')} ${asOf}.` };
      }
      const bowl = playerBowling(balls, found.name);
      if (!bowl) {
        return { facts: baseFacts, answer: `${found.name} hasn't bowled yet ${asOf}.` };
      }
      const facts = { ...baseFacts, wickets: bowl.wickets, runsConceded: bowl.runsConceded, overs: bowl.overs };
      return {
        facts,
        answer: `${bowl.name} has taken ${bowl.wickets} ${bowl.wickets === 1 ? 'wicket' : 'wickets'} for ${bowl.runsConceded} runs in ${bowl.overs} overs ${asOf}.`,
      };
    }

    default:
      return { facts: {}, answer: REFUSAL };
  }
}
