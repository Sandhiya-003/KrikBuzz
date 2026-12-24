# Krikbuzz Live

Real-time cricket match centre built with Node.js (ESM, Express 4, `ws`, `pg`), PostgreSQL (Neon), and React + Vite. Fans sign up to watch an always-live looping demo match (`India` vs `Australia`) with instant WebSocket delivery and replay-on-reconnect, predict over run buckets for a live leaderboard, chat with rate limiting and AI-assisted moderation, read validated ball-by-ball commentary, and ask grounded questions about the current match.

**Live URL:** _<add your deployed URL here>_

## Feature Status

| ID | Feature | Status | Notes |
| --- | --- | --- | --- |
| M1 | Auth & roles (fan/admin, JWT, seeded admin) | Done | `bcryptjs` hashes, 7-day JWT, `POST /simulate` admin-only |
| M2 | Always-live ball simulator & scoreboard | Done | Deterministic seeded script, gapless `seq`, advisory-locked inserts |
| M3 | WebSocket live feed & replay-on-reconnect | Done | `/ws?matchId=&since=`, buffering, dedupe, reset, heartbeat |
| M4 | Mobile-first React UI | Done | Responsive layout (`320px+`), two-column `>= 768px`, dark mode |
| M5 | Over predictions & live leaderboard | Done | Atomic locking, 10/3/0 scoring, competition ranking, exact-match celebration popup |
| M6 | Realtime fan chat, rate limit & moderation | Done | `5/10s` per user, word list + URL rules + fail-open Gemini |
| M7 | Contract tests, accessibility & hardening | Partial | Contract suite, `helmet`, auth limits, `ErrorBoundary` done; `eslint-plugin-jsx-a11y` and RTL component tests not added yet |
| G1 | AI ball commentary (batched + cached) | Done | Batches of 20, `commentary_cache`, strict validator, template fallback |
| G2 | AI innings summary | Not built | Optional bonus not implemented |
| G3 | Ask the match (grounded Q&A) | Done | Intent-only Gemini + keyword router + grounding check |
| Bonus | PWA offline scorecard & catch-up | Partial | Manifest, icons, handwritten SW, offline snapshot store, stale UI & catch-up banner implemented and unit-tested; manual browser/phone Lighthouse & install checks pending (`scripts/verify-pwa.md`) |
| Bonus | Opt-in Web Push wicket alerts | Partial | VAPID config, `push_subscriptions` table, batched sender, SW handlers, and UI switch implemented and unit-tested; real browser/Android/iOS PWA push delivery requires generated VAPID keys and HTTPS testing |

## Tech Stack

- **Server:** Node.js `>=20` (ESM), Express 4, `ws`, `pg`, `bcryptjs`, `jsonwebtoken`, `helmet`, `cors`, `dotenv`
- **Client:** React 19, Vite 8, plain CSS with CSS variables
- **Database:** PostgreSQL (Neon)
- **AI:** Google Gemini REST API (`GEMINI_MODEL`, default `gemini-3.5-flash-lite`)
- **Tests:** `node:test` (server unit & contract), Vitest (client unit)

## Quick Start

### Prerequisites
- Node.js `20+` (see [.nvmrc](.nvmrc))
- A PostgreSQL database (Neon recommended)

### Single-service production run
```bash
git clone <your-repo-url>
cd KrikBuzz
cp .env.example .env   # fill in DATABASE_URL, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
npm run build
npm start              # serves API, WebSockets, and client/dist on http://localhost:4000
```

### Local dev (two terminals)
```bash
# Terminal 1
npm run dev:server     # http://localhost:4000 (auto-reloads on change)

# Terminal 2
npm run dev:client     # http://localhost:5173 (proxies /api and /ws to :4000)
```

### Environment Variables

| Name | Required | Default | Purpose |
| --- | --- | --- | --- |
| `PORT` | No | `4000` | HTTP & WebSocket listen port |
| `DATABASE_URL` | Yes | — | Neon Postgres connection string |
| `TEST_DATABASE_URL` | Contract tests only | — | Separate DB/branch for in-process contract tests |
| `JWT_SECRET` | Yes | — | Random secret (`>= 32` chars; generate via `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) |
| `ADMIN_EMAIL` | Yes | — | Seeded admin login email |
| `ADMIN_PASSWORD` | Yes | — | Seeded admin password |
| `DEMO_FAN_EMAIL` | No | — | Optional seeded demo fan email (role always `fan`) |
| `DEMO_FAN_PASSWORD` | No | — | Optional seeded demo fan password |
| `GEMINI_API_KEY` | No | `""` | Server-side Gemini API key (empty uses fallbacks) |
| `GEMINI_MODEL` | No | `gemini-3.5-flash-lite` | Gemini model ID |
| `COMMENTARY_ENABLED` | No | `true` | Set `false` to skip Gemini commentary |
| `BALL_INTERVAL_MS` | No | `2500` | Delay between simulated deliveries in ms |
| `SIM_AUTOSTART` | No | `true` | Set `false` to disable automatic ball simulation |
| `MAX_WS_CLIENTS` | No | `5000` | Max concurrent WebSocket connections |
| `CORS_ORIGINS` | No | `""` | Comma-separated extra allowed origins for dev |

## Test Logins

- **Fan account:** Set `DEMO_FAN_EMAIL` and `DEMO_FAN_PASSWORD` in your environment to seed `Demo Fan` (role always `fan`) on startup, or sign up directly in the app.
- **Admin account:** Admin credentials are provided to evaluators in the submission notes (configured via `ADMIN_EMAIL` / `ADMIN_PASSWORD`).

## API Reference

| Method | Path | Auth | Body / Query | Success | Error codes |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/api/health` | Public | — | `200 { status: "ok" }` | — |
| `GET` | `/api/health/deep` | Public | — | `200 { status, db, simulator, wsClients }` | — |
| `POST` | `/api/auth/signup` | Public | `{ email, password, name }` | `201 { token, user }` | `400`, `409`, `429` |
| `POST` | `/api/auth/login` | Public | `{ email, password }` | `200 { token, user }` | `400`, `401`, `429` |
| `GET` | `/api/auth/me` | Bearer | — | `200 { user }` | `401` |
| `GET` | `/api/matches` | Public | — | `200 { matches }` | `500` |
| `GET` | `/api/matches/:id/balls` | Public | `?since=<seq>` | `200 { balls }` | `400`, `404` |
| `GET` | `/api/matches/:id/snapshot` | Public | — | `200 { matchId, cycle, lastSeq, balls }` | `404` |
| `GET` | `/api/matches/:id/scoreboard` | Public | — | `200 { innings, current, lastBall }` | `404` |
| `GET` | `/api/matches/:id/commentary` | Public | `?since=<seq>` | `200 { commentary }` | `400`, `404` |
| `POST` | `/api/matches/:id/simulate` | Admin | — | `200 { ok: true, ball }` | `401`, `403`, `404` |
| `POST` | `/api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` | `201 { prediction }` | `400`, `401`, `404`, `409` (`duplicate`/`locked`/`not_open`) |
| `GET` | `/api/matches/:id/predictions/open` | Optional | — | `200 { open, mine }` | `404` |
| `GET` | `/api/matches/:id/predictions/mine` | Bearer | — | `200 { predictions }` | `401`, `404` |
| `GET` | `/api/matches/:id/leaderboard` | Optional | — | `200 { leaderboard, me }` | `404` |
| `POST` | `/api/matches/:id/chat` | Bearer | `{ text }` | `201 { message }` | `400`, `401`, `404`, `422`, `429` |
| `GET` | `/api/matches/:id/chat` | Public | `?limit=50` | `200 { messages }` | `400`, `404` |
| `POST` | `/api/matches/:id/ask` | Bearer | `{ question }` | `200 { answer, intent }` | `400`, `401`, `404`, `429`, `503` |

### WebSocket Contract (`/ws?matchId=<id>&since=<seq>`)
- **Close codes:** `4400` bad request (missing `matchId` or invalid `since`), `4404` match not found, `4429` too many connections.
- **Message types:**
  - `ball` (sequenced, replayed on connect, gap-checked)
  - `synced` (`{ type: "synced", matchId, seq }`, marks end of replay)
  - `reset` (`{ type: "reset", matchId, maxSeq }`, when client `since > maxSeq`)
  - `commentary`, `chat`, `leaderboard_updated` (forwarded to `live` clients only; never buffered or replayed)

## Running Tests & Scripts

```bash
# Unit tests (server + client, no DB needed)
npm test

# Contract tests (against running server or TEST_DATABASE_URL)
BASE_URL=http://localhost:4000 npm --prefix server run test:contract

# Load & E2E verification scripts (in /server)
node scripts/ws-load-test.js ws://localhost:4000 50
node scripts/predictions-check.js http://localhost:4000
node scripts/chat-check.js http://localhost:4000
node scripts/ask-check.js http://localhost:4000
node scripts/verify-live.js http://localhost:4000 50 60
```

## AI Usage Log

- **Provider & Model:** Google Gemini REST API (`GEMINI_MODEL`, default `gemini-3.5-flash-lite`), called only from the server with `x-goog-api-key` header (never in URLs, never logged, never sent to the client).
- **Ball Commentary:** Batches of **20 balls** per request, cached in `commentary_cache` by `(position, fingerprint)`. Post-generation validator (`validateLine`) rejects digits, banned words (e.g. `century`, `score`, `target`, `win`), unknown capitalised names, newlines, length `> 140`, and wicket-signal mismatches. Failures fall back to deterministic template lines (`templateLine`).
- **Chat Moderation:** Deterministic word-list + URL rules run first. If allowed, Gemini classifies the message (wrapped in `"""` delimiters, treating content as data). Fails open (`source: 'unavailable'`) on timeout/error/empty key so chat stays usable.
- **Ask the Match:** Gemini only classifies questions into a fixed intent enum (plus optional `innings` and `player`) without seeing match data. Code queries Postgres, formats a fixed template, and runs `assertGrounded` so no invented number can reach the user. Fallback is `keywordRoute`; refusals return `"I cannot answer that from the match data."`.
- **Reliability Rails:** Shared `createBreaker` (5 consecutive failures -> cooldown: `60s` for moderation/Ask, `120s` for commentary), concurrency caps (`5` in-flight for moderation/Ask, `1` batch for commentary), and strict `AbortSignal.timeout`.
- **Development Assistance:** Built iteratively with Antigravity; code was reviewed to stay simple, readable, and interview-explainable.

## Accessibility & Known Limitations

- Landmarks (`header`, `nav`, `main`), skip link, single `<h1>`, `lang="en"`, per-tab `document.title`, `>= 44px` touch targets, arrow-key tab bar and prediction radiogroup, polite `aria-live` regions, `prefers-reduced-motion`, and dark mode.
- **Note**: Manual screen-reader pass (NVDA/VoiceOver) has not been run yet.
- **Local Player Photos**: Optional licensed square `.webp` portraits (`256x256+`) can be placed in `client/public/players/<slug>.webp` (see `client/public/players/README.md`). Missing photos fall back to local initials avatars with no remote requests.
- **Known limitations:** In-memory rate limits (`chat`, `ask`, `auth`) are per instance; the WebSocket hub is in-process (single instance); the demo match is a deterministic looping script, not a live feed; chat messages are not replayed over WS (refetched via `GET /chat` on reconnect); JWT role claims remain valid until token expiry.
- **Next steps:** Redis pub/sub for horizontal scaling, Redis-backed rate limiting, AI innings summaries (`G2`), `eslint-plugin-jsx-a11y`, and React Testing Library component tests.

## Project Structure

```text
KrikBuzz/
├── client/src/           # React + Vite app (lib/, components/, styles.css)
├── server/src/           # Express API, simulator, WS hub, AI modules, routes/
├── server/test/          # Unit tests + contract/ suite
├── server/scripts/       # Load, feature, and verify-live scripts
├── docs/                 # DEPLOY.md, WALKTHROUGH.md
├── ARCHITECTURE.md
└── README.md
```

See also [ARCHITECTURE.md](ARCHITECTURE.md), [docs/DEPLOY.md](docs/DEPLOY.md), and [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md).

## Licence

No licence specified.
