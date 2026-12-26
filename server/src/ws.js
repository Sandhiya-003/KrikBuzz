import { WebSocketServer, WebSocket } from 'ws';
import { query } from './db.js';
import hub from './hub.js';
import { toBallMessage, recordActivity } from './simulator.js';
import { createSyncState } from './ws-sync.js';
import { ballCache, replayLimiter } from './ball-cache.js';

const MAX_BUFFERED_BYTES = 1024 * 1024; // 1 MB
const HEARTBEAT_MS = 30_000;
const STATS_LOG_MS = 60_000;

const matchesMap = new Map(); // matchId -> { clients: Set<client>, unsubscribe: fn }
let activeWss = null;
let heartbeatTimer = null;
let statsTimer = null;

function countClients() {
  let total = 0;
  for (const entry of matchesMap.values()) {
    total += entry.clients.size;
  }
  return total;
}

export function getWsClientCount() {
  return countClients();
}

function safeSend(ws, data) {
  if (ws.readyState !== WebSocket.OPEN) return false;
  if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
    ws.terminate();
    return false;
  }
  try {
    ws.send(data);
    return true;
  } catch {
    return false;
  }
}

function removeClient(matchId, client) {
  const entry = matchesMap.get(matchId);
  if (!entry) return;
  entry.clients.delete(client);
  if (entry.clients.size === 0) {
    entry.unsubscribe();
    matchesMap.delete(matchId);
  }
}

async function loadReplayBalls(matchId, since) {
  const cached = ballCache.getSince(matchId, since);
  if (cached.hit) {
    return cached.balls;
  }
  return replayLimiter.run(`${matchId}:${since}`, async () => {
    const { rows } = await query(
      'SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC',
      [matchId, since]
    );
    return rows.map(toBallMessage);
  });
}

async function runCatchup(matchId, client) {
  if (client.catchingUp || client.closed) return;
  client.catchingUp = true;
  client.sync.startCatchup();

  try {
    const balls = await loadReplayBalls(matchId, client.sync.lastSent);
    if (client.closed) return;

    const toSend = client.sync.onReplay(balls);
    for (const msg of toSend) {
      safeSend(client.ws, JSON.stringify(msg));
    }

    while (client.sync.buffer.length > 0) {
      const flushed = client.sync.flush();
      for (const msg of flushed) {
        safeSend(client.ws, JSON.stringify(msg));
      }
    }
    client.sync.goLive();
  } catch (err) {
    console.error('WS catch-up error:', err);
    if (!client.closed) {
      client.sync.goLive();
    }
  } finally {
    client.catchingUp = false;
  }
}

function getOrCreateMatchEntry(matchId) {
  let entry = matchesMap.get(matchId);
  if (entry) return entry;

  const clients = new Set();
  const unsubscribe = hub.subscribe(matchId, (msg) => {
    const serialized = JSON.stringify(msg);
    for (const client of [...clients]) {
      const res = client.sync.onLive(msg);
      if (res.action === 'send' || res.action === 'send_raw') {
        safeSend(client.ws, serialized);
      } else if (res.action === 'catchup') {
        runCatchup(matchId, client);
      }
    }
  });

  entry = { clients, unsubscribe };
  matchesMap.set(matchId, entry);
  return entry;
}

async function handleConnection(ws, url) {
  recordActivity();
  const matchId = url.searchParams.get('matchId');
  const rawSince = url.searchParams.get('since') ?? '0';

  if (!matchId || !/^\d+$/.test(rawSince)) {
    ws.close(4400, 'bad request');
    return;
  }
  const since = Number(rawSince);

  const maxClients = Number(process.env.MAX_WS_CLIENTS) || 5000;
  if (countClients() >= maxClients) {
    ws.close(4429, 'too many connections');
    return;
  }

  try {
    if (!ballCache.hasKnownMatch(matchId)) {
      const { rows } = await query('SELECT id FROM matches WHERE id = $1', [matchId]);
      if (ws.readyState !== WebSocket.OPEN) return;
      if (rows.length === 0) {
        ws.close(4404, 'match not found');
        return;
      }
      ballCache.addKnownMatch(matchId);
    }
  } catch (err) {
    console.error('WS match lookup failed:', err);
    ws.close(1011, 'internal error');
    return;
  }

  const client = {
    ws,
    sync: createSyncState(since),
    isAlive: true,
    closed: false,
    catchingUp: false,
  };

  // Add client in 'syncing' phase BEFORE querying DB so no live balls are dropped
  const entry = getOrCreateMatchEntry(matchId);
  entry.clients.add(client);

  ws.on('pong', () => {
    client.isAlive = true;
  });
  ws.on('message', () => {
    recordActivity();
    // Public read-only stream: ignore all client messages
  });

  const cleanup = () => {
    if (client.closed) return;
    client.closed = true;
    removeClient(matchId, client);
  };
  ws.on('close', cleanup);
  ws.on('error', cleanup);

  try {
    let maxSeq;
    if (matchId === ballCache.matchId && ballCache.isInitialized()) {
      maxSeq = ballCache.getMaxSeq();
    } else {
      maxSeq = await replayLimiter.run(`max:${matchId}`, async () => {
        const { rows: maxRows } = await query(
          'SELECT COALESCE(MAX(seq), 0)::int AS max_seq FROM balls WHERE match_id = $1',
          [matchId]
        );
        return maxRows[0].max_seq;
      });
    }
    if (client.closed) return;

    if (client.sync.checkReset(maxSeq)) {
      safeSend(ws, JSON.stringify({ type: 'reset', matchId, maxSeq }));
    }

    const replayBalls = await loadReplayBalls(matchId, client.sync.lastSent);
    if (client.closed) return;

    const replayMsgs = client.sync.onReplay(replayBalls);
    for (const msg of replayMsgs) {
      safeSend(ws, JSON.stringify(msg));
    }

    while (client.sync.buffer.length > 0) {
      const flushed = client.sync.flush();
      for (const msg of flushed) {
        safeSend(ws, JSON.stringify(msg));
      }
    }
    // Switch to 'live' synchronously right after final empty-buffer check
    client.sync.goLive();

    safeSend(ws, JSON.stringify({ type: 'synced', matchId, seq: client.sync.lastSent }));
  } catch (err) {
    console.error('WS replay failed:', err);
    ws.close(1011, 'replay failed');
  }
}

export function attachWebSocket(server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  activeWss = wss;

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', 'http://localhost');
    if (!url.pathname.startsWith('/ws')) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      handleConnection(ws, url);
    });
  });

  heartbeatTimer = setInterval(() => {
    for (const entry of matchesMap.values()) {
      for (const client of [...entry.clients]) {
        if (!client.isAlive) {
          client.ws.terminate();
          continue;
        }
        client.isAlive = false;
        try {
          client.ws.ping();
        } catch {
          // ignore
        }
      }
    }
  }, HEARTBEAT_MS);
  heartbeatTimer.unref?.();

  statsTimer = setInterval(() => {
    console.log(`[ws] connected clients: ${countClients()}`);
  }, STATS_LOG_MS);
  statsTimer.unref?.();

  server.on('close', closeAllWebSockets);
  return wss;
}

export function closeAllWebSockets() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (statsTimer) {
    clearInterval(statsTimer);
    statsTimer = null;
  }
  for (const entry of matchesMap.values()) {
    for (const client of [...entry.clients]) {
      client.closed = true;
      try {
        client.ws.terminate();
      } catch {
        // ignore
      }
    }
    entry.clients.clear();
    entry.unsubscribe();
  }
  matchesMap.clear();
  if (activeWss) {
    try {
      activeWss.close();
    } catch {
      // ignore
    }
    activeWss = null;
  }
}
