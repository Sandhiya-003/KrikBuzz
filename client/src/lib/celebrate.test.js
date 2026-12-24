import { describe, it, expect } from 'vitest';
import {
  findNewCorrect,
  headlineForOver,
  isWithinHiddenGrace,
  loadSeenKeys,
  saveSeenKeys,
  mergeCelebrationItems,
  overKeyOf,
  MAX_SEEN_KEYS,
} from './celebrate.js';

function makeFakeStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, v),
  };
}

describe('celebrate helpers', () => {
  it('findNewCorrect returns only exact 10-point unseen predictions ordered oldest first', () => {
    const preds = [
      { cycle: 2, innings: 1, over: 1, points: 10 },
      { cycle: 1, innings: 2, over: 0, points: 10 },
      { cycle: 1, innings: 1, over: 4, points: 3 },
      { cycle: 1, innings: 1, over: 3, points: 0 },
      { cycle: 1, innings: 1, over: 2, points: null },
      { cycle: 1, innings: 1, over: 1, points: 10 },
    ];
    const seen = new Set(['1-1-1']);
    const fresh = findNewCorrect(preds, seen);
    expect(fresh.map(overKeyOf)).toEqual(['1-2-0', '2-1-1']);
  });

  it('merges queued celebrations into one combined list without duplicates', () => {
    const first = [{ cycle: 1, innings: 1, over: 2, points: 10, bucket: '6-10', actualRuns: 8 }];
    const second = [
      { cycle: 1, innings: 1, over: 2, points: 10, bucket: '6-10', actualRuns: 8 },
      { cycle: 1, innings: 1, over: 3, points: 10, bucket: '0-5', actualRuns: 4 },
    ];
    const merged = mergeCelebrationItems(first, second);
    expect(merged.length).toBe(2);
    expect(merged.reduce((s, p) => s + p.points, 0)).toBe(20);
  });

  it('scopes seenKeys per user, caps at 100, and survives throwing storage', () => {
    const store = makeFakeStorage();
    const bigSet = new Set(Array.from({ length: 130 }, (_, i) => `1-1-${i}`));
    saveSeenKeys(1, bigSet, store);

    const loaded1 = loadSeenKeys(1, store);
    expect(loaded1.size).toBe(MAX_SEEN_KEYS);
    expect(loadSeenKeys(2, store).size).toBe(0);

    const broken = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    };
    expect(loadSeenKeys(1, broken).size).toBe(0);
    expect(() => saveSeenKeys(1, new Set(['1-1-0']), broken)).not.toThrow();
  });

  it('checks hidden grace window and deterministic headlines', () => {
    expect(isWithinHiddenGrace(1000, 119_000)).toBe(true);
    expect(isWithinHiddenGrace(1000, 121_000)).toBe(false);
    expect(headlineForOver(0)).toBe('Spot on!');
    expect(headlineForOver(1)).toBe('Called it!');
    expect(headlineForOver(2)).toBe('What a prediction!');
  });
});
