import { describe, expect, it } from 'vitest';
import { initialMatchState, matchReducer } from './matchReducer.js';
import { countCaughtUpBalls } from './useMatchFeed.js';

describe('offline hydration & catch-up', () => {
  it('hydrates from stored snapshot as stale and clears stale on fresh snapshot', () => {
    const hydrated = matchReducer(initialMatchState, {
      type: 'snapshot',
      cycle: 1,
      lastSeq: 5,
      balls: [{ seq: 5, cycle: 1, innings: 1, over: 0, ball: 5, runs: 1 }],
      stale: true,
      savedAt: 1000,
    });
    expect(hydrated.stale).toBe(true);
    expect(hydrated.savedAt).toBe(1000);
    expect(hydrated.lastSeq).toBe(5);

    const fresh = matchReducer(hydrated, {
      type: 'snapshot',
      cycle: 2,
      lastSeq: 61,
      balls: [{ seq: 61, cycle: 2, innings: 1, over: 0, ball: 1, runs: 4 }],
      stale: false,
      savedAt: 2000,
    });
    expect(fresh.stale).toBe(false);
    expect(fresh.cycle).toBe(2);
    expect(fresh.balls).toHaveLength(1);
    expect(fresh.balls[0].seq).toBe(61);
  });

  it('dedupes replayed balls', () => {
    const s1 = matchReducer(initialMatchState, {
      type: 'snapshot',
      cycle: 1,
      lastSeq: 1,
      balls: [{ seq: 1, cycle: 1, innings: 1, over: 0, ball: 1, runs: 0 }],
    });
    const s2 = matchReducer(s1, {
      type: 'ball',
      ball: { seq: 1, cycle: 1, innings: 1, over: 0, ball: 1, runs: 0 },
    });
    expect(s2.balls).toHaveLength(1);
  });

  it('counts caught-up balls accurately including zero and one', () => {
    expect(countCaughtUpBalls(10, 10)).toBe(0);
    expect(countCaughtUpBalls(10, 11)).toBe(1);
    expect(countCaughtUpBalls(10, 24)).toBe(14);
    expect(countCaughtUpBalls(20, 10)).toBe(0);
  });
});
