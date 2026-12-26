import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import bcrypt from 'bcryptjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const POOL_DEBUG = process.env.POOL_DEBUG === 'true';

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('localhost') ? false : { rejectUnauthorized: false },
  max: 10,
  connectionTimeoutMillis: 5_000,
  idleTimeoutMillis: 10_000,
  keepAlive: true,
  statement_timeout: 8_000,
  query_timeout: 8_000,
});

function logPoolStats(reason) {
  console.warn(
    `[pool:${reason}] totalCount=${pool.totalCount} idleCount=${pool.idleCount} waitingCount=${pool.waitingCount}`
  );
}

pool.on('error', (err) => {
  console.error('Idle Postgres client error:', err.message);
  if (POOL_DEBUG) logPoolStats('error');
});

pool.on('connect', (client) => {
  client.on('error', (err) => {
    console.error('Postgres client error:', err.message);
    if (POOL_DEBUG) logPoolStats('client-error');
  });
});

if (POOL_DEBUG) {
  const debugTimer = setInterval(() => {
    if (pool.waitingCount > 0) {
      logPoolStats('waiting');
    }
  }, 10_000);
  debugTimer.unref?.();
}

const RETRYABLE_CODES = new Set([
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'ECONNREFUSED',
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
  '08001', // sqlclient_unable_to_establish_sqlconnection
  '08004', // sqlserver_rejected_establishment_of_sqlconnection
  '08006', // connection_failure
]);

export function isRetryableDbError(err) {
  if (!err) return false;
  if (err.code && RETRYABLE_CODES.has(String(err.code))) return true;
  const msg = String(err.message || '');
  return /Connection terminated|timeout|ECONNRESET|socket hang up/i.test(msg);
}

export function withTimeout(promise, ms, label = 'DB operation') {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${label} timed out after ${ms}ms`);
      err.code = 'ETIMEDOUT';
      reject(err);
    }, ms);
    timer.unref?.();
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    clearTimeout(timer);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function queryWithRetry(
  text,
  params,
  { poolImpl = pool, maxRetries = 1, backoffMs = 100 } = {}
) {
  let lastErr;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await poolImpl.query(text, params);
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries && isRetryableDbError(err)) {
        if (POOL_DEBUG) logPoolStats(`retry-${attempt + 1}`);
        if (backoffMs > 0) await sleep(backoffMs);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

export const query = (text, params) => queryWithRetry(text, params);

export async function withMatchLock(client, matchId) {
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`match:${matchId}`]);
}

export async function migrate() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(sql);

  await pool.query(
    `ALTER TABLE users
       ADD COLUMN IF NOT EXISTS abuse_strikes INTEGER NOT NULL DEFAULT 0,
       ADD COLUMN IF NOT EXISTS blocked BOOLEAN NOT NULL DEFAULT false,
       ADD COLUMN IF NOT EXISTS blocked_at TIMESTAMPTZ`
  );

  await pool.query(
    `INSERT INTO matches (id, team_a, team_b, status)
     VALUES ('demo', 'India', 'Australia', 'live')
     ON CONFLICT (id) DO NOTHING`
  );

  const { ADMIN_EMAIL, ADMIN_PASSWORD, DEMO_FAN_EMAIL, DEMO_FAN_PASSWORD } = process.env;
  if (ADMIN_EMAIL && ADMIN_PASSWORD) {
    const hash = await bcrypt.hash(ADMIN_PASSWORD, 10);
    await pool.query(
      `INSERT INTO users (email, password_hash, name, role)
       VALUES ($1, $2, 'Admin', 'admin')
       ON CONFLICT (email) DO UPDATE SET role = 'admin', password_hash = EXCLUDED.password_hash`,
      [ADMIN_EMAIL.toLowerCase(), hash]
    );
  }

  if (DEMO_FAN_EMAIL && DEMO_FAN_PASSWORD) {
    const hash = await bcrypt.hash(DEMO_FAN_PASSWORD, 10);
    await pool.query(
      `INSERT INTO users (email, password_hash, name, role)
       VALUES ($1, $2, 'Demo Fan', 'fan')
       ON CONFLICT (email) DO UPDATE SET role = 'fan', name = 'Demo Fan', password_hash = EXCLUDED.password_hash`,
      [DEMO_FAN_EMAIL.toLowerCase().trim(), hash]
    );
  }
}
