import '../../src/env.js';
import WebSocket from 'ws';

// Note: contract tests create their own users and never delete data,
// so they are safe to re-run against an existing database.

let ctxPromise = null;
let sharedServer = null;
let sharedPool = null;
let baseUrl = null;
let wsBaseUrl = null;

export async function getContext() {
  if (!ctxPromise) {
    ctxPromise = (async () => {
      if (process.env.BASE_URL) {
        baseUrl = process.env.BASE_URL.replace(/\/+$/, '');
        wsBaseUrl = baseUrl.replace(/^http(s?):\/\//, 'ws$1://');
        return { mode: 'remote', baseUrl, wsBaseUrl };
      }

      if (!process.env.TEST_DATABASE_URL) {
        throw new Error(
          'TEST_DATABASE_URL is required for in-process contract tests (or set BASE_URL to test a running server).'
        );
      }

      process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
      process.env.SIM_AUTOSTART = 'false';
      process.env.COMMENTARY_ENABLED = 'false';
      process.env.CONTRACT_IN_PROCESS = 'true';
      process.env.GEMINI_API_KEY = '';
      process.env.AUTH_RATE_LIMIT = '200';

      const { migrate, pool } = await import('../../src/db.js');
      const { server } = await import('../../src/index.js');

      sharedPool = pool;
      sharedServer = server;

      await migrate();
      await new Promise((resolve) => server.listen(0, resolve));
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      wsBaseUrl = `ws://127.0.0.1:${addr.port}`;
      return { mode: 'in-process', baseUrl, wsBaseUrl };
    })();
  }
  return ctxPromise;
}

export async function teardown() {
  if (sharedServer) {
    const { closeAllWebSockets } = await import('../../src/ws.js');
    closeAllWebSockets();
    await new Promise((resolve) => sharedServer.close(resolve));
    sharedServer = null;
  }
  if (sharedPool) {
    await sharedPool.end();
    sharedPool = null;
  }
  ctxPromise = null;
}

export async function api(method, path, { token, body } = {}) {
  const ctx = await getContext();
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${ctx.baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, json, text };
}

export function uniqueEmail(prefix = 'fan') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}@example.com`;
}

export async function signupFan(name = 'Contract Fan', password = 'password123') {
  const email = uniqueEmail('fan');
  const res = await api('POST', '/api/auth/signup', {
    body: { email, password, name },
  });
  if (res.status !== 201) {
    throw new Error(`signupFan failed: ${res.status} ${JSON.stringify(res.json)}`);
  }
  return { token: res.json.token, user: res.json.user, email, password };
}

export async function loginAdmin() {
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD must be set in .env');
  }
  const res = await api('POST', '/api/auth/login', {
    body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
  });
  if (res.status !== 200) {
    throw new Error(`loginAdmin failed: ${res.status} ${JSON.stringify(res.json)}`);
  }
  return { token: res.json.token, user: res.json.user };
}

export function assertErrorShape(res) {
  if (!res.json || typeof res.json.error !== 'string') {
    throw new Error(`Expected JSON error shape, got ${res.status}: ${res.text}`);
  }
  const lower = res.text.toLowerCase();
  if (lower.includes('syntax error at or near') || /\bat\s+\S+:\d+:\d+/.test(res.text)) {
    throw new Error(`Response leaked stack trace or SQL: ${res.text}`);
  }
}

export async function openWs(path) {
  const ctx = await getContext();
  const ws = new WebSocket(`${ctx.wsBaseUrl}${path}`);
  const messages = [];
  const waiters = [];
  let closeInfo = null;
  let closeResolve = null;
  const closePromise = new Promise((r) => {
    closeResolve = r;
  });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    messages.push(msg);
    for (let i = waiters.length - 1; i >= 0; i--) {
      const w = waiters[i];
      if (w.predicate(msg, messages)) {
        clearTimeout(w.timer);
        waiters.splice(i, 1);
        w.resolve(msg);
      }
    }
  });

  ws.on('close', (code, reason) => {
    closeInfo = { code, reason: reason.toString() };
    closeResolve(closeInfo);
  });

  ws.on('error', () => {
    // Handled via close
  });

  return {
    ws,
    messages,
    send: (data) => ws.send(data),
    close: () => ws.close(),
    waitFor(predicate, timeoutMs = 5000) {
      const existing = messages.find((m) => predicate(m, messages));
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error(`WS waitFor timed out after ${timeoutMs}ms`));
        }, timeoutMs);
        waiters.push({ predicate, resolve, timer });
      });
    },
    waitForClose(timeoutMs = 5000) {
      if (closeInfo) return Promise.resolve(closeInfo);
      return Promise.race([
        closePromise,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`WS waitForClose timed out after ${timeoutMs}ms`)), timeoutMs)
        ),
      ]);
    },
  };
}
