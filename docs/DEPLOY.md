# Deployment Checklist

Host-agnostic checklist for deploying **Krikbuzz Live** as a single Node.js web service (API + WebSockets + static `client/dist`).

## Build & Start
- **Node version**: `20+` (see `.nvmrc` and `engines.node`).
- **Build command**: `npm run build` (installs client deps, builds `client/dist`, installs server deps).
- **Start command**: `npm start` (`node server/src/index.js`).
- **Health check path**: `GET /api/health` (instant, DB-free, returns `{"status":"ok"}`).

## Required Environment Variables
Set these in your host's environment panel (never commit `.env`):
- `DATABASE_URL` — Neon Postgres connection string.
- `JWT_SECRET` — random string, at least 32 characters (e.g. `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` — seeded admin account credentials.

Optional variables:
- `DEMO_FAN_EMAIL` / `DEMO_FAN_PASSWORD` — optional seeded demo fan account (role always `fan`).
- `GEMINI_API_KEY` / `GEMINI_MODEL` — enables AI commentary, chat moderation, and Ask classification (defaults safely to fallbacks if unset).
- `COMMENTARY_ENABLED` (`true`), `BALL_INTERVAL_MS` (`2500`), `SIM_AUTOSTART` (`true`), `MAX_WS_CLIENTS` (`5000`), `CORS_ORIGINS` (comma-separated).

## Hosting Notes
- **WebSockets**: Ensure your host supports HTTP Upgrade requests to `/ws` over TLS (`wss://`).
- **Keep-alive ping**: On free-tier hosts that sleep after inactivity, configure an uptime monitor to ping `GET /api/health` every 5 minutes.
- **Restarts**: On startup, `migrate()` is idempotent, `catchUpScoring()` finishes any pending completed overs, `commentary_cache` is loaded into memory, and the simulator resumes from `MAX(seq)` in Postgres.

## Post-Deploy Verification
```bash
node server/scripts/verify-live.js https://YOUR-APP.example.com 50 60
```
Expect all 10 checks to print `PASS` and exit code `0`.
