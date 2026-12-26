<div align="center">

# 🏏 KRIKBUZZ LIVE

### Every ball. Every fan. Under a second.

*A real-time cricket match centre that millions could keep open through a match, built to survive bad networks, noisy chats and an over-eager AI.*

![Hackathon](https://img.shields.io/badge/BUILT%20FOR-HACKATHON-E8452C?style=for-the-badge)
![Round](https://img.shields.io/badge/ROUND%202-FULL%20STACK%20BUILD-0E5A3A?style=for-the-badge)
![Realtime](https://img.shields.io/badge/REALTIME-WEBSOCKETS-1B4FC4?style=for-the-badge)
![AI](https://img.shields.io/badge/AI-GROUNDED%20GEMINI-F2B632?style=for-the-badge&labelColor=14110F)

![React](https://img.shields.io/badge/React-Vite-20232a?logo=react&logoColor=61DAFB)
![Node](https://img.shields.io/badge/Node-Express-3c873a?logo=node.js&logoColor=white)
![Postgres](https://img.shields.io/badge/Postgres-Neon-336791?logo=postgresql&logoColor=white)
![WebSocket](https://img.shields.io/badge/ws-WebSocket-111827)
![PWA](https://img.shields.io/badge/PWA-offline%20scorecard-5A0FC8)

**[🔴 Live demo](https://YOUR-LIVE-LINK-HERE)** · **[📐 Architecture](ARCHITECTURE.md)** · **[🧠 Walkthrough notes](docs/WALKTHROUGH.md)**

</div>

---

## 🎟️ The Brief (a hackathon story)

This project was built for a hackathon, **Round 2 (Build) of the Full Stack Developer track**, with a deadline and a very specific challenge:

> When a match is on, millions of fans open the same screen at the same second. The score must update in under a second for everyone, a fan who loses network must catch up **without missing a ball**, and the app should feel alive.

So Krikbuzz Live is not a score page. It is a **match centre**: live scoreboard, ball-by-ball feed with commentary, over-by-over predictions, a leaderboard, fan chat and an "Ask the match" assistant, all running on a demo match that never stops.

---

## 🏟️ The Toss: What You Get

| | Feature | What it does |
|---|---|---|
| 📡 | **Live scoreboard** | Runs, wickets, overs (legal balls only) and run rate, correct to the ball |
| 🎙️ | **Ball-by-ball commentary** | One AI-written line per ball, generated from that ball's data only |
| 🔁 | **Reconnect without gaps** | Lose network, come back, and every missed ball is replayed in order |
| 🎯 | **Over predictions** | Pick the runs bucket for the next over. Locked when the over starts |
| 🏆 | **Live leaderboard** | 10 points for the exact bucket, 3 for the neighbouring one |
| 💬 | **Fan chat** | Realtime, rate-limited, AI-moderated |
| 🧠 | **Ask the match** | Questions answered from stored balls, never from imagination |
| 🛡️ | **Roles** | `fan` and `admin`, enforced on the server |

---

## 📋 Scorecard: Feature Status

Legend: ✅ built and checked · 🟡 built, still being verified · ⬜ not built

| Requirement | Status | Notes |
|---|---|---|
| **M1** Auth and roles | ✅ | bcrypt hashes, JWT bearer tokens, role checked on the server |
| **M2** Live feed and scorecard | ✅ | Every ball stored with a gapless `seq` |
| **M3** Realtime and reconnect replay | ✅ | Replay from the DB, then live, no duplicates |
| **M4** Predictions and leaderboard | ✅ | Advisory lock, one pick per fan per over, idempotent scoring |
| **M5** Fan chat | ✅ | 5 messages per 10 s, word list plus AI moderation (HTTP 422) |
| **M6a** Grounded commentary | ✅ | Validated, cached, template fallback |
| **M6b** Ask the match | ✅ | Gemini only classifies, code computes the answer |
| **M7** Product quality | 🟡 | Responsive, loading, empty and error states, accessibility pass |
| **G1** Redis, 2 instances | ⬜ | Designed in ARCHITECTURE.md, not built |
| **G2** Innings summary | 🟡 | Update this line to match your build |
| **Bonus** PWA offline scorecard | 🟡 | Update this line to match your build |
| **Bonus** Wicket push notifications | 🟡 | Update this line to match your build |
| **Bonus** Voice "Ask the match" | ⬜ | Not built |

---

## 🧢 Playing XI: Tech Stack

| Position | Pick | Why |
|---|---|---|
| Opener | **React + Vite** | Fast dev loop, mobile-first UI |
| Opener | **Node + Express** | One service serves the API, the build and the sockets |
| Wicketkeeper | **PostgreSQL (Neon)** | Source of truth for balls, predictions, chat |
| Fast bowler | **`ws`** | Native WebSockets with full control over replay |
| Spinner | **Gemini API** | Commentary, moderation, question classification (server only) |
| All-rounder | **JWT + bcrypt** | Simple, stateless auth |
| 12th man | **Service worker** | Offline scorecard and installable app |

---

## 🗺️ The Field Map: Architecture

```mermaid
flowchart LR
    SIM[Ball simulator<br/>seeded script, loops forever] -->|insert with seq| DB[(Postgres)]
    DB --> HUB[In-process event hub]
    HUB --> WS[WebSocket hub]
    WS --> FANS[Fans]
    HUB --> COM[Commentary orchestrator]
    COM <--> GEM[Gemini]
    FANS -->|REST| API[Express API]
    API --> DB
    API --> GEM
```

Full diagrams, the data model and the trade-offs live in **[ARCHITECTURE.md](ARCHITECTURE.md)**.

---

## 🧤 Three Plays Worth Watching

### 1. The Catch-Up (reconnect without missing a ball)
1. The client remembers its last `seq`.
2. It reconnects to `/ws?matchId=demo&since=<seq>`.
3. The server starts **buffering** live balls for that client.
4. It sends every stored ball after `since` from the database, in order.
5. It flushes the buffer, skips duplicates, then switches to live.

If a gap ever appears, the server fills it from the database instead of trusting the live message.

### 2. The Lock (fair predictions)
A prediction can only target the **next** over. The moment the first delivery of that over is stored, it is locked. The insert and the lock check run inside one database transaction guarded by an advisory lock, so no prediction can slip in late, even if two requests race. Scoring runs after the over and can safely run twice without changing the result.

### 3. The Umpire (keeping the AI honest)
| Feature | What the AI may do | What code does |
|---|---|---|
| Commentary | Phrase one line about one ball | Rejects digits, banned words and unknown names, then falls back to a template line |
| Ask the match | Pick **one intent** from a fixed list | Runs the query on the database, writes the answer from a template, then checks every number in it |
| Chat moderation | Say "abusive" or "fine" | Word list runs first. If the AI fails, chat still works |

When the model fails, the app degrades gracefully. The live feed is never delayed by the AI.

---

## 🚀 Take Guard: Run It Locally

**You need:** Node 20+, a Postgres database (a free Neon project works), and optionally a Gemini API key.

```bash
git clone https://github.com/Sandhiya-003/KrikBuzz.git
cd KrikBuzz

# 1. configure
cp .env.example .env          # then fill in the values below

# 2. install and build
npm run build

# 3. play
npm start                     # http://localhost:4000
```

**Development mode (two terminals):**
```bash
npm run dev:server   # API and WebSocket on :4000
npm run dev:client   # React app on :5173
```

### 🔑 Environment Variables

| Name | Required | Purpose |
|---|---|---|
| `PORT` | no | Server port (default 4000) |
| `DATABASE_URL` | **yes** | Postgres connection string |
| `JWT_SECRET` | **yes** | At least 32 characters. Generate with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | yes | Seeds the admin account on startup |
| `DEMO_FAN_EMAIL`, `DEMO_FAN_PASSWORD` | no | Seeds a ready-made fan account for testers |
| `GEMINI_API_KEY` | no | Without it, commentary uses templates and Ask uses the keyword router |
| `GEMINI_MODEL` | no | Model name used for all AI calls |
| `COMMENTARY_ENABLED` | no | `false` forces template commentary |
| `ASK_HUMANIZE` | no | Toggles the optional friendly rewrite of Ask answers |
| `BALL_INTERVAL_MS` | no | Time between balls (default 2500, max 3000; values above 3000 are clamped) |
| `IDLE_PAUSE_MS` | no | Pause simulator after no activity for this many ms (default 600000; `0` disables) |
| `SIM_AUTOSTART` | no | `false` stops the simulator from starting by itself |
| `MAX_WS_CLIENTS` | no | Connection cap (default 5000) |
| `CORS_ORIGINS` | no | Extra allowed origins for local development |
| `TEST_DATABASE_URL` | for tests | A separate database for the contract tests |

> 🔒 No secrets are committed. `.env` is git-ignored.

### 🧑‍💻 Test Logins

| Role | Email | Password |
|---|---|---|
| Fan | `<DEMO_FAN_EMAIL>` | `<DEMO_FAN_PASSWORD>` |
| Admin | provided privately to evaluators | provided privately to evaluators |

You can also just sign up. Signup always creates a `fan`.

---

## 📡 The Rulebook: API and WebSocket

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/api/health` | none | `{ "status": "ok" }` |
| POST | `/api/auth/signup` | none | `{email,password,name}` returns `{token,user}` |
| POST | `/api/auth/login` | none | `{email,password}` returns `{token,user}` |
| GET | `/api/matches` | none | Matches with current scoreboard |
| GET | `/api/matches/:id/balls?since=<seq>` | none | Every ball after `seq`, ascending |
| POST | `/api/matches/:id/predictions` | fan | `{innings, over, bucket}` with bucket `0-5`, `6-10` or `11+` |
| GET | `/api/matches/:id/leaderboard` | optional | Ranked fans |
| POST | `/api/matches/:id/chat` | fan | 5 per 10 s, 422 if blocked |
| POST | `/api/matches/:id/ask` | fan | `{question}` returns `{answer}` |
| POST | `/api/matches/:id/simulate` | **admin** | 403 for fans, 401 without a token |

**WebSocket:** `/ws?matchId=<id>&since=<seq>`
- Ball messages: `{ "type": "ball", "seq": <increasing integer>, ... }`
- Other messages: `synced`, `reset`, `commentary`, `chat`, `leaderboard_updated`
- Close codes: `4400` bad request · `4404` unknown match · `4429` too many connections

Full request and response shapes are in [ARCHITECTURE.md](ARCHITECTURE.md).

---

## 🧪 Third Umpire: Testing

```bash
npm test                      # unit tests (no database needed)
npm run test:contract         # every endpoint incl. 401, 403, 422, 429 (needs TEST_DATABASE_URL)

# scripts that behave like the evaluators
node server/scripts/ws-load-test.js ws://localhost:4000 50
node server/scripts/ws-reconnect-test.js ws://localhost:4000
node server/scripts/verify-live.js https://YOUR-LIVE-LINK-HERE
```

### ⏱️ Measured Numbers
Fill these in from your own `verify-live.js` run:

| Check | Result |
|---|---|
| 50 clients, max delivery spread | ___ ms |
| Average ball interval | ___ ms |
| Missed deliveries | ___ |
| Cold start to first ball | ___ s |

---

## 🤖 AI Usage Log

- **Gemini is used for:** commentary phrasing, chat moderation, and classifying Ask questions. The model name comes from `GEMINI_MODEL`.
- **It is never trusted with numbers.** Facts come from the database, answers come from templates, and a grounding check rejects any number that was not computed.
- **Prompt injection:** user text is wrapped as data and never treated as instructions.
- **Fallbacks:** template commentary, word-list moderation, keyword router, and an exact refusal sentence.
- **Safety rails:** circuit breakers, concurrency caps and timeouts on every AI call.
- **Building tools:** I used AI coding assistants (Antigravity and Claude) to speed up the build. I reviewed the code, ran the tests and can explain how it works.

---

## ♿ Fair Play: Accessibility

Keyboard-only navigation, visible focus, labelled controls, one polite live region for match events, colour never used alone, reduced-motion support, and layouts tested down to small phones. Add what you tested by hand here.

---

## 🌧️ Rain Delays: Known Limitations

- The demo match is a **seeded, looping script**, not a real feed.
- Chat and Ask rate limits live in memory, so they are **per server instance**.
- One WebSocket process. The scaling plan (Redis pub/sub, several instances, a recent-ball cache) is designed but not built.
- Commentary for a brand-new script position can arrive a moment after the ball.
- Chat messages are not replayed after a reconnect. The history endpoint covers it.
- A role change in a token only takes effect when the token expires.

## 🔭 Next Over: What I'd Build Next

Redis pub/sub across two instances, wicket push notifications, a voice-first "Ask the match" in Hindi and Tamil, and per-language commentary.

---

## 📁 Dressing Room: Project Structure

```
KrikBuzz/
├─ client/        React + Vite app (UI, offline store, service worker)
├─ server/
│  ├─ src/        API, simulator, WebSocket hub, AI modules
│  ├─ scripts/    load, reconnect and live-link checks
│  └─ test/       unit and contract tests
├─ docs/          deploy checklist and walkthrough notes
├─ ARCHITECTURE.md
└─ README.md
```

## 🙌 Man of the Match

Built by **[Sandhiya](https://github.com/Sandhiya-003)** for a hackathon. Player images and any third-party assets are for demonstration in this build only. Replace them with licensed images before any real-world use.

<div align="center">

**Thanks for watching. May your network never drop and your predictions always land in the right bucket. 🏏**

</div>
