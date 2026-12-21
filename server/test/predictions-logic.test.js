import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUCKETS,
  bucketOf,
  scoreBucket,
  openTarget,
  compareOver,
  isOverComplete,
  overRuns,
  isValidBucket,
} from '../src/predictions-logic.js';

describe('predictions-logic', () => {
  it('validates buckets and computes bucketOf boundaries', () => {
    assert.deepEqual(BUCKETS, ['0-5', '6-10', '11+']);
    assert.equal(isValidBucket('0-5'), true);
    assert.equal(isValidBucket('6-10'), true);
    assert.equal(isValidBucket('11+'), true);
    assert.equal(isValidBucket('7-9'), false);
    assert.equal(isValidBucket(5), false);

    assert.equal(bucketOf(0), '0-5');
    assert.equal(bucketOf(5), '0-5');
    assert.equal(bucketOf(6), '6-10');
    assert.equal(bucketOf(10), '6-10');
    assert.equal(bucketOf(11), '11+');
    assert.equal(bucketOf(36), '11+');
  });

  it('scores all 9 predicted x actual-bucket combinations', () => {
    const sampleRuns = { '0-5': 4, '6-10': 8, '11+': 14 };
    const expected = {
      '0-5': { '0-5': 10, '6-10': 3, '11+': 0 },
      '6-10': { '0-5': 3, '6-10': 10, '11+': 3 },
      '11+': { '0-5': 0, '6-10': 3, '11+': 10 },
    };

    for (const pred of BUCKETS) {
      for (const actual of BUCKETS) {
        assert.equal(
          scoreBucket(pred, sampleRuns[actual]),
          expected[pred][actual],
          `${pred} vs ${actual}`
        );
      }
    }
  });

  it('computes openTarget for no balls, mid-over, end of innings 1, end of innings 2, and wide on ball 1', () => {
    assert.deepEqual(openTarget(null), { cycle: 1, innings: 1, over: 0 });
    assert.deepEqual(openTarget({ cycle: 1, innings: 1, over: 0 }), { cycle: 1, innings: 1, over: 1 });
    assert.deepEqual(openTarget({ cycle: 1, innings: 1, over: 2 }), { cycle: 1, innings: 1, over: 3 });
    assert.deepEqual(openTarget({ cycle: 1, innings: 1, over: 4 }), { cycle: 1, innings: 2, over: 0 });
    assert.deepEqual(openTarget({ cycle: 1, innings: 2, over: 4 }), { cycle: 2, innings: 1, over: 0 });

    // A wide as the first delivery of over 3 means over 3 has started -> open target is over 4
    const wideFirst = { cycle: 1, innings: 1, over: 3, ball: 1, extra_type: 'wide', runs: 1 };
    assert.deepEqual(openTarget(wideFirst), { cycle: 1, innings: 1, over: 4 });
  });

  it('computes isOverComplete and overRuns with wides and no-balls', () => {
    const balls = [
      { runs: 1, extra_type: 'wide' },
      { runs: 2, extra_type: 'noball' },
      { runs: 0, extra_type: null },
      { runs: 4, extra_type: null },
      { runs: 1, extra_type: null },
      { runs: 0, extra_type: null },
      { runs: 2, extra_type: null },
    ];
    assert.equal(isOverComplete(balls), false);
    assert.equal(overRuns(balls), 10);

    balls.push({ runs: 6, extra_type: null });
    assert.equal(isOverComplete(balls), true);
    assert.equal(overRuns(balls), 16);
  });

  it('orders overs across cycles, innings, and overs with compareOver', () => {
    assert.ok(compareOver({ cycle: 1, innings: 1, over: 4 }, { cycle: 1, innings: 2, over: 0 }) < 0);
    assert.ok(compareOver({ cycle: 1, innings: 2, over: 4 }, { cycle: 2, innings: 1, over: 0 }) < 0);
    assert.equal(compareOver({ cycle: 2, innings: 1, over: 2 }, { cycle: 2, innings: 1, over: 2 }), 0);
    assert.ok(compareOver({ cycle: 2, innings: 1, over: 3 }, { cycle: 2, innings: 1, over: 2 }) > 0);
  });
});
