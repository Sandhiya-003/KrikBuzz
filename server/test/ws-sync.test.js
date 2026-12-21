import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createSyncState } from '../src/ws-sync.js';

describe('ws-sync', () => {
  it('replays then flushes buffered live messages in ascending order without duplicates', () => {
    const sync = createSyncState(2);

    // Live balls arrive during syncing
    assert.equal(sync.onLive({ seq: 5 }).action, 'buffered');
    assert.equal(sync.onLive({ seq: 4 }).action, 'buffered');

    const replayed = sync.onReplay([{ seq: 3 }, { seq: 4 }]);
    assert.deepEqual(replayed.map((m) => m.seq), [3, 4]);

    const flushed = sync.flush();
    assert.deepEqual(flushed.map((m) => m.seq), [5]);
    assert.equal(sync.lastSent, 5);
    sync.goLive();
    assert.equal(sync.phase, 'live');
  });

  it('sends a live ball arriving during replay once if also in replay result', () => {
    const sync = createSyncState(0);
    sync.onLive({ seq: 2 });

    const replayed = sync.onReplay([{ seq: 1 }, { seq: 2 }]);
    assert.deepEqual(replayed.map((m) => m.seq), [1, 2]);

    const flushed = sync.flush();
    assert.deepEqual(flushed, []);
    assert.equal(sync.lastSent, 2);
  });

  it('sends a live ball arriving during replay after replay if not in replay result', () => {
    const sync = createSyncState(0);
    sync.onLive({ seq: 3 });

    const replayed = sync.onReplay([{ seq: 1 }, { seq: 2 }]);
    assert.deepEqual(replayed.map((m) => m.seq), [1, 2]);

    const flushed = sync.flush();
    assert.deepEqual(flushed.map((m) => m.seq), [3]);
    assert.equal(sync.lastSent, 3);
  });

  it('triggers catch-up request when a gap appears in live seq', () => {
    const sync = createSyncState(5);
    sync.onReplay([]);
    sync.goLive();

    assert.deepEqual(sync.onLive({ seq: 5 }), { action: 'ignore', toSend: [] });
    assert.deepEqual(sync.onLive({ seq: 6 }), { action: 'send', toSend: [{ seq: 6 }] });

    const gapRes = sync.onLive({ seq: 9 });
    assert.deepEqual(gapRes, { action: 'catchup', since: 6, toSend: [] });
  });

  it('triggers reset when since is higher than maxSeq', () => {
    const sync = createSyncState(100);
    assert.equal(sync.checkReset(12), true);
    assert.equal(sync.lastSent, 0);

    const replayed = sync.onReplay([{ seq: 1 }, { seq: 2 }]);
    assert.deepEqual(replayed.map((m) => m.seq), [1, 2]);
  });

  it('never buffers non-ball messages or changes lastSent', () => {
    const sync = createSyncState(3);
    // During syncing, non-ball message is ignored (not buffered)
    assert.deepEqual(sync.onLive({ type: 'leaderboard_updated', cycle: 1, innings: 1, over: 0 }), {
      action: 'ignore',
      toSend: [],
    });
    assert.deepEqual(sync.buffer, []);
    assert.equal(sync.lastSent, 3);

    // During live, non-ball message returns send_raw without touching lastSent
    sync.goLive();
    assert.deepEqual(sync.onLive({ type: 'leaderboard_updated', cycle: 1, innings: 1, over: 0 }), {
      action: 'send_raw',
      toSend: [],
    });
    assert.equal(sync.lastSent, 3);
  });

  it('never buffers chat messages or affects seq/lastSent', () => {
    const sync = createSyncState(10);
    assert.deepEqual(sync.onLive({ type: 'chat', id: 1, text: 'hello' }), {
      action: 'ignore',
      toSend: [],
    });
    assert.deepEqual(sync.buffer, []);
    assert.equal(sync.lastSent, 10);

    sync.goLive();
    assert.deepEqual(sync.onLive({ type: 'chat', id: 2, text: 'hi' }), {
      action: 'send_raw',
      toSend: [],
    });
    assert.equal(sync.lastSent, 10);
  });

  it('never buffers commentary messages or affects seq/lastSent', () => {
    const sync = createSyncState(10);
    assert.deepEqual(sync.onLive({ type: 'commentary', seq: 9, text: 'Nice shot' }), {
      action: 'ignore',
      toSend: [],
    });
    assert.deepEqual(sync.buffer, []);
    assert.equal(sync.lastSent, 10);

    sync.goLive();
    assert.deepEqual(sync.onLive({ type: 'commentary', seq: 9, text: 'Nice shot' }), {
      action: 'send_raw',
      toSend: [],
    });
    assert.equal(sync.lastSent, 10);
  });
});
