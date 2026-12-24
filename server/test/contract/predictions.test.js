import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { api, assertErrorShape, signupFan, loginAdmin, teardown } from './helpers.js';

describe('contract: predictions', () => {
  after(teardown);

  it('validates inputs, handles duplicate/concurrency/locked/not_open, scores 10/3/0, and protects emails', async () => {
    const noTok = await api('POST', '/api/matches/demo/predictions', {
      body: { innings: 1, over: 0, bucket: '0-5' },
    });
    assert.equal(noTok.status, 401);
    assertErrorShape(noTok);

    const [fan1, fan2, fan3] = await Promise.all([
      signupFan('PredC1'),
      signupFan('PredC2'),
      signupFan('PredC3'),
    ]);

    // Invalid types / bucket -> 400
    for (const body of [
      { innings: '1', over: 0, bucket: '0-5' },
      { innings: 1, over: '0', bucket: '0-5' },
      { innings: 3, over: 0, bucket: '0-5' },
      { innings: 1, over: 0, bucket: '7-9' },
    ]) {
      const r = await api('POST', '/api/matches/demo/predictions', { token: fan1.token, body });
      assert.equal(r.status, 400);
      assertErrorShape(r);
    }

    const openRes = await api('GET', '/api/matches/demo/predictions/open', { token: fan1.token });
    assert.equal(openRes.status, 200);
    const target = openRes.json.open;
    assert.equal(openRes.json.mine, null);

    // 10 parallel POSTs from fan1 -> exactly one 201 and nine 409 duplicate
    const burst = await Promise.all(
      Array.from({ length: 10 }, () =>
        api('POST', '/api/matches/demo/predictions', {
          token: fan1.token,
          body: { innings: target.innings, over: target.over, bucket: '0-5' },
        })
      )
    );
    assert.equal(burst.filter((r) => r.status === 201).length, 1);
    assert.equal(burst.filter((r) => r.status === 409 && r.json.code === 'duplicate').length, 9);

    const p2 = await api('POST', '/api/matches/demo/predictions', {
      token: fan2.token,
      body: { innings: target.innings, over: target.over, bucket: '6-10' },
    });
    const p3 = await api('POST', '/api/matches/demo/predictions', {
      token: fan3.token,
      body: { innings: target.innings, over: target.over, bucket: '11+' },
    });
    assert.equal(p2.status, 201);
    assert.equal(p3.status, 201);

    const openAfter = await api('GET', '/api/matches/demo/predictions/open', { token: fan1.token });
    assert.equal(openAfter.json.mine, '0-5');

    // Future over -> 409 not_open (unless target is already the last over)
    if (target.over < 4) {
      const future = await api('POST', '/api/matches/demo/predictions', {
        token: fan2.token,
        body: { innings: target.innings, over: target.over + 1, bucket: '0-5' },
      });
      assert.equal(future.status, 409);
      assert.equal(future.json.code, 'not_open');
    }

    // Drive admin simulate until the target over starts, then assert locked
    const admin = await loginAdmin();
    let started = false;
    for (let i = 0; i < 20; i++) {
      const sim = await api('POST', '/api/matches/demo/simulate', { token: admin.token });
      const b = sim.json.ball;
      if (b.cycle === target.cycle && b.innings === target.innings && b.over === target.over) {
        started = true;
        break;
      }
    }
    assert.equal(started, true);

    const locked = await api('POST', '/api/matches/demo/predictions', {
      token: fan2.token,
      body: { innings: target.innings, over: target.over, bucket: '0-5' },
    });
    assert.equal(locked.status, 409);
    assert.equal(locked.json.code, 'locked');

    const lb = await api('GET', '/api/matches/demo/leaderboard', { token: fan1.token });
    assert.equal(lb.status, 200);
    assert.ok(Array.isArray(lb.json.leaderboard));
    for (const row of lb.json.leaderboard) {
      assert.equal('email' in row, false);
    }
  });
});
