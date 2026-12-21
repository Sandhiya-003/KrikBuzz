import { describe, it, expect } from 'vitest';
import {
  initialMatchState,
  matchReducer,
  selectScoreboard,
  selectCurrentOverDeliveries,
  selectFeed,
  selectOverKey,
} from './matchReducer.js';

describe('matchReducer', () => {
  it('deduplicates by seq and keeps out-of-order balls sorted ascending', () => {
    let state = matchReducer(initialMatchState, {
      type: 'snapshot',
      cycle: 1,
      lastSeq: 2,
      balls: [
        { seq: 2, cycle: 1, innings: 1, over: 0, ball: 2, runs: 4, extra_type: null, wicket: false },
        { seq: 1, cycle: 1, innings: 1, over: 0, ball: 1, runs: 1, extra_type: null, wicket: false },
        { seq: 2, cycle: 1, innings: 1, over: 0, ball: 2, runs: 4, extra_type: null, wicket: false },
      ],
    });

    expect(state.balls.map((b) => b.seq)).toEqual([1, 2]);
    expect(state.lastSeq).toBe(2);

    // Duplicate ball ignored
    state = matchReducer(state, {
      type: 'ball',
      ball: { seq: 2, cycle: 1, innings: 1, over: 0, ball: 2, runs: 4, extra_type: null, wicket: false },
    });
    expect(state.balls.map((b) => b.seq)).toEqual([1, 2]);

    // New ball appended
    state = matchReducer(state, {
      type: 'ball',
      ball: { seq: 3, cycle: 1, innings: 1, over: 0, ball: 3, runs: 0, extra_type: null, wicket: true },
    });
    expect(state.balls.map((b) => b.seq)).toEqual([1, 2, 3]);
    expect(state.lastSeq).toBe(3);
  });

  it('resets balls when a new cycle arrives and ignores old cycles', () => {
    let state = matchReducer(initialMatchState, {
      type: 'snapshot',
      cycle: 2,
      lastSeq: 70,
      balls: [
        { seq: 69, cycle: 2, innings: 2, over: 4, ball: 5, runs: 1, extra_type: null, wicket: false },
        { seq: 70, cycle: 2, innings: 2, over: 4, ball: 6, runs: 6, extra_type: null, wicket: false },
      ],
    });

    // Old cycle ignored
    state = matchReducer(state, {
      type: 'ball',
      ball: { seq: 71, cycle: 1, innings: 1, over: 0, ball: 1, runs: 1, extra_type: null, wicket: false },
    });
    expect(state.cycle).toBe(2);
    expect(state.balls.length).toBe(2);

    // New cycle resets balls
    state = matchReducer(state, {
      type: 'ball',
      ball: { seq: 71, cycle: 3, innings: 1, over: 0, ball: 1, runs: 4, extra_type: null, wicket: false },
    });
    expect(state.cycle).toBe(3);
    expect(state.lastSeq).toBe(71);
    expect(state.balls.length).toBe(1);
  });

  it('handles reset and commentary actions', () => {
    let state = matchReducer(initialMatchState, {
      type: 'snapshot',
      cycle: 1,
      lastSeq: 5,
      balls: [{ seq: 5, cycle: 1, innings: 1, over: 0, ball: 5, runs: 2, extra_type: null, wicket: false }],
    });

    state = matchReducer(state, { type: 'commentary', seq: 5, text: 'Great shot!' });
    expect(state.commentaryBySeq[5]).toBe('Great shot!');

    state = matchReducer(state, { type: 'reset' });
    expect(state.balls).toEqual([]);
    expect(state.lastSeq).toBe(0);
    expect(state.cycle).toBe(1);
  });

  it('derives scoreboard (including wide and noball), current over, and newest-first feed', () => {
    const state = matchReducer(initialMatchState, {
      type: 'snapshot',
      cycle: 1,
      lastSeq: 5,
      balls: [
        { seq: 1, cycle: 1, innings: 1, over: 0, ball: 1, runs: 4, extra_type: null, wicket: false },
        { seq: 2, cycle: 1, innings: 1, over: 0, ball: 2, runs: 1, extra_type: 'wide', wicket: false },
        { seq: 3, cycle: 1, innings: 1, over: 0, ball: 2, runs: 5, extra_type: 'noball', wicket: false },
        { seq: 4, cycle: 1, innings: 1, over: 0, ball: 2, runs: 0, extra_type: null, wicket: true },
        { seq: 5, cycle: 1, innings: 1, over: 1, ball: 1, runs: 6, extra_type: null, wicket: false },
      ],
    });

    const sb = selectScoreboard(state);
    expect(sb.innings[0]).toEqual({
      innings: 1,
      runs: 16,
      wickets: 1,
      legalBalls: 3,
      overs: '0.3',
      runRate: 32,
    });

    expect(selectCurrentOverDeliveries(state).map((b) => b.seq)).toEqual([5]);
    expect(selectFeed(state).map((b) => b.seq)).toEqual([5, 4, 3, 2, 1]);
  });

  it('increments leaderboardTick on leaderboard_updated and updates overKey when a new over starts', () => {
    let state = matchReducer(initialMatchState, {
      type: 'snapshot',
      cycle: 1,
      lastSeq: 1,
      balls: [{ seq: 1, cycle: 1, innings: 1, over: 0, ball: 1, runs: 1, extra_type: null, wicket: false }],
    });
    expect(selectOverKey(state)).toBe('1-1-0');
    expect(state.leaderboardTick).toBe(0);

    state = matchReducer(state, { type: 'leaderboard_updated' });
    expect(state.leaderboardTick).toBe(1);

    state = matchReducer(state, {
      type: 'ball',
      ball: { seq: 2, cycle: 1, innings: 1, over: 1, ball: 1, runs: 4, extra_type: null, wicket: false },
    });
    expect(selectOverKey(state)).toBe('1-1-1');
  });

  it('stores commentary for an unknown seq harmlessly and attaches it when the ball arrives', () => {
    let state = matchReducer(initialMatchState, {
      type: 'commentary',
      seq: 10,
      text: 'Late commentary line!',
    });
    expect(state.commentaryBySeq[10]).toBe('Late commentary line!');
    expect(state.balls).toEqual([]);

    state = matchReducer(state, {
      type: 'ball',
      ball: { seq: 10, cycle: 1, innings: 1, over: 1, ball: 4, runs: 4, extra_type: null, wicket: false },
    });
    const feed = selectFeed(state);
    expect(feed[0].commentary || state.commentaryBySeq[feed[0].seq]).toBe('Late commentary line!');
  });
});
