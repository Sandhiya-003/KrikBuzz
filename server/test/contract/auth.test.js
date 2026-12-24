import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { api, assertErrorShape, uniqueEmail, teardown } from './helpers.js';

describe('contract: auth', () => {
  after(teardown);

  it('signup, role enforcement, validation, duplicate, login, me, tampered & expired tokens', async () => {
    const email = uniqueEmail('auth');
    const password = 'password123';

    // Signup with attempted role escalation -> still creates fan
    const signup = await api('POST', '/api/auth/signup', {
      body: { email, password, name: 'Test Fan', role: 'admin' },
    });
    assert.equal(signup.status, 201);
    assert.ok(signup.json.token);
    assert.equal(signup.json.user.role, 'fan');
    assert.equal('password_hash' in signup.json.user, false);

    // Duplicate email -> 409
    const dup = await api('POST', '/api/auth/signup', {
      body: { email, password, name: 'Test Fan' },
    });
    assert.equal(dup.status, 409);
    assertErrorShape(dup);

    // Invalid email, short password, missing name -> 400
    const badEmail = await api('POST', '/api/auth/signup', {
      body: { email: 'not-an-email', password, name: 'A' },
    });
    assert.equal(badEmail.status, 400);
    assertErrorShape(badEmail);

    const shortPw = await api('POST', '/api/auth/signup', {
      body: { email: uniqueEmail('short'), password: 'short', name: 'A' },
    });
    assert.equal(shortPw.status, 400);
    assertErrorShape(shortPw);

    const noName = await api('POST', '/api/auth/signup', {
      body: { email: uniqueEmail('noname'), password, name: '   ' },
    });
    assert.equal(noName.status, 400);
    assertErrorShape(noName);

    // Login success -> 200
    const login = await api('POST', '/api/auth/login', {
      body: { email, password },
    });
    assert.equal(login.status, 200);
    assert.ok(login.json.token);
    assert.equal('password_hash' in login.json.user, false);

    // Wrong password and unknown email -> 401 with SAME error message
    const wrongPw = await api('POST', '/api/auth/login', {
      body: { email, password: 'wrongpassword' },
    });
    const unknownEmail = await api('POST', '/api/auth/login', {
      body: { email: uniqueEmail('unknown'), password: 'wrongpassword' },
    });
    assert.equal(wrongPw.status, 401);
    assert.equal(unknownEmail.status, 401);
    assert.equal(wrongPw.json.error, unknownEmail.json.error);

    // GET /api/auth/me with and without token
    const meOk = await api('GET', '/api/auth/me', { token: login.json.token });
    assert.equal(meOk.status, 200);
    assert.equal('password_hash' in meOk.json.user, false);

    const meNoTok = await api('GET', '/api/auth/me');
    assert.equal(meNoTok.status, 401);
    assertErrorShape(meNoTok);

    // Tampered token -> 401
    const tok = login.json.token;
    const tampered = tok.slice(0, -1) + (tok.endsWith('a') ? 'b' : 'a');
    const meTampered = await api('GET', '/api/auth/me', { token: tampered });
    assert.equal(meTampered.status, 401);
    assertErrorShape(meTampered);

    // Expired token -> 401
    const secret = process.env.JWT_SECRET || 'test-secret';
    const expired = jwt.sign({ sub: login.json.user.id, role: 'fan' }, secret, {
      expiresIn: -1,
    });
    const meExpired = await api('GET', '/api/auth/me', { token: expired });
    assert.equal(meExpired.status, 401);
    assertErrorShape(meExpired);
  });
});
