import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter } from '../src/rate-limiter.js';

describe('rate-limiter', () => {
  it('allows up to limit, blocks with retryAfterMs, and allows again after window without extending block', () => {
    let t = 1000;
    const limiter = createRateLimiter({ limit: 5, windowMs: 10_000, now: () => t });

    for (let i = 0; i < 5; i++) {
      const r = limiter.check('user-1');
      assert.equal(r.allowed, true);
      assert.equal(r.remaining, 4 - i);
      t += 100;
    }

    // t is 1500; oldest timestamp is 1000, expires at 11000 -> retryAfterMs = 9500
    const blocked = limiter.check('user-1');
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.retryAfterMs, 9500);
    assert.equal(blocked.remaining, 0);

    // Advance 5s and try again: blocked attempt does not extend the window
    t += 5000; // t = 6500
    const blocked2 = limiter.check('user-1');
    assert.equal(blocked2.allowed, false);
    assert.equal(blocked2.retryAfterMs, 4500);

    // Independent key is allowed
    assert.equal(limiter.check('user-2').allowed, true);

    // Advance past 11000 -> oldest expired, user-1 allowed again
    t = 11000;
    const allowedAgain = limiter.check('user-1');
    assert.equal(allowedAgain.allowed, true);
  });

  it('removes idle keys on sweep', () => {
    let t = 0;
    const limiter = createRateLimiter({ limit: 5, windowMs: 10_000, now: () => t });
    limiter.check('a');
    limiter.check('b');
    assert.equal(limiter.size, 2);

    t = 10_001;
    limiter.sweep();
    assert.equal(limiter.size, 0);
  });
});
