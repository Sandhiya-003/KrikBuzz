import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  topScorers,
  topBowlers,
  playerBatting,
  playerBowling,
  findPlayer,
  boundaries,
  wicketsFallen,
  lastWicket,
} from '../src/stats.js';

const balls = [
  { innings: 1, over: 0, ball: 1, runs: 4, extra_type: null, wicket: false, batter: 'Virat Kohli', bowler: 'Mitchell Starc' },
  { innings: 1, over: 0, ball: 2, runs: 4, extra_type: 'wide', wicket: false, batter: 'Virat Kohli', bowler: 'Mitchell Starc' },
  { innings: 1, over: 0, ball: 2, runs: 5, extra_type: 'noball', wicket: false, batter: 'Virat Kohli', bowler: 'Mitchell Starc' },
  { innings: 1, over: 0, ball: 2, runs: 0, extra_type: null, wicket: true, batter: 'Virat Kohli', bowler: 'Mitchell Starc' },
  { innings: 1, over: 0, ball: 3, runs: 6, extra_type: null, wicket: false, batter: 'Rohit Sharma', bowler: 'Mitchell Starc' },
  { innings: 1, over: 0, ball: 4, runs: 2, extra_type: null, wicket: false, batter: 'Rohit Sharma', bowler: 'Mitchell Starc' },
  { innings: 1, over: 0, ball: 5, runs: 0, extra_type: null, wicket: false, batter: 'Rohit Sharma', bowler: 'Mitchell Starc' },
  { innings: 1, over: 0, ball: 6, runs: 0, extra_type: null, wicket: false, batter: 'Rohit Sharma', bowler: 'Mitchell Starc' },
  { innings: 1, over: 1, ball: 1, runs: 0, extra_type: null, wicket: false, batter: 'Shubman Gill', bowler: 'Mitchell Starc' },
  { innings: 1, over: 1, ball: 2, runs: 0, extra_type: null, wicket: false, batter: 'Shubman Gill', bowler: 'Mitchell Starc' },
  { innings: 1, over: 1, ball: 3, runs: 0, extra_type: null, wicket: true, batter: 'Shubman Gill', bowler: 'Pat Cummins' },
  { innings: 1, over: 1, ball: 4, runs: 1, extra_type: null, wicket: false, batter: 'Mitchell Marsh', bowler: 'Pat Cummins' },
];

describe('stats', () => {
  it('computes topScorers with noball bat-runs, excludes wides, and sorts ties alphabetically', () => {
    // Virat: 4 + 0(wide) + 4(noball) + 0 = 8; Rohit: 6 + 2 = 8 -> tie!
    const top = topScorers(balls, 1);
    assert.deepEqual(top.players, ['Rohit Sharma', 'Virat Kohli']);
    assert.equal(top.runs, 8);
    assert.equal(topScorers([], 1), null);
  });

  it('computes topBowlers by wickets desc then runsConceded asc, and formats overs excluding wides', () => {
    // Mitchell Starc: 1 wicket, 8 legal balls -> 1.2 overs, runsConceded = 4+4+5+0+6+2+0+0+0+0 = 21
    // Pat Cummins: 1 wicket, 2 legal balls -> 0.2 overs, runsConceded = 1
    const top = topBowlers(balls, 1);
    assert.deepEqual(top.players, ['Pat Cummins']);
    assert.equal(top.wickets, 1);
    assert.equal(top.runsConceded, 1);
    assert.equal(top.overs, '0.2');

    const starc = playerBowling(balls, 'Mitchell Starc');
    assert.equal(starc.overs, '1.2');
    assert.equal(starc.runsConceded, 21);
    assert.equal(topBowlers([], 1), null);
  });

  it('computes playerBatting, findPlayer, boundaries, wicketsFallen, and lastWicket', () => {
    const virat = playerBatting(balls, 'Virat Kohli');
    assert.equal(virat.runs, 8);
    assert.equal(virat.ballsFaced, 3); // 1 wide excluded, 1 noball included

    assert.deepEqual(findPlayer(balls, 'virat kohli'), { status: 'found', name: 'Virat Kohli' });
    assert.deepEqual(findPlayer(balls, 'kohli'), { status: 'found', name: 'Virat Kohli' });
    assert.deepEqual(findPlayer(balls, 'mitchell'), {
      status: 'ambiguous',
      names: ['Mitchell Marsh', 'Mitchell Starc'],
    });
    assert.deepEqual(findPlayer(balls, 'Smith'), { status: 'unknown' });

    // Boundaries: 4 on legal, 4 on noball = 2 fours; 1 six; wide worth 4 does NOT count
    assert.deepEqual(boundaries(balls, 1), { fours: 2, sixes: 1 });
    assert.equal(wicketsFallen(balls, 1), 2);
    assert.deepEqual(lastWicket(balls), {
      batter: 'Shubman Gill',
      bowler: 'Pat Cummins',
      innings: 1,
      overBall: '1.3',
    });
    assert.equal(lastWicket([]), null);
  });
});
