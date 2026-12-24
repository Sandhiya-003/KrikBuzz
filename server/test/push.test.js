import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWicketPayload,
  chunkArray,
  createSenderState,
  isPushConfigured,
  validateSubscriptionInput,
} from '../src/push-logic.js';
import { fanOutWicket } from '../src/push.js';

describe('push-logic', () => {
  it('builds wicket payload with 1-based over.ball and names only', () => {
    const p = buildWicketPayload({
      matchId: 'demo',
      seq: 17,
      over: 1,
      ball: 4,
      batter: 'Virat Kohli',
      bowler: 'Mitchell Starc',
    });
    assert.equal(p.title, 'WICKET!');
    assert.equal(p.body, 'Virat Kohli out, bowler Mitchell Starc · 2.4');
    assert.equal(p.tag, 'wicket-demo-17');
    assert.equal(p.url, '/');
    assert.equal(p.seq, 17);
  });

  it('validates subscription input strictly', () => {
    const good = validateSubscriptionInput({
      matchId: 'demo',
      subscription: {
        endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
        keys: { p256dh: 'BOr_testKey123', auth: 'authKey_123' },
      },
    });
    assert.equal(good.ok, true);

    assert.equal(
      validateSubscriptionInput({
        matchId: 'demo',
        subscription: {
          endpoint: 'http://insecure.example.com/push',
          keys: { p256dh: 'abc', auth: 'def' },
        },
      }).ok,
      false
    );

    assert.equal(
      validateSubscriptionInput({
        matchId: 'demo',
        subscription: {
          endpoint: 'https://fcm.googleapis.com/push',
          keys: { p256dh: 'a'.repeat(201), auth: 'def' },
        },
      }).ok,
      false
    );

    assert.equal(validateSubscriptionInput({ subscription: {} }).ok, false);
  });

  it('chunks batches, dedupes seq, and throttles per subscription with fake clock', () => {
    assert.deepEqual(chunkArray([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
    let nowMs = 1000;
    const state = createSenderState({ throttleMs: 20_000, breakerPauseMs: 60_000, now: () => nowMs });
    assert.equal(state.shouldNotifySeq(5), true);
    assert.equal(state.shouldNotifySeq(5), false);
    assert.equal(state.shouldNotifySeq(4), false);
    assert.equal(state.canSendToSub(1), true);
    state.markSentToSub(1);
    assert.equal(state.canSendToSub(1), false);
    nowMs += 20_000;
    assert.equal(state.canSendToSub(1), true);
    state.pauseBreaker();
    assert.equal(state.isPaused(), true);
    nowMs += 60_000;
    assert.equal(state.isPaused(), false);
  });

  it('isPushConfigured requires all three VAPID vars', () => {
    assert.equal(isPushConfigured({}), false);
    assert.equal(
      isPushConfigured({
        VAPID_PUBLIC_KEY: 'a',
        VAPID_PRIVATE_KEY: 'b',
        VAPID_SUBJECT: 'mailto:a@b.com',
      }),
      true
    );
  });
});

describe('fanOutWicket', () => {
  it('deletes on 410, increments failures and deletes at 5, resets on success', async () => {
    const deleted = [];
    const succeeded = [];
    const failCounts = new Map([[2, 4]]);
    const subs = [
      { id: 1, endpoint: 'https://a', p256dh: 'k', auth: 'a', failures: 0 },
      { id: 2, endpoint: 'https://b', p256dh: 'k', auth: 'a', failures: 4 },
      { id: 3, endpoint: 'https://c', p256dh: 'k', auth: 'a', failures: 2 },
    ];
    const ball = { matchId: 'demo', seq: 10, over: 0, ball: 2, wicket: true, batter: 'A', bowler: 'B' };

    const res = await fanOutWicket(ball, {
      configured: true,
      dryRun: false,
      state: createSenderState(),
      loadSubs: async () => subs,
      deleteSub: async (id) => deleted.push(id),
      markSuccess: async (id) => succeeded.push(id),
      incrementFailure: async (id) => {
        const next = (failCounts.get(id) || 0) + 1;
        failCounts.set(id, next);
        return next;
      },
      sendNotification: async (sub) => {
        if (sub.endpoint === 'https://a') {
          const e = new Error('gone');
          e.statusCode = 410;
          throw e;
        }
        if (sub.endpoint === 'https://b') {
          const e = new Error('boom');
          e.statusCode = 500;
          throw e;
        }
      },
    });

    assert.equal(res.sent, 1);
    assert.deepEqual(succeeded, [3]);
    assert.deepEqual(deleted.sort(), [1, 2]);
  });

  it('does not call sendNotification when dryRun is true', async () => {
    let called = false;
    const res = await fanOutWicket(
      { matchId: 'demo', seq: 20, over: 0, ball: 1, wicket: true, batter: 'A', bowler: 'B' },
      {
        configured: false,
        dryRun: true,
        state: createSenderState(),
        loadSubs: async () => [{ id: 1, endpoint: 'https://a', p256dh: 'k', auth: 'a' }],
        sendNotification: async () => { called = true; },
      }
    );
    assert.equal(called, false);
    assert.equal(res.dryRun, true);
    assert.equal(res.sent, 1);
  });
});
