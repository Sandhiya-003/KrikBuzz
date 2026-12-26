# Krikbuzz Live
 
**A real-time cricket match centre: live scores, ball-by-ball commentary, over predictions, fan chat and an "Ask the match" assistant.**
 
Krikbuzz Live was built for a hackathon (Round 2, Full Stack Developer track). The challenge was to build the screen that fans keep open during a match, and to make it fast, reliable on poor networks and safe to use with AI.
 
| | |
|---|---|
| **Live app** | https://krikbuzz-live-jrn7.onrender.com/ |
| **Architecture** | [ARCHITECTURE.md](ARCHITECTURE.md) |
| **Deployment guide** | [docs/DEPLOY.md](docs/DEPLOY.md) |
| **Walkthrough notes** | [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md) |
 
---
 
## Table of contents
 
1. [What is this project?](#1-what-is-this-project)
2. [Cricket terms used in this document](#2-cricket-terms-used-in-this-document)
3. [How the demo match works](#3-how-the-demo-match-works)
4. [Features](#4-features)
5. [Using the app](#5-using-the-app)
6. [How it works (technical overview)](#6-how-it-works-technical-overview)
7. [Tech stack](#7-tech-stack)
8. [Getting started](#8-getting-started)
9. [Configuration](#9-configuration)
10. [API reference](#10-api-reference)
11. [Testing](#11-testing)
12. [Deployment](#12-deployment)
13. [Project structure](#13-project-structure)
14. [Design decisions and limitations](#14-design-decisions-and-limitations)
15. [Roadmap](#15-roadmap)
16. [Credits](#16-credits)
 
---
 
## 1. What is this project?
 
When a cricket match is on, millions of fans open the same screen at the same moment. Three things matter to them:
 
1. **Speed.** The score must update for everyone within about a second.
2. **Reliability.** A fan whose network drops must come back and see every ball they missed, in order.
3. **Engagement.** The screen should feel alive, with commentary, predictions and chat.
 
Krikbuzz Live addresses all three. It is a web application (it also installs as an app on a phone) made up of:
 
- a **server** that stores every delivery and pushes it to all connected fans instantly,
- a **web client** that shows the live scoreboard, a ball-by-ball feed and the interactive features,
- an **AI layer** that writes commentary, moderates chat and answers questions about the match, with strict safeguards so it cannot invent statistics.
 
Because real match data feeds are not freely available, the project includes a **ball simulator** that plays a seeded 5-over match between India and Australia, again and again, so the app is always live and can be tested at any time. The match is simulated. It is not real cricket data.
 
---
 
## 2. Cricket terms used in this document
 
You do not need to know cricket to read the rest of this document. These are the terms that appear.
 
| Term | Meaning |
|---|---|
| **Ball / delivery** | One throw of the ball by the bowler towards the batter. |
| **Over** | A set of 6 legal balls bowled by the same bowler. |
| **Innings** | One team's turn to bat. A match has two innings, and the demo uses 5 overs each. |
| **Run** | The unit of scoring. The team with more runs wins. |
| **Wicket** | A batter being dismissed ("out"). |
| **Wide / no-ball** | Illegal deliveries. They add a run to the score but do not count as one of the 6 balls in the over. |
| **Run rate** | Runs scored per over (runs x 6 divided by legal balls). |
| **Four / six** | A hit worth 4 or 6 runs. |
 
Technical terms:
 
| Term | Meaning |
|---|---|
| **WebSocket** | A connection that stays open so the server can send data to the browser at any time, without the browser asking. |
| **seq (sequence number)** | A counter attached to every ball (1, 2, 3, ...). It lets a client know exactly which balls it has and which it missed. |
| **Replay** | Sending a returning client all the balls it missed, in order. |
| **Grounded AI** | An AI feature whose factual content is computed by code from stored data, not invented by the model. |
 
---
 
## 3. How the demo match works
 
- The simulator bowls **one ball every 2.5 seconds** (never slower than 3 seconds).
- A match is 2 innings of 5 overs. India bat first, then Australia.
- Wides and no-balls add runs but are not legal balls.
- When the second innings ends, the match starts over and keeps looping. A counter called the **cycle** separates one loop from the next, so predictions from different loops never mix. The `seq` counter keeps increasing across loops and never resets.
- The sequence of deliveries comes from a fixed, seeded script, so the match is deterministic and repeatable.
- To protect free-tier database limits, the simulator **pauses after 10 minutes with no visitors** and resumes as soon as someone opens the app. Health checks do not count as visitors. See [Design decisions](#14-design-decisions-and-limitations).
 
---
 
## 4. Features
 
| Area | What it does |
|---|---|
| **Accounts and roles** | Sign up and log in. Two roles, `fan` and `admin`, enforced on the server. Sign-up always creates a fan. |
| **Live scoreboard** | Runs, wickets, overs and run rate, calculated from the stored balls and correct to the ball. Only the batting team shows a live score. |
| **Ball-by-ball feed** | Every delivery with bowler, batter, runs, extras, wickets and one line of commentary. |
| **Real-time delivery** | Every ball is pushed to every connected fan over WebSockets. |
| **Catch-up after disconnect** | A client reconnects with its last `seq` and receives every missed ball in order before live balls resume. |
| **Over predictions** | Before each over, fans predict the runs bucket for the next over (0-5, 6-10 or 11+). Predictions lock when the over starts. One prediction per fan per over. |
| **Leaderboard** | Scores update after each over: 10 points for the exact bucket, 3 for the neighbouring bucket. |
| **Fan chat** | Real-time chat per match, limited to 5 messages per 10 seconds per user, with moderation. |
| **AI commentary** | One line per ball, generated from that ball's data only. Never delays the feed. |
| **Ask the match** | Ask questions such as "Who is the top scorer?" and get answers computed from stored data. Questions the data cannot answer are refused. |
| **Offline scorecard (PWA)** | The app is installable and shows the last known scorecard when offline, clearly labelled, then catches up when the network returns. |
| **Accessibility** | Keyboard navigation, screen-reader labels, visible focus, reduced-motion support and responsive layouts. |
 
---
 
## 5. Using the app
 
1. **Sign up or log in.** Create a fan account, or use the demo account listed in [Test accounts](#test-accounts).
2. **Live tab.** Watch the scoreboard, the current over and the ball-by-ball feed. A badge shows the connection state (Live, Reconnecting or Offline).
3. **Predict tab.** Choose a runs bucket for the upcoming over and lock it in. Once the over starts, the choice is final. When the over ends, you are scored. Only an exact match triggers the celebration pop-up.
4. **Leaderboard tab.** See the ranking of all fans.
5. **Chat tab.** Talk with other fans. Abusive messages are blocked.
6. **Ask tab.** Type a question or tap a suggestion. Answers come from the recorded balls of the current match.
 
### Test accounts
 
| Role | Email | Password |
|---|---|---|
| Fan | `<DEMO_FAN_EMAIL>` | `<DEMO_FAN_PASSWORD>` |
| Admin | Provided privately to evaluators | Provided privately to evaluators |
 
---
 
## 6. How it works (technical overview)
 
```mermaid
flowchart LR
    SIM["Ball simulator<br/>(seeded script, loops)"] -->|"insert ball with seq"| DB[("PostgreSQL")]
    DB --> HUB["In-process event hub"]
    HUB --> WS["WebSocket server"]
    WS --> FANS["Fans (browsers / installed app)"]
    HUB --> COM["Commentary orchestrator"]
    COM <--> GEM["Gemini API"]
    FANS -->|"REST requests"| API["Express API"]
    API --> DB
    API --> GEM
```
 
One Node.js service runs the REST API, the WebSocket server, the simulator and the static web client. All data lives in PostgreSQL. For the full design, see [ARCHITECTURE.md](ARCHITECTURE.md).
 
### 6.1 Reconnecting without missing a ball
 
1. The client remembers the `seq` of the last ball it received.
2. It reconnects to `/ws?matchId=demo&since=<seq>`.
3. The server starts **buffering** live balls for that client.
4. It sends every stored ball with a higher `seq`, in order.
5. It flushes the buffer, skipping duplicates, and switches the client to live delivery.
 
If the server ever detects a gap, it fills it from the database rather than trusting the live message. If a client's `seq` is higher than the server's (stale state), the server sends a `reset` message and replays from the start.
 
### 6.2 Fair predictions
 
A prediction can only target the **next** over. When the first delivery of that over is stored, the prediction window closes. The prediction insert and the ball insert use the same database lock inside a transaction, so a prediction cannot sneak in after the over has started, even if two requests race. A database constraint guarantees one prediction per fan per over. Scoring runs after the over completes and is safe to run twice.
 
### 6.3 Keeping the AI honest
 
| Feature | What the AI may do | What the code does |
|---|---|---|
| **Commentary** | Phrase one sentence about one delivery, using only that delivery's data. | Rejects lines with digits, banned words or unknown names. Falls back to a template sentence. Lines are generated in batches of 20 and cached by position in the script. |
| **Ask the match** | Choose **one intent** from a fixed list (for example top scorer, run rate). | Runs the query on the database and writes the answer from a template. A final check verifies that every number in the answer exists in the computed data. Anything else returns: *"I cannot answer that from the match data."* |
| **Chat moderation** | Classify a message as abusive or acceptable. | A word list runs first. If the AI is unavailable, the word list still applies and normal messages go through. Blocked messages receive HTTP 422. |
 
Every AI call has a timeout, a concurrency limit and a circuit breaker. If Gemini is slow or down, the app keeps working without it: commentary uses templates, Ask uses a keyword router and chat uses the word list.
 
### 6.4 Security summary
 
- Passwords are hashed with bcrypt. Authentication uses signed JWT bearer tokens.
- Roles are checked on the server for every protected route.
- Security headers and a strict Content-Security-Policy are applied. Request bodies are size-limited and validated.
- Login and sign-up are rate limited. Secrets are read only from environment variables and are never committed.
- User text is always rendered as plain text, never as HTML.
 
---
 
## 7. Tech stack
 
| Layer | Technology |
|---|---|
| Client | React, Vite, plain CSS, service worker (PWA) |
| Server | Node.js 20+, Express, `ws` (WebSockets) |
| Database | PostgreSQL (Neon) |
| Authentication | bcrypt, JSON Web Tokens |
| AI | Google Gemini API (called from the server only) |
| Hosting | Render (single web service, defined in `render.yaml`) |
| Testing | Node's built-in test runner, Vitest, Testing Library |
 
---
 
## 8. Getting started
 
### Prerequisites
 
- Node.js 20 or newer
- A PostgreSQL database (a free Neon project works)
- Optional: a Gemini API key (the app works without one, using fallbacks)
 
### Run locally
 
```bash
git clone https://github.com/Sandhiya-003/KrikBuzz.git
cd KrikBuzz
 
# 1. Create your environment file and fill it in (see Configuration)
cp .env.example .env
 
# 2. Install dependencies and build the client
npm run build
 
# 3. Start the server (serves the API, WebSocket and built client)
npm start
```
 
Open `http://localhost:4000`.
 
### Development mode
 
Run these in two terminals:
 
```bash
npm run dev:server    # API and WebSocket on http://localhost:4000
npm run dev:client    # React dev server on http://localhost:5173
```
 
The client's dev server proxies `/api` and `/ws` to the backend.
 
---
 
## 9. Configuration
 
Copy `.env.example` to `.env` and set the values. **Never commit `.env`.**
 
| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | Yes | PostgreSQL connection string. |
| `JWT_SECRET` | Yes | Secret for signing tokens. At least 32 characters. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Yes | The admin account created on startup. |
| `PORT` | No | Server port. Default 4000. Hosting platforms set this for you. |
| `DEMO_FAN_EMAIL`, `DEMO_FAN_PASSWORD` | No | Creates a ready-made fan account for testers. |
| `GEMINI_API_KEY` | No | Enables AI features. Without it the fallbacks are used. |
| `GEMINI_MODEL` | No | Gemini model name used for all AI calls. |
| `COMMENTARY_ENABLED` | No | Set to `false` to force template commentary. |
| `BALL_INTERVAL_MS` | No | Time between balls. Default 2500. Values above 3000 are clamped to 3000. |
| `IDLE_PAUSE_MS` | No | Pause the simulator after this much inactivity. Default 600000 (10 minutes). `0` keeps it always running. |
| `MAX_WS_CLIENTS` | No | Maximum WebSocket connections. Default 5000. |
| `CORS_ORIGINS` | No | Extra allowed origins for local development. |
| `TEST_DATABASE_URL` | Tests only | A **separate** database for contract tests. Never use your main database. |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | No | Reserved for push notifications. Leave empty if unused. |
| `POOL_DEBUG` | No | `true` logs database pool diagnostics. |
 
---
 
## 10. API reference
 
All endpoints are under `/api`. Errors return JSON in the form `{ "error": "message", "code": "optional_code" }`.
 
### REST
 
| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/health` | None | Returns `{ "status": "ok" }`. Does not use the database. |
| POST | `/api/auth/signup` | None | Body `{email, password, name}`. Returns `{token, user}`. Always creates a fan. |
| POST | `/api/auth/login` | None | Body `{email, password}`. Returns `{token, user}`. |
| GET | `/api/auth/me` | Bearer | Returns the current user. |
| GET | `/api/matches` | None | Lists matches with the current scoreboard. |
| GET | `/api/matches/:id/balls?since=<seq>` | None | Every ball after `seq`, in ascending order. |
| GET | `/api/matches/:id/snapshot` | None | All balls of the current cycle. |
| GET | `/api/matches/:id/scoreboard` | None | Scoreboard for the current cycle. |
| GET | `/api/matches/:id/commentary?since=<seq>` | None | Commentary lines after `seq`. |
| GET | `/api/matches/:id/predictions/open` | Optional | The over currently open for prediction and the user's pick. |
| POST | `/api/matches/:id/predictions` | Bearer | Body `{innings, over, bucket}` where bucket is `0-5`, `6-10` or `11+`. |
| GET | `/api/matches/:id/predictions/mine` | Bearer | The user's recent predictions and results. |
| GET | `/api/matches/:id/leaderboard` | Optional | Ranked fans. |
| GET | `/api/matches/:id/chat` | None | Recent chat messages. |
| POST | `/api/matches/:id/chat` | Bearer | Body `{text}`. 429 if rate limited, 422 if blocked. |
| POST | `/api/matches/:id/ask` | Bearer | Body `{question}`. Returns `{answer}`. |
| POST | `/api/matches/:id/simulate` | Admin | Bowls one ball immediately. 401 without a token, 403 for fans. |
 
### WebSocket
 
`/ws?matchId=<id>&since=<seq>`
 
| Message type | Meaning |
|---|---|
| `ball` | A delivery, with an increasing integer `seq`. |
| `synced` | Replay finished. Live balls follow. |
| `reset` | The client's `seq` was stale. The server replays from the start. |
| `commentary` | A late commentary line for an earlier ball. |
| `chat` | A new chat message. |
| `leaderboard_updated` | An over was scored. |
 
Close codes: `4400` bad request, `4404` unknown match, `4429` too many connections.
 
---
 
## 11. Testing
 
```bash
npm test                                   # unit tests (no database needed)
npm --prefix server run test:contract      # endpoint contract tests (needs TEST_DATABASE_URL)
```
 
Contract tests cover every endpoint, including the 401, 403, 422 and 429 responses, realtime delivery and reconnect replay. They run one file at a time against the demo match.
 
Scripts in `server/scripts` simulate evaluators and can be pointed at any running instance:
 
| Script | Purpose |
|---|---|
| `verify-live.js <url>` | End-to-end check of a running deployment: health, auth and roles, live pacing, 50 simultaneous clients, reconnect replay, predictions, chat, Ask, commentary and static hosting. |
| `ws-load-test.js <ws-url> [clients]` | Measures how long it takes each ball to reach every client. |
| `ws-reconnect-test.js <ws-url>` | Disconnects, reconnects and verifies the replay. |
| `predictions-check.js`, `chat-check.js`, `ask-check.js` | Feature-level checks against a running server. |
 
### Measured results
 
| Check | Local production build | Live deployment |
|---|---|---|
| 50 clients, maximum delivery spread | single-digit milliseconds | ___ ms |
| Missed deliveries | 0 | ___ |
| Average gap between balls | 2.5 s | ___ s |
 
The local figures come from `verify-live.js` against a production build on one machine. The live column is to be filled in from a run against the deployed URL.
 
---
 
## 12. Deployment
 
The project deploys as **one web service** on Render using the blueprint in `render.yaml`. The service builds the React client, starts the Node server and exposes `/api/health` for health checks. Secrets are entered in the Render dashboard and are never stored in the repository.
 
In short:
 
1. Push the repository to GitHub.
2. In Render, choose **New, then Blueprint** and select this repository.
3. Enter the requested environment variables (database URL, admin login, optional Gemini key).
4. After the first deploy, open `/api/health` to confirm the service is up.
5. Create a free uptime monitor that requests `/api/health` every 5 minutes so the free instance does not go to sleep.
 
Detailed steps, troubleshooting and rollback are in [docs/DEPLOY.md](docs/DEPLOY.md).
 
---
 
## 13. Project structure
 
```
KrikBuzz/
├── client/                  React + Vite web app
│   ├── public/              service worker, manifest, icons
│   └── src/                 components, hooks, offline store, tests
├── server/
│   ├── src/                 API routes, simulator, WebSocket hub, AI modules, database layer
│   ├── scripts/             load, reconnect and live-verification scripts
│   └── test/                contract tests
├── docs/                    deployment guide, walkthrough notes
├── render.yaml              Render deployment blueprint
├── ARCHITECTURE.md          diagrams, data model, trade-offs
└── README.md
```
 
---
 
## 14. Design decisions and limitations
 
| Decision | Reason |
|---|---|
| One service for API, WebSocket and client | Simple to deploy and reason about. |
| Postgres is the source of truth for balls | Makes replay exact and survives restarts. The simulator resumes from the stored `seq`. |
| Gemini only picks an intent and phrases text | The model never supplies a number, so it cannot invent a statistic. |
| Word list runs before AI moderation, and chat fails open | Abuse is blocked cheaply and chat keeps working if the AI is down. |
| Simulator pauses when idle | The free database tier limits compute hours. Pausing preserves quota. It resumes within one ball interval of the next visit. |
| Neighbouring bucket scores 3 points | Our reading of "the next one" in the project brief. |
 
**Known limitations**
 
- The match is a seeded simulation, not a real data feed.
- The chat and Ask rate limits are held in memory, so they apply **per server instance**. Running several instances would need a shared store such as Redis.
- Only one WebSocket process is used. See below for the scaling plan.
- Commentary for a script position seen for the first time may arrive shortly after the ball.
- Chat messages are not replayed over the WebSocket after a reconnect. The chat history endpoint covers it.
- A role stored in a token changes only when the token expires.
- On the free hosting tier, the first request after inactivity can take about a minute.
 
**What would break first at 100,000 fans**
 
1. The single WebSocket process (memory per connection and send loop).
2. Reconnect storms hitting the database. Mitigation: an in-memory cache of recent balls so reconnects rarely query the database.
3. The database connection pool.
 
The planned fix is several server instances, Redis pub/sub to fan balls out across them, and a shared recent-ball cache. This is documented in [ARCHITECTURE.md](ARCHITECTURE.md) and is not built.
 
---
 
## 15. Roadmap
 
- Redis pub/sub to run multiple WebSocket instances
- Push notifications for wickets
- AI-written innings summaries with three highlights
- A "Catch me up" recap for fans who join late
- Prediction streaks on the leaderboard
- Voice input for "Ask the match" and Hindi and Tamil support
- A data-saver mode for slow connections
 
---
 
## 16. Credits
 
Built by [Sandhiya](https://github.com/Sandhiya-003) as a hackathon project. The ball data is simulated. Any player images or third-party assets are used for demonstration in this build only and must be replaced with licensed images before any real-world use.
 
