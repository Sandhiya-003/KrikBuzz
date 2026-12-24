import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  flushSnapshot,
  loadSnapshot,
  resetSnapshotThrottle,
  saveSnapshot,
} from './offlineStore.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    _map: map,
  };
}

describe('offlineStore', () => {
  beforeEach(() => {
    resetSnapshotThrottle();
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('round-trips snapshot without storing tokens or user fields', () => {
    const saved = saveSnapshot(
      'demo',
      {
        cycle: 2,
        lastSeq: 12,
        balls: [{ seq: 12, cycle: 2, runs: 4 }],
        token: 'SECRET_SHOULD_NOT_SAVE',
        user: { email: 'a@b.com' },
        savedAt: 1000,
      },
      { now: 1000, force: true }
    );
    expect(saved).toBe(true);
    const loaded = loadSnapshot('demo');
    expect(loaded.cycle).toBe(2);
    expect(loaded.lastSeq).toBe(12);
    expect(loaded.balls).toHaveLength(1);
    const raw = localStorage.getItem('kb_snapshot_demo');
    expect(raw).not.toContain('SECRET_SHOULD_NOT_SAVE');
    expect(raw).not.toContain('a@b.com');
  });

  it('throttles writes within 2s and flushes pending', () => {
    const t0 = Date.now();
    expect(saveSnapshot('demo', { cycle: 1, lastSeq: 1, balls: [{ seq: 1 }] }, { now: t0 })).toBe(true);
    expect(saveSnapshot('demo', { cycle: 1, lastSeq: 2, balls: [{ seq: 2 }] }, { now: t0 + 100 })).toBe(false);
    expect(loadSnapshot('demo').lastSeq).toBe(1);
    expect(flushSnapshot('demo')).toBe(true);
    expect(loadSnapshot('demo').lastSeq).toBe(2);
  });

  it('skips saving when serialized payload exceeds 200 KB', () => {
    const hugeBalls = Array.from({ length: 4000 }, (_, i) => ({
      seq: i,
      commentary: 'x'.repeat(60),
    }));
    expect(saveSnapshot('demo', { cycle: 1, lastSeq: 3999, balls: hugeBalls }, { force: true })).toBe(false);
    expect(loadSnapshot('demo')).toBeNull();
  });

  it('returns null for corrupted JSON and never crashes when storage throws', () => {
    localStorage.setItem('kb_snapshot_demo', '{bad json');
    expect(loadSnapshot('demo')).toBeNull();

    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('quota'); },
    });
    expect(loadSnapshot('demo')).toBeNull();
    expect(saveSnapshot('demo', { cycle: 1, lastSeq: 1, balls: [] }, { force: true })).toBe(false);
  });
});
