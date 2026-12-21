export const INNINGS_PER_MATCH = 2;
export const OVERS_PER_INNINGS = 5;

const INDIA_BATTERS = [
  'Rohit Sharma',
  'Yashasvi Jaiswal',
  'Virat Kohli',
  'Suryakumar Yadav',
  'Rishabh Pant',
  'Hardik Pandya',
  'Ravindra Jadeja',
  'Axar Patel',
  'Kuldeep Yadav',
  'Jasprit Bumrah',
  'Arshdeep Singh',
];

const AUSTRALIA_BATTERS = [
  'Travis Head',
  'Mitchell Marsh',
  'Glenn Maxwell',
  'Marcus Stoinis',
  'Tim David',
  'Matthew Wade',
  'Josh Inglis',
  'Pat Cummins',
  'Mitchell Starc',
  'Adam Zampa',
  'Josh Hazlewood',
];

const AUSTRALIA_BOWLERS = [
  'Mitchell Starc',
  'Josh Hazlewood',
  'Pat Cummins',
  'Adam Zampa',
  'Glenn Maxwell',
];

const INDIA_BOWLERS = [
  'Jasprit Bumrah',
  'Arshdeep Singh',
  'Hardik Pandya',
  'Kuldeep Yadav',
  'Axar Patel',
];

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWeightedRuns(r) {
  // 0 (35%), 1 (30%), 2 (8%), 3 (2%), 4 (15%), 6 (10%)
  if (r < 0.35) return 0;
  if (r < 0.65) return 1;
  if (r < 0.73) return 2;
  if (r < 0.75) return 3;
  if (r < 0.90) return 4;
  return 6;
}

function simulateInnings(inningsNum, batters, bowlers, rand) {
  const deliveries = [];
  let strikerIdx = 0;
  let nonStrikerIdx = 1;
  let nextBatterIdx = 2;
  let wickets = 0;

  for (let over = 0; over < OVERS_PER_INNINGS; over++) {
    const bowler = bowlers[over % bowlers.length];
    let legalSoFar = 0;

    while (legalSoFar < 6) {
      const extraRoll = rand();
      const striker = batters[strikerIdx];

      if (extraRoll < 0.05) {
        // Wide: 1 run, not a legal ball, no wicket
        deliveries.push({
          innings: inningsNum,
          over,
          ball: legalSoFar + 1,
          runs: 1,
          extra_type: 'wide',
          wicket: false,
          batter: striker,
          bowler,
        });
        continue;
      }

      if (extraRoll < 0.07) {
        // No-ball: 1 + bat runs, not a legal ball, no wicket
        const bat = pickWeightedRuns(rand());
        deliveries.push({
          innings: inningsNum,
          over,
          ball: legalSoFar + 1,
          runs: 1 + bat,
          extra_type: 'noball',
          wicket: false,
          batter: striker,
          bowler,
        });
        if (bat % 2 === 1) {
          [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
        }
        continue;
      }

      // Legal delivery
      legalSoFar += 1;
      const isWicket = wickets < 4 && rand() < 0.09;
      if (isWicket) {
        wickets += 1;
        deliveries.push({
          innings: inningsNum,
          over,
          ball: legalSoFar,
          runs: 0,
          extra_type: null,
          wicket: true,
          batter: striker,
          bowler,
        });
        strikerIdx = nextBatterIdx;
        nextBatterIdx += 1;
      } else {
        const runs = pickWeightedRuns(rand());
        deliveries.push({
          innings: inningsNum,
          over,
          ball: legalSoFar,
          runs,
          extra_type: null,
          wicket: false,
          batter: striker,
          bowler,
        });
        if (runs % 2 === 1) {
          [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
        }
      }
    }

    // Rotate strike at end of over
    [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
  }

  return deliveries;
}

export function buildScript(seed = 42) {
  const rand = mulberry32(seed);
  return [
    ...simulateInnings(1, INDIA_BATTERS, AUSTRALIA_BOWLERS, rand),
    ...simulateInnings(2, AUSTRALIA_BATTERS, INDIA_BOWLERS, rand),
  ];
}
