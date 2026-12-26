import WebSocket from 'ws';

const rawUrl = process.argv[2];
const numClients = Number(process.argv[3] || 50);
const observeSeconds = Number(process.argv[4] || 60);

if (!rawUrl) {
  console.error('Usage: node scripts/verify-live.js <http-or-https-url> [clients=50] [seconds=60]');
  process.exit(1);
}

const HTTP_TIMEOUT_MS = 10_000;
const OVERALL_TIMEOUT_MS = 5 * 60_000;
const base = rawUrl.replace(/\/+$/, '');
const wsBase = base.replace(/^http(s?):\/\//, 'ws$1://');
const REFUSAL = 'I cannot answer that from the match data.';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const overallTimer = setTimeout(() => {
  console.error(`FAIL: Overall timeout exceeded (${OVERALL_TIMEOUT_MS}ms)`);
  process.exit(1);
}, OVERALL_TIMEOUT_MS);
overallTimer.unref?.();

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
  const t0 = performance.now();
  try {
    const res = await fetch(`${base}${path}`, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    });
    const text = await res.text();
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    return {
      status: res.status,
      headers: res.headers,
      body,
      text,
      error: null,
      ms: Math.round(performance.now() - t0),
    };
  } catch (err) {
    return {
      status: 0,
      headers: new Headers(),
      body: null,
      text: '',
      error: err?.message || String(err),
      ms: Math.round(performance.now() - t0),
    };
  }
}

function fmtRes(label, r) {
  return r.error ? `${label}=ERR(${r.error},${r.ms}ms)` : `${label}=${r.status}(${r.ms}ms)`;
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

const tRunStart = Date.now();

// 1. Health
const health = await api('/api/health');
check(
  '1. GET /api/health',
  health.status === 200 && health.body?.status === 'ok',
  fmtRes('status', health)
);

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
const authOk =
  signup.status === 201 &&
  login.status === 200 &&
  me.status === 200 &&
  simFan.status === 403 &&
  simNoTok.status === 401;
check(
  '2. Auth & roles',
  authOk,
  authOk
    ? ''
    : [
        fmtRes('signup', signup),
        fmtRes('login', login),
        fmtRes('me', me),
        fmtRes('simFan', simFan),
        fmtRes('simNoTok', simNoTok),
      ].join(' ')
);

// 3. Matches & moving demo (12 live WS balls: every gap <= 3200ms, avg <= 3000ms)
const matchesRes = await api('/api/matches');
const ballsRes = await api('/api/matches/demo/balls?since=0');
const balls = ballsRes.body?.balls || [];
let consecutive = true;
for (let i = 1; i < balls.length; i++) {
  if (balls[i].seq !== balls[i - 1].seq + 1) consecutive = false;
}
const snapBefore = await api('/api/matches/demo/snapshot');
const pacingSince = snapBefore.body?.lastSeq ?? 0;

const pacingTimes = await new Promise((resolve) => {
  const times = [];
  let synced = false;
  const pWs = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${pacingSince}`);
  const timeout = setTimeout(() => {
    try { pWs.close(); } catch { /* ignore */ }
    resolve(times);
  }, 45_000);
  pWs.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'synced') {
      synced = true;
    } else if (msg.type === 'ball' && synced) {
      times.push({ seq: msg.seq, at: Date.now() });
      if (times.length >= 12) {
        clearTimeout(timeout);
        try { pWs.close(); } catch { /* ignore */ }
        resolve(times);
      }
    }
  });
  pWs.addEventListener('error', () => {
    clearTimeout(timeout);
    resolve(times);
  });
});

const pacingGaps = [];
for (let i = 1; i < pacingTimes.length; i++) {
  pacingGaps.push(pacingTimes[i].at - pacingTimes[i - 1].at);
}
const maxGap = pacingGaps.length ? Math.max(...pacingGaps) : 99_999;
const avgGap = pacingGaps.length
  ? Math.round(pacingGaps.reduce((a, b) => a + b, 0) / pacingGaps.length)
  : 99_999;
const pacingOk =
  matchesRes.status === 200 &&
  matchesRes.body?.matches?.some((m) => m.id === 'demo') &&
  consecutive &&
  pacingTimes.length >= 12 &&
  maxGap <= 3200 &&
  avgGap <= 3000;
check(
  '3. Matches moving & consecutive seq',
  pacingOk,
  `balls=${pacingTimes.length}, maxGap=${maxGap}ms, avgGap=${avgGap}ms, ${fmtRes('matches', matchesRes)}`
);

// 4. WebSocket fan-out
const since = pacingTimes.length
  ? pacingTimes[pacingTimes.length - 1].seq
  : (snapBefore.body?.lastSeq ?? 0);
const receipts = new Map();
const sockets = [];
let syncedCount = 0;
let allSynced = false;
let liveStartSeq = since;
let wsSyncError = null;
const tWsSync = Date.now();

try {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`WS sync timeout (${syncedCount}/${numClients} synced)`)),
      10_000
    );
    for (let i = 0; i < numClients; i++) {
      const ws = new WebSocket(`${wsBase}/ws?matchId=demo&since=${since}`);
      sockets.push(ws);
      ws.on('error', () => {});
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
} catch (err) {
  wsSyncError = err.message;
}
const wsSyncMs = Date.now() - tWsSync;

if (!wsSyncError) {
  await sleep(observeSeconds * 1000);
}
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
const minBalls = observeSeconds >= 60 ? 20 : 1;
check(
  `4. WS fan-out (${numClients} clients, ${observeSeconds}s)`,
  !wsSyncError && seqs.length >= minBalls && missed === 0 && maxSpread < 1000,
  wsSyncError
    ? `${wsSyncError} (${wsSyncMs}ms)`
    : `balls=${seqs.length} (min=${minBalls}), max=${maxSpread}ms, p95=${p95Spread}ms, missed=${missed}, sync=${wsSyncMs}ms`
);

// 5. Reconnect replay
const preSnap = await api('/api/matches/demo/snapshot');
const preSeq = preSnap.body?.lastSeq ?? 0;
await sleep(15_000);
let reMsgs = [];
let reError = null;
const tRe = Date.now();
try {
  reMsgs = await new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBase}/ws?matchId=demo&since=${preSeq}`);
    const arr = [];
    const t = setTimeout(() => {
      ws.close();
      reject(new Error('Reconnect timeout'));
    }, 10_000);
    ws.on('error', (err) => {
      clearTimeout(t);
      ws.close();
      reject(err);
    });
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
} catch (err) {
  reError = err.message;
}
const reMs = Date.now() - tRe;
const reSeqs = reMsgs.filter((m) => m.type === 'ball').map((m) => m.seq);
const reAscending = reSeqs.every((s, idx) => idx === 0 || s === reSeqs[idx - 1] + 1);
const reNoDupes = new Set(reSeqs).size === reSeqs.length;
check(
  '5. Reconnect replay after 15s',
  !reError && reSeqs.length > 0 && reSeqs[0] === preSeq + 1 && reAscending && reNoDupes,
  reError ? `${reError} (${reMs}ms)` : `replayed=${reSeqs.length} (${reMs}ms)`
);

// 6. Predictions
const openRes = await api('/api/matches/demo/predictions/open');
const open = openRes.body?.open;
if (open) {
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
  let pLockedDetail = '';
  if (open.over > 0) {
    const pLocked = await api('/api/matches/demo/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ innings: open.innings, over: open.over - 1, bucket: '0-5' }),
    });
    pLockedOk = pLocked.status === 409;
    pLockedDetail = fmtRes('pLocked', pLocked);
  }
  const predOk = pOk.status === 201 && pDup.status === 409 && pBad.status === 400 && pLockedOk;
  check(
    '6. Predictions (open/dup/locked/invalid)',
    predOk,
    predOk
      ? ''
      : [fmtRes('pOk', pOk), fmtRes('pDup', pDup), fmtRes('pBad', pBad), pLockedDetail]
          .filter(Boolean)
          .join(' ')
  );
} else {
  check('6. Predictions (open/dup/locked/invalid)', false, fmtRes('open', openRes));
}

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
const chatOk = cSent.status === 422 && cFive.every((r) => r.status === 201) && cSixth.status === 429;
check(
  '7. Chat (201/422/429)',
  chatOk,
  chatOk
    ? ''
    : [
        fmtRes('cSignup', cSignup),
        fmtRes('cBlocked', cSent),
        ...cFive.map((r, i) => fmtRes(`c${i + 1}`, r)),
        fmtRes('cSixth', cSixth),
      ].join(' ')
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
const askOk =
  aGood.status === 200 &&
  aGood.body?.answer !== REFUSAL &&
  aRef.status === 200 &&
  aRef.body?.answer === REFUSAL;
check(
  '8. Ask (answer + refusal)',
  askOk,
  askOk ? '' : `${fmtRes('aGood', aGood)} ${fmtRes('aRef', aRef)}`
);

// 9. Commentary coverage
const finalSnap = await api('/api/matches/demo/snapshot');
const finalBalls = finalSnap.body?.balls || [];
const goodComm = finalBalls.filter(
  (b) => typeof b.commentary === 'string' && b.commentary.trim() && !/\d/.test(b.commentary)
).length;
const commPct = finalBalls.length ? Math.round((goodComm / finalBalls.length) * 100) : 0;
check(
  '9. Commentary (>= 90%, no digits)',
  commPct >= 90,
  `${goodComm}/${finalBalls.length} (${commPct}%), ${fmtRes('snap', finalSnap)}`
);

// 10. Static SPA fallback & security headers
const rootHtml = await api('/');
const deepHtml = await api('/anything/deep');
const spaOk =
  rootHtml.status === 200 &&
  deepHtml.status === 200 &&
  rootHtml.text.includes('<html') &&
  rootHtml.text === deepHtml.text &&
  Boolean(rootHtml.headers.get('content-security-policy')) &&
  rootHtml.headers.get('x-powered-by') === null;
check(
  '10. Static SPA fallback & security headers',
  spaOk,
  spaOk ? '' : `${fmtRes('root', rootHtml)} ${fmtRes('deep', deepHtml)}`
);

clearTimeout(overallTimer);
console.log(`ELAPSED: ${Date.now() - tRunStart}ms`);
console.log(`FINAL RESULT: ${failures === 0 ? 'PASS' : 'FAIL'}`);
process.exit(failures === 0 ? 0 : 1);
