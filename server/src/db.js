import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import bcrypt from 'bcryptjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes('localhost') ? false : { rejectUnauthorized: false },
  max: 10,
  idleTimeoutMillis: 30_000,
  keepAlive: true,
});

pool.on('error', (err) => {
  console.error('Idle Postgres client error:', err.message);
});

pool.on('connect', (client) => {
  client.on('error', (err) => {
    console.error('Postgres client error:', err.message);
  });
});

export const query = (text, params) => pool.query(text, params);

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