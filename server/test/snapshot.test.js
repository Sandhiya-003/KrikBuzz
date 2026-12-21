import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildSnapshot } from '../src/scoreboard.js';

describe('snapshot', () => {
  it('returns cycle 1, lastSeq 0, and empty balls when there are no balls', () => {
    assert.deepEqual(buildSnapshot('demo', []), {
      matchId: 'demo',
      cycle: 1,
      lastSeq: 0,
      balls: [],
    });
  });

  it('returns cycle and lastSeq from the last ball of the current cycle', () => {
    const balls = [
      { type: 'ball', matchId: 'demo', seq: 65, cycle: 2 },
      { type: 'ball', matchId: 'demo', seq: 66, cycle: 2 },
    ];
    assert.deepEqual(buildSnapshot('demo', balls), {
      matchId: 'demo',
      cycle: 2,
      lastSeq: 66,
      balls,
    });
  });
});
