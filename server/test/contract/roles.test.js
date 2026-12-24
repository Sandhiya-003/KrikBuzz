import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { api, assertErrorShape, signupFan, loginAdmin, teardown } from './helpers.js';

describe('contract: roles', () => {
  after(teardown);

  it('protects POST /api/matches/demo/simulate by role and rejects forged tokens', async () => {
    const noTok = await api('POST', '/api/matches/demo/simulate');
    assert.equal(noTok.status, 401);
    assertErrorShape(noTok);

    const fan = await signupFan('RoleFan');
    const fanRes = await api('POST', '/api/matches/demo/simulate', { token: fan.token });
    assert.equal(fanRes.status, 403);
    assertErrorShape(fanRes);

    const forged = jwt.sign({ sub: fan.user.id, role: 'admin' }, 'wrong-secret-key-1234567890123456');
    const forgedRes = await api('POST', '/api/matches/demo/simulate', { token: forged });
    assert.equal(forgedRes.status, 401);
    assertErrorShape(forgedRes);

    const admin = await loginAdmin();
    const adminRes = await api('POST', '/api/matches/demo/simulate', { token: admin.token });
    assert.equal(adminRes.status, 200);
    assert.equal(adminRes.json.ok, true);
    assert.ok(adminRes.json.ball);
  });
});
