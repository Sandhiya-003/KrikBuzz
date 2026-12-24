import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { api, assertErrorShape, loginAdmin, teardown } from './helpers.js';

describe('contract: matches', () => {
  after(teardown);

  it('lists demo match, validates since param, checks consecutive seqs, snapshot, and scoreboard', async () => {
    const list = await api('GET', '/api/matches');
    assert.equal(list.status, 200);
    assert.ok(list.json.matches.some((m) => m.id === 'demo'));

    const admin = await loginAdmin();
    for (let i = 0; i < 3; i++) {
      await api('POST', '/api/matches/demo/simulate', { token: admin.token });
    }

    const all = await api('GET', '/api/matches/demo/balls');
    assert.equal(all.status, 200);
    const balls = all.json.balls;
    assert.ok(balls.length >= 3);
    for (let i = 1; i < balls.length; i++) {
      assert.equal(balls[i].seq, balls[i - 1].seq + 1);
    }

    const midSeq = balls[Math.max(0, balls.length - 3)].seq;
    const newer = await api('GET', `/api/matches/demo/balls?since=${midSeq}`);
    assert.equal(newer.status, 200);
    assert.ok(newer.json.balls.every((b) => b.seq > midSeq));

    const beyond = await api('GET', `/api/matches/demo/balls?since=${balls.at(-1).seq + 100}`);
    assert.equal(beyond.status, 200);
    assert.deepEqual(beyond.json.balls, []);

    for (const bad of ['abc', '-1', '1.5']) {
      const r = await api('GET', `/api/matches/demo/balls?since=${bad}`);
      assert.equal(r.status, 400);
      assertErrorShape(r);
    }

    const unknown = await api('GET', '/api/matches/nope/balls');
    assert.equal(unknown.status, 404);
    assertErrorShape(unknown);

    const snap = await api('GET', '/api/matches/demo/snapshot');
    assert.equal(snap.status, 200);
    const cycles = new Set(snap.json.balls.map((b) => b.cycle));
    assert.ok(cycles.size <= 1);

    const sbRes = await api('GET', '/api/matches/demo/scoreboard');
    assert.equal(sbRes.status, 200);
    for (const inn of sbRes.json.innings) {
      const innBalls = snap.json.balls.filter((b) => b.innings === inn.innings);
      const runs = innBalls.reduce((s, b) => s + b.runs, 0);
      const wickets = innBalls.filter((b) => b.wicket).length;
      const legal = innBalls.filter((b) => b.extra_type !== 'wide' && b.extra_type !== 'noball').length;
      assert.equal(inn.runs, runs);
      assert.equal(inn.wickets, wickets);
      assert.equal(inn.legalBalls, legal);
      assert.equal(inn.overs, `${Math.floor(legal / 6)}.${legal % 6}`);
    }
  });
});
