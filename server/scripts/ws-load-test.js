import WebSocket from 'ws';

const rawUrl = process.argv[2];
const numClients = Number(process.argv[3] || 50);

if (!rawUrl) {
  console.error('Usage: node scripts/ws-load-test.js <wss-or-ws-url> [clients=50]');
  process.exit(1);
}

const wsBase = rawUrl.replace(/\/+$/, '');
const httpBase = wsBase.replace(/^ws(s?):\/\//, 'http$1://');

const sbRes = await fetch(`${httpBase}/api/matches/demo/scoreboard`);
const sb = await sbRes.json();
const since = sb.lastBall?.seq ?? 0;

console.log(`Connecting ${numClients} clients to ${wsBase}/ws?matchId=demo&since=${since}...`);

const receipts = new Map(); // seq -> number[] (timestamps)
const sockets = [];
let syncedCount = 0;
let allSynced = false;
let liveStartSeq = since;

await new Promise((resolve, reject) => {
  const timeout = setTimeout(() => reject(new Error('Timed out waiting for clients to sync')), 15000);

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
          clearTimeout(timeout);
          resolve();
        }
        return;
      }
      if (allSynced && msg.type === 'ball' && msg.seq > liveStartSeq) {
        const ts = Date.now();
        let list = receipts.get(msg.seq);
        if (!list) {
          list = [];
          receipts.set(msg.seq, list);
        }
        list.push(ts);
        if (list.length === numClients) {
          const spread = Math.max(...list) - Math.min(...list);
          console.log(`seq=${msg.seq} spread=${spread}ms (${numClients}/${numClients})`);
        }
      }
    });

    ws.on('error', (err) => {
      console.error(`Client ${i} error:`, err.message);
    });
  }
});

console.log(`All ${numClients} clients synced. Observing live balls for 12s...`);
await new Promise((r) => setTimeout(r, 12000));

for (const ws of sockets) {
  ws.close();
}

const seqs = Array.from(receipts.keys()).sort((a, b) => a - b);
let maxSpread = 0;
let missedBalls = 0;

for (const seq of seqs) {
  const list = receipts.get(seq);
  if (list.length < numClients) {
    missedBalls += 1;
  }
  const spread = list.length > 1 ? Math.max(...list) - Math.min(...list) : 0;
  if (spread > maxSpread) maxSpread = spread;
}

const pass = seqs.length > 0 && missedBalls === 0 && maxSpread <= 1000;
console.log('--- SUMMARY ---');
console.log(`balls observed: ${seqs.length}`);
console.log(`max spread: ${maxSpread}ms`);
console.log(`balls missed by any client: ${missedBalls}`);
console.log(`RESULT: ${pass ? 'PASS' : 'FAIL'}`);
process.exit(pass ? 0 : 1);
