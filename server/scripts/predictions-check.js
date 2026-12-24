const base = (process.argv[2] || 'http://localhost:4000').replace(/\/+$/, '');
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
  return { status: res.status, body };
}

async function signupFan(label) {
  const email = `${label}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}@example.com`;
  const res = await api('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'password123', name: label }),
  });
  if (res.status !== 201) throw new Error(`Signup failed for ${label}: ${res.status}`);
  return { id: res.body.user.id, token: res.body.token };
}

function bucketOf(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

function scoreBucket(pred, actualRuns) {
  const buckets = ['0-5', '6-10', '11+'];
  const diff = Math.abs(buckets.indexOf(pred) - buckets.indexOf(bucketOf(actualRuns)));
  return diff === 0 ? 10 : diff === 1 ? 3 : 0;
}

const isLegal = (b) => b.extra_type !== 'wide' && b.extra_type !== 'noball';

// 1. Sign up 3 fresh fans
const [fan1, fan2, fan3] = await Promise.all([
  signupFan('Arjun Mehta'),
  signupFan('Priya Sharma'),
  signupFan('Rohan Iyer'),
]);

// 2. Read open target
const openRes = await api('/api/matches/demo/predictions/open');
check('GET /predictions/open returns 200', openRes.status === 200);
const target = openRes.body.open;
console.log(`Target over: cycle=${target.cycle}, innings=${target.innings}, over=${target.over}`);

// 3. Fire 10 parallel POSTs from fan1
const parallel = await Promise.all(
  Array.from({ length: 10 }, () =>
    api('/api/matches/demo/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fan1.token}` },
      body: JSON.stringify({ innings: target.innings, over: target.over, bucket: '0-5' }),
    })
  )
);
const createdCount = parallel.filter((r) => r.status === 201).length;
const dupCount = parallel.filter((r) => r.status === 409 && r.body.code === 'duplicate').length;
check('10 parallel POSTs -> 1x201 and 9x409 duplicate', createdCount === 1 && dupCount === 9, `${createdCount}x201, ${dupCount}x409`);

// 4. fan2 and fan3 pick different buckets
const p2 = await api('/api/matches/demo/predictions', {
  method: 'POST',
  headers: { Authorization: `Bearer ${fan2.token}` },
  body: JSON.stringify({ innings: target.innings, over: target.over, bucket: '6-10' }),
});
const p3 = await api('/api/matches/demo/predictions', {
  method: 'POST',
  headers: { Authorization: `Bearer ${fan3.token}` },
  body: JSON.stringify({ innings: target.innings, over: target.over, bucket: '11+' }),
});
check('fan2 and fan3 predictions accepted', p2.status === 201 && p3.status === 201);

// 5. Validation & auth checks
const badBucket = await api('/api/matches/demo/predictions', {
  method: 'POST',
  headers: { Authorization: `Bearer ${fan2.token}` },
  body: JSON.stringify({ innings: target.innings, over: target.over, bucket: '7-9' }),
});
check('Invalid bucket -> 400', badBucket.status === 400);

const noAuth = await api('/api/matches/demo/predictions', {
  method: 'POST',
  body: JSON.stringify({ innings: target.innings, over: target.over, bucket: '0-5' }),
});
check('No token -> 401', noAuth.status === 401);

const badMatch = await api('/api/matches/nope/predictions', {
  method: 'POST',
  headers: { Authorization: `Bearer ${fan2.token}` },
  body: JSON.stringify({ innings: target.innings, over: target.over, bucket: '0-5' }),
});
check('Unknown match -> 404', badMatch.status === 404);

// 6. Wait until first ball of target over appears, then assert 409 locked
let started = false;
let overBalls = [];
let since = 0;
const deadlineStart = Date.now() + 30000;
while (Date.now() < deadlineStart) {
  const { body } = await api(`/api/matches/demo/balls?since=${since}`);
  if (body.balls?.length) {
    since = body.balls.at(-1).seq;
    for (const b of body.balls) {
      if (b.cycle === target.cycle && b.innings === target.innings && b.over === target.over) {
        started = true;
        overBalls.push(b);
      }
    }
  }
  if (started) break;
  await sleep(400);
}
check('First ball of target over arrived', started);

const lateRes = await api('/api/matches/demo/predictions', {
  method: 'POST',
  headers: { Authorization: `Bearer ${fan2.token}` },
  body: JSON.stringify({ innings: target.innings, over: target.over, bucket: '0-5' }),
});
check('Late prediction -> 409 locked', lateRes.status === 409 && lateRes.body.code === 'locked', `${lateRes.status} ${lateRes.body.code}`);

// 7. Wait until over has 6 legal balls
const deadlineEnd = Date.now() + 30000;
while (overBalls.filter(isLegal).length < 6 && Date.now() < deadlineEnd) {
  await sleep(400);
  const { body } = await api(`/api/matches/demo/balls?since=${since}`);
  if (body.balls?.length) {
    since = body.balls.at(-1).seq;
    for (const b of body.balls) {
      if (b.cycle === target.cycle && b.innings === target.innings && b.over === target.over) {
        overBalls.push(b);
      }
    }
  }
}
check('Target over reached 6 legal balls', overBalls.filter(isLegal).length === 6);

const actualRuns = overBalls.reduce((s, b) => s + b.runs, 0);
const exp1 = scoreBucket('0-5', actualRuns);
const exp2 = scoreBucket('6-10', actualRuns);
const exp3 = scoreBucket('11+', actualRuns);

// 8. Poll leaderboard until scores appear (timeout 20s)
let scored = false;
const deadlineLb = Date.now() + 20000;
let lb = [];
while (Date.now() < deadlineLb) {
  const { body } = await api('/api/matches/demo/leaderboard');
  lb = body.leaderboard || [];
  const f1 = lb.find((r) => r.userId === fan1.id);
  const f2 = lb.find((r) => r.userId === fan2.id);
  const f3 = lb.find((r) => r.userId === fan3.id);
  if (f1 && f2 && f3) {
    check(
      'Leaderboard scores match 10/3/0 rules',
      f1.points === exp1 && f2.points === exp2 && f3.points === exp3,
      `actualRuns=${actualRuns} (${bucketOf(actualRuns)}), got=${f1.points}/${f2.points}/${f3.points}, expected=${exp1}/${exp2}/${exp3}`
    );
    scored = true;
    break;
  }
  await sleep(400);
}
if (!scored) {
  check('Leaderboard scores appeared within 20s', false);
}

console.log(`FINAL RESULT: ${failures === 0 ? 'PASS' : 'FAIL'}`);
process.exit(failures === 0 ? 0 : 1);
