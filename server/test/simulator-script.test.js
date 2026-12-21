import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildScript } from '../src/simulator-script.js';
import { isLegal } from '../src/scoreboard.js';

describe('simulator-script', () => {
  it('is deterministic for the same seed', () => {
    assert.deepEqual(buildScript(42), buildScript(42));
  });

  it('has 2 innings x 5 overs x 6 legal balls, valid ball numbers, no wickets on extras, and max 4 wickets per innings', () => {
    const balls = buildScript(42);
    assert.ok(balls.length >= 60);

    for (const inningsNum of [1, 2]) {
      const innBalls = balls.filter((b) => b.innings === inningsNum);
      const legalCount = innBalls.filter(isLegal).length;
      assert.equal(legalCount, 30);

      const wickets = innBalls.filter((b) => b.wicket).length;
      assert.ok(wickets <= 4);

      for (let over = 0; over < 5; over++) {
        const overBalls = innBalls.filter((b) => b.over === over);
        assert.equal(overBalls.filter(isLegal).length, 6);
      }
    }

    for (const b of balls) {
      assert.ok(b.ball >= 1 && b.ball <= 6);
      if (!isLegal(b)) {
        assert.equal(b.wicket, false);
      }
      if (b.wicket) {
        assert.equal(b.runs, 0);
      }
    }
  });

  it('produces all three over-total prediction buckets (0-5, 6-10, 11+) across the match', () => {
    const balls = buildScript(42);
    const overTotals = new Map();
    for (const b of balls) {
      const key = `${b.innings}-${b.over}`;
      overTotals.set(key, (overTotals.get(key) || 0) + b.runs);
    }
    const buckets = new Set();
    for (const total of overTotals.values()) {
      if (total <= 5) buckets.add('0-5');
      else if (total <= 10) buckets.add('6-10');
      else buckets.add('11+');
    }
    assert.deepEqual(buckets, new Set(['0-5', '6-10', '11+']));
  });
});
