import WebSocket from 'ws';

const rawUrl = process.argv[2];
const numClients = Number(process.argv[3] || 50);
const observeSeconds = Number(process.argv[4] || 60);

if (!rawUrl) {
  console.error('Usage: node scripts/verify-live.js <http-or-https-url> [clients=50] [seconds=60]');
  process.exit(1);
}

const base = rawUrl.replace(/\/+$/, '');
const wsBase = base.replace(/^http(s?):\/\//, 'ws$1://');
const REFUSAL = 'I cannot answer that from the match data.';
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
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  return { status: res.status, headers: res.headers, body, text };
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

// 1. Health
const tHealth = performance.now();
const health = await api('/api/health');
const healthMs = Math.round(performance.now() - tHealth);
check('1. GET /api/health', health.status === 200 && health.body?.status === 'ok', `${healthMs}ms`);

// 2. Auth & roles
const email = `verify_${Date.now()}_${Math.random().toString(36).slice(2, 7)}@example.com`;
const password = `Pw_${Math.random().toString(36).slice(2, 10)}!`;
const signup = await api('/api/auth/signup', {
  method: 'POST',
  body: JSON.stringify({ email, password, name: 'Verify Fan' }),
});
const login = await api('/api/auth/login', {
  method: 'POST',
  body: JSON.stringify({ email, password }),
});
const token = login.body?.token;
const me = await api('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } });
const simFan = await api('/api/matches/demo/simulate', {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` },
});
const simNoTok = await api('/api/matches/demo/simulate', { method: 'POST' });
check(
  '2. Auth & roles',
  signup.status === 201 &&
    login.status === 200 &&
    me.status === 200 &&
    simFan.status === 403 &&
    simNoTok.status === 401
);

// 3. Matches & moving demo
const matchesRes = await api('/api/matches');
const ballsRes = await api('/api/matches/demo/balls?since=0');
const balls = ballsRes.body?.balls || [];
let consecutive = true;
for (let i = 1; i < balls.length; i++) {
  if (balls[i].seq !== balls[i - 1].seq + 1) consecutive = false;
}
const snap1 = (await api('/api/matches/demo/snapshot')).body;
await sleep(10_000);
const snap2 = (await api('/api/matches/demo/snapshot')).body;
const deltaBalls = (snap2?.lastSeq ?? 0) - (snap1?.lastSeq ?? 0);
const avgInterval = deltaBalls > 0 ? Math.round(10_000 / deltaBalls) : 99_999;
check(
  '3. Matches moving & consecutive seq',
  matchesRes.status === 200 &&
    matchesRes.body?.matches?.some((m) => m.id === 'demo') &&
    consecutive &&
    deltaBalls > 0 &&
    avgInterval <= 3000,
  `delta=${deltaBalls} in 10s, avg=${avgInterval}ms`
);

// 4. WebSocket fan-out
const since = snap2?.lastSeq ?? 0;
const receipts = new Map();
const sockets = [];
let syncedCount = 0;
let allSynced = false;
let liveStartSeq = since;

await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('WS sync timeout')), 20_000);
  for (let i = 0; i < numClients; i++) {
    const ws = new WebSocket(`${wsBase}/ws?matchId=demo&since=${since}`);
    sockets.push(ws);
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'synced') {
        if (msg.seq > liveStartSeq) liveStartSeq = msg.seq;
        syncedCount += 1;
        if (syncedCount === numClients) {
          allSynced = true;
          clearTimeout(timer);
          resolve();
        }
        return;
      }
      if (allSynced && msg.type === 'ball' && msg.seq > liveStartSeq) {
        const ts = Date.now();
        let arr = receipts.get(msg.seq);
        if (!arr) {
          arr = [];
          receipts.set(msg.seq, arr);
        }
        arr.push(ts);
      }
    });
  }
});

await sleep(observeSeconds * 1000);
for (const ws of sockets) ws.close();

const seqs = Array.from(receipts.keys()).sort((a, b) => a - b);
const spreads = [];
let missed = 0;
for (const seq of seqs) {
  const list = receipts.get(seq);
  if (list.length < numClients) missed += 1;
  spreads.push(list.length > 1 ? Math.max(...list) - Math.min(...list) : 0);
}
const maxSpread = spreads.length ? Math.max(...spreads) : 0;
const p95Spread = percentile(spreads, 95);
check(
  `4. WS fan-out (${numClients} clients, ${observeSeconds}s)`,
  seqs.length > 0 && missed === 0 && maxSpread < 1000,
  `balls=${seqs.length}, max=${maxSpread}ms, p95=${p95Spread}ms, missed=${missed}`
);

// 5. Reconnect replay
const preSnap = (await api('/api/matches/demo/snapshot')).body;
const preSeq = preSnap?.lastSeq ?? 0;
await sleep(15_000);
const reMsgs = await new Promise((resolve, reject) => {
  const ws = new WebSocket(`${wsBase}/ws?matchId=demo&since=${preSeq}`);
  const arr = [];
  const t = setTimeout(() => { ws.close(); reject(new Error('Reconnect timeout')); }, 10_000);
  ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString());
    arr.push(m);
    if (m.type === 'synced') {
      clearTimeout(t);
      ws.close();
      resolve(arr);
    }
  });
});
const reSeqs = reMsgs.filter((m) => m.type === 'ball').map((m) => m.seq);
const reAscending = reSeqs.every((s, idx) => idx === 0 || s === reSeqs[idx - 1] + 1);
const reNoDupes = new Set(reSeqs).size === reSeqs.length;
check(
  '5. Reconnect replay after 15s',
  reSeqs.length > 0 && reSeqs[0] === preSeq + 1 && reAscending && reNoDupes,
  `replayed=${reSeqs.length}`
);

// 6. Predictions
const open = (await api('/api/matches/demo/predictions/open')).body?.open;
const pOk = await api('/api/matches/demo/predictions', {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` },
  body: JSON.stringify({ innings: open.innings, over: open.over, bucket: '0-5' }),
});
const pDup = await api('/api/matches/demo/predictions', {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` },
  body: JSON.stringify({ innings: open.innings, over: open.over, bucket: '6-10' }),
});
const pBad = await api('/api/matches/demo/predictions', {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}` },
  body: JSON.stringify({ innings: open.innings, over: open.over, bucket: '7-9' }),
});
let pLockedOk = true;
if (open.over > 0) {
  const pLocked = await api('/api/matches/demo/predictions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ innings: open.innings, over: open.over - 1, bucket: '0-5' }),
  });
  pLockedOk = pLocked.status === 409;
}
check(
  '6. Predictions (open/dup/locked/invalid)',
  pOk.status === 201 && pDup.status === 409 && pBad.status === 400 && pLockedOk
);

// 7. Chat (separate fresh fan for clean rate bucket)
const cEmail = `verifychat_${Date.now()}@example.com`;
const cSignup = await api('/api/auth/signup', {
  method: 'POST',
  body: JSON.stringify({ email: cEmail, password, name: 'Verify Chat' }),
});
const cTok = cSignup.body?.token;
const cSent = await api('/api/matches/demo/chat', {
  method: 'POST',
  headers: { Authorization: `Bearer ${cTok}` },
  body: JSON.stringify({ text: 'this has zzblockedzz' }),
});
const cFive = await Promise.all(
  [1, 2, 3, 4].map((i) =>
    api('/api/matches/demo/chat', {
      method: 'POST',
      headers: { Authorization: `Bearer ${cTok}` },
      body: JSON.stringify({ text: `Live chat check ${i}` }),
    })
  )
);
const cSixth = await api('/api/matches/demo/chat', {
  method: 'POST',
  headers: { Authorization: `Bearer ${cTok}` },
  body: JSON.stringify({ text: '6th quick message' }),
});
check(
  '7. Chat (201/422/429)',
  cSent.status === 422 && cFive.every((r) => r.status === 201) && cSixth.status === 429
);

// 8. Ask
const aGood = await api('/api/matches/demo/ask', {
  method: 'POST',
  headers: { Authorization: `Bearer ${cTok}` },
  body: JSON.stringify({ question: 'Who is the top scorer?' }),
});
const aRef = await api('/api/matches/demo/ask', {
  method: 'POST',
  headers: { Authorization: `Bearer ${cTok}` },
  body: JSON.stringify({ question: 'Who will win?' }),
});
check(
  '8. Ask (answer + refusal)',
  aGood.status === 200 && aGood.body?.answer !== REFUSAL && aRef.status === 200 && aRef.body?.answer === REFUSAL
);

// 9. Commentary coverage
const finalSnap = (await api('/api/matches/demo/snapshot')).body;
const finalBalls = finalSnap?.balls || [];
const goodComm = finalBalls.filter((b) => typeof b.commentary === 'string' && b.commentary.trim() && !/\d/.test(b.commentary)).length;
const commPct = finalBalls.length ? Math.round((goodComm / finalBalls.length) * 100) : 0;
check('9. Commentary (>= 90%, no digits)', commPct >= 90, `${goodComm}/${finalBalls.length} (${commPct}%)`);

// 10. Static SPA fallback & security headers
const rootHtml = await api('/');
const deepHtml = await api('/anything/deep');
check(
  '10. Static SPA fallback & security headers',
  rootHtml.status === 200 &&
    deepHtml.status === 200 &&
    rootHtml.text.includes('<html') &&
    rootHtml.text === deepHtml.text &&
    Boolean(rootHtml.headers.get('content-security-policy')) &&
    rootHtml.headers.get('x-powered-by') === null
);

console.log(`FINAL RESULT: ${failures === 0 ? 'PASS' : 'FAIL'}`);
process.exit(failures === 0 ? 0 : 1);
