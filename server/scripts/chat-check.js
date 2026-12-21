import WebSocket from 'ws';

const base = (process.argv[2] || 'http://localhost:4000').replace(/\/+$/, '');
const wsBase = base.replace(/^http(s?):\/\//, 'ws$1://');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
function check(name, cond, detail = '') {
  if (cond) {
    console.log(`PASS: ${name}${detail ? ` (${detail})` : ''}`);
  } else {
    failures += 1;
    console.error(`FAIL: ${name}${detail ? ` (${detail})` : ''}`);
  }
}

async function api(path, opts = {}) {
  const res = await fetch(`${base}${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, headers: res.headers, body };
}

async function signupFan(label) {
  const email = `${label}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}@example.com`;
  const res = await api('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'password123', name: label }),
  });
  if (res.status !== 201) throw new Error(`Signup failed: ${res.status}`);
  return { id: res.body.user.id, token: res.body.token };
}

const [fanA, fanB] = await Promise.all([signupFan('ChatFanA'), signupFan('ChatFanB')]);

const ws = new WebSocket(`${wsBase}/ws?matchId=demo&since=0`);
const received = [];

await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('WS sync timeout')), 10000);
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.type === 'synced') {
      clearTimeout(t);
      resolve();
      return;
    }
    if (msg.type === 'chat') {
      received.push({ ...msg, receivedAt: Date.now() });
    }
  });
});

// Fan A sends 5 normal messages, 6th is 429
const results = await Promise.all(
  [1, 2, 3, 4, 5].map(async (i) => {
    const r = await api('/api/matches/demo/chat', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanA.token}` },
      body: JSON.stringify({ text: `Great over ${i}!` }),
    });
    return { r, tDone: Date.now() };
  })
);
const allFiveOk = results.every(({ r }) => r.status === 201);
const orderedResults = results
  .filter(({ r }) => r.status === 201)
  .sort((a, b) => a.r.body.message.id - b.r.body.message.id);
const sentIds = orderedResults.map(({ r }) => r.body.message.id);
const sentAt = orderedResults.map(({ tDone }) => tDone);
check('Fan A 5 normal messages -> 201', allFiveOk);

const sixth = await api('/api/matches/demo/chat', {
  method: 'POST',
  headers: { Authorization: `Bearer ${fanA.token}` },
  body: JSON.stringify({ text: '6th message' }),
});
const retryHeader = sixth.headers.get('retry-after');
check('Fan A 6th message -> 429 with Retry-After header', sixth.status === 429 && Boolean(retryHeader), `Retry-After=${retryHeader}`);

// Wait briefly for WS messages to arrive
await sleep(500);
const matched = sentIds.map((id) => received.find((m) => m.id === id));
const allReceived = matched.every((m) => Boolean(m));
const diffs = matched.map((m, idx) => (m ? m.receivedAt - sentAt[idx] : -1));
const inOrder = matched.every((m, idx) => idx === 0 || (m && matched[idx - 1] && m.receivedAt >= matched[idx - 1].receivedAt));
const within1s = diffs.every((d) => d <= 1000);
check(
  'Fan B received all 5 chat messages over WS in order within 1s',
  allReceived && inOrder && within1s,
  `received=${matched.filter(Boolean).length}/5, diffsMs=${diffs.join(',')}`
);

// Fan B separate rate bucket can send
const fanBSend = await api('/api/matches/demo/chat', {
  method: 'POST',
  headers: { Authorization: `Bearer ${fanB.token}` },
  body: JSON.stringify({ text: 'Fan B cheering!' }),
});
check('Fan B separate rate bucket -> 201', fanBSend.status === 201);

// Wait for 10s window to pass and Fan A can send again
await sleep(10_500);
const fanAAgain = await api('/api/matches/demo/chat', {
  method: 'POST',
  headers: { Authorization: `Bearer ${fanA.token}` },
  body: JSON.stringify({ text: 'Back after cooldown!' }),
});
check('Fan A can send again after 10s window', fanAAgain.status === 201);

// Sentinel zzblockedzz -> 422 and absent from GET /chat
const sentinelRes = await api('/api/matches/demo/chat', {
  method: 'POST',
  headers: { Authorization: `Bearer ${fanB.token}` },
  body: JSON.stringify({ text: 'this has zzblockedzz inside' }),
});
check('Sentinel zzblockedzz -> 422', sentinelRes.status === 422);

const hist = await api('/api/matches/demo/chat?limit=50');
const sentinelInHist = (hist.body.messages || []).some((m) => m.text.includes('zzblockedzz'));
check('Blocked message not stored in GET /chat', !sentinelInHist);

// URL -> 422
const urlRes = await api('/api/matches/demo/chat', {
  method: 'POST',
  headers: { Authorization: `Bearer ${fanB.token}` },
  body: JSON.stringify({ text: 'check https://spam.example.com/free' }),
});
check('URL message -> 422', urlRes.status === 422);

// 281 chars -> 400
const longRes = await api('/api/matches/demo/chat', {
  method: 'POST',
  headers: { Authorization: `Bearer ${fanB.token}` },
  body: JSON.stringify({ text: 'a'.repeat(281) }),
});
check('281 chars -> 400', longRes.status === 400);

// No token -> 401
const noTok = await api('/api/matches/demo/chat', {
  method: 'POST',
  body: JSON.stringify({ text: 'hello' }),
});
check('No token -> 401', noTok.status === 401);

// GET /chat?limit=abc -> 400
const badLimit = await api('/api/matches/demo/chat?limit=abc');
check('GET /chat?limit=abc -> 400', badLimit.status === 400);

ws.close();
console.log(`FINAL RESULT: ${failures === 0 ? 'PASS' : 'FAIL'}`);
process.exit(failures === 0 ? 0 : 1);
