import { isLegal } from './scoreboard.js';
import { INNINGS_PER_MATCH, OVERS_PER_INNINGS } from './simulator-script.js';

export const BUCKETS = ['0-5', '6-10', '11+'];

export function isValidBucket(x) {
  return typeof x === 'string' && BUCKETS.includes(x);
}

export function overRuns(balls) {
  let total = 0;
  for (const b of balls) {
    total += b.runs;
  }
  return total;
}

export function isOverComplete(balls) {
  let legal = 0;
  for (const b of balls) {
    if (isLegal(b)) legal += 1;
  }
  return legal >= 6;
}

export function bucketOf(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scoreBucket(predicted, actualRuns) {
  const actual = bucketOf(actualRuns);
  const pIdx = BUCKETS.indexOf(predicted);
  const aIdx = BUCKETS.indexOf(actual);
  if (pIdx === -1) return 0;
  const diff = Math.abs(pIdx - aIdx);
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

export function openTarget(lastBall) {
  if (!lastBall) {
    return { cycle: 1, innings: 1, over: 0 };
  }
  if (lastBall.over < OVERS_PER_INNINGS - 1) {
    return { cycle: lastBall.cycle, innings: lastBall.innings, over: lastBall.over + 1 };
  }
  if (lastBall.innings < INNINGS_PER_MATCH) {
    return { cycle: lastBall.cycle, innings: lastBall.innings + 1, over: 0 };
  }
  return { cycle: lastBall.cycle + 1, innings: 1, over: 0 };
}

export function compareOver(a, b) {
  if (a.cycle !== b.cycle) return a.cycle - b.cycle;
  if (a.innings !== b.innings) return a.innings - b.innings;
  return a.over - b.over;
}
