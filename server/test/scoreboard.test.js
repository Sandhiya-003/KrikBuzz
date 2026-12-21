import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { batRuns, isLegal, computeScoreboard } from '../src/scoreboard.js';

describe('scoreboard', () => {
  it('computes batRuns and isLegal for normal, wide, and noball deliveries', () => {
    const normal = { runs: 4, extra_type: null, wicket: false };
    assert.equal(isLegal(normal), true);
    assert.equal(batRuns(normal), 4);

    const wide = { runs: 1, extra_type: 'wide', wicket: false };
    assert.equal(isLegal(wide), false);
    assert.equal(batRuns(wide), 0);

    const noball = { runs: 5, extra_type: 'noball', wicket: false };
    assert.equal(isLegal(noball), false);
    assert.equal(batRuns(noball), 4);
  });

  it('formats overs at 0, 5, 6, and 7 legal balls and handles 0 legal balls runRate', () => {
    assert.deepEqual(computeScoreboard([]), { innings: [], current: null, lastBall: null });

    const onlyWide = [{ innings: 1, seq: 1, runs: 1, extra_type: 'wide', wicket: false }];
    const sb0 = computeScoreboard(onlyWide);
    assert.equal(sb0.innings[0].legalBalls, 0);
    assert.equal(sb0.innings[0].overs, '0.0');
    assert.equal(sb0.innings[0].runRate, 0);
    assert.equal(sb0.innings[0].runs, 1);

    const fiveBalls = Array.from({ length: 5 }, (_, i) => ({
      innings: 1,
      seq: i + 1,
      runs: 1,
      extra_type: null,
      wicket: false,
    }));
    const sb5 = computeScoreboard(fiveBalls);
    assert.equal(sb5.innings[0].overs, '0.5');
    assert.equal(sb5.innings[0].runRate, 6);

    const sixBalls = [
      ...fiveBalls,
      { innings: 1, seq: 6, runs: 2, extra_type: null, wicket: false },
    ];
    const sb6 = computeScoreboard(sixBalls);
    assert.equal(sb6.innings[0].overs, '1.0');
    assert.equal(sb6.innings[0].runs, 7);
    assert.equal(sb6.innings[0].runRate, 7);

    const sevenBalls = [
      ...sixBalls,
      { innings: 1, seq: 7, runs: 0, extra_type: null, wicket: true },
    ];
    const sb7 = computeScoreboard(sevenBalls);
    assert.equal(sb7.innings[0].overs, '1.1');
    assert.equal(sb7.innings[0].wickets, 1);
    assert.equal(sb7.innings[0].runRate, 6); // 7 * 6 / 7 = 6
  });

  it('rounds runRate to 2 decimals and tracks current innings and lastBall', () => {
    const balls = [
      { innings: 1, seq: 1, runs: 4, extra_type: null, wicket: false },
      { innings: 1, seq: 2, runs: 1, extra_type: 'wide', wicket: false },
      { innings: 1, seq: 3, runs: 5, extra_type: 'noball', wicket: false },
      { innings: 1, seq: 4, runs: 0, extra_type: null, wicket: true },
      { innings: 2, seq: 5, runs: 6, extra_type: null, wicket: false },
    ];
    const sb = computeScoreboard(balls);
    assert.equal(sb.innings.length, 2);
    assert.equal(sb.innings[0].runs, 10);
    assert.equal(sb.innings[0].legalBalls, 2);
    assert.equal(sb.innings[0].wickets, 1);
    assert.equal(sb.innings[0].runRate, 30);

    // Test fractional runRate rounding: 10 runs in 3 legal balls = 20; 11 runs in 3? let's do 5 runs in 4 balls = 7.5, 5 in 7 balls = 4.29
    const frac = [
      { innings: 1, seq: 1, runs: 2, extra_type: null, wicket: false },
      { innings: 1, seq: 2, runs: 1, extra_type: null, wicket: false },
      { innings: 1, seq: 3, runs: 0, extra_type: null, wicket: false },
      { innings: 1, seq: 4, runs: 1, extra_type: null, wicket: false },
      { innings: 1, seq: 5, runs: 1, extra_type: null, wicket: false },
      { innings: 1, seq: 6, runs: 0, extra_type: null, wicket: false },
      { innings: 1, seq: 7, runs: 0, extra_type: null, wicket: false },
    ];
    assert.equal(computeScoreboard(frac).innings[0].runRate, 4.29);

    assert.equal(sb.current, 2);
    assert.deepEqual(sb.lastBall, balls[balls.length - 1]);
  });
});
