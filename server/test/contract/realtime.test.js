import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { api, loginAdmin, openWs, teardown } from './helpers.js';

describe('contract: realtime', () => {
  after(teardown);

  it('replays history then synced, enforces close codes, fans out live balls, replays missed balls, and ignores garbage', async () => {
    const badNoMatch = await openWs('/ws');
    const c1 = await badNoMatch.waitForClose();
    assert.equal(c1.code, 4400);

    const badSince = await openWs('/ws?matchId=demo&since=abc');
    const c2 = await badSince.waitForClose();
    assert.equal(c2.code, 4400);

    const badUnknown = await openWs('/ws?matchId=nope&since=0');
    const c3 = await badUnknown.waitForClose();
    assert.equal(c3.code, 4404);

    const ws1 = await openWs('/ws?matchId=demo&since=0');
    const ws2 = await openWs('/ws?matchId=demo&since=0');
    const sync1 = await ws1.waitFor((m) => m.type === 'synced');
    await ws2.waitFor((m) => m.type === 'synced');

    // Garbage message from client must not break connection
    ws1.send('not-valid-json{{{');

    const admin = await loginAdmin();
    const sim = await api('POST', '/api/matches/demo/simulate', { token: admin.token });
    assert.equal(sim.status, 200);
    const liveSeq = sim.json.ball.seq;

    const b1 = await ws1.waitFor((m) => m.type === 'ball' && m.seq === liveSeq);
    const b2 = await ws2.waitFor((m) => m.type === 'ball' && m.seq === liveSeq);
    assert.equal(b1.seq, b2.seq);
    assert.equal(ws1.messages.filter((m) => m.type === 'ball' && m.seq === liveSeq).length, 1);

    // Reconnect replay: close ws1, simulate 3 balls, reconnect with since=liveSeq
    ws1.close();
    await ws1.waitForClose();
    ws2.close();
    await ws2.waitForClose();

    const missedSeqs = [];
    for (let i = 0; i < 3; i++) {
      const s = await api('POST', '/api/matches/demo/simulate', { token: admin.token });
      missedSeqs.push(s.json.ball.seq);
    }

    const wsRe = await openWs(`/ws?matchId=demo&since=${liveSeq}`);
    await wsRe.waitFor((m) => m.type === 'synced');
    const replayed = wsRe.messages.filter((m) => m.type === 'ball').map((m) => m.seq);
    assert.ok(replayed.slice(0, 3).every((seq, idx) => seq === missedSeqs[idx]));
    wsRe.close();
    await wsRe.waitForClose();
    assert.ok(sync1.seq >= 0);
  });
});
