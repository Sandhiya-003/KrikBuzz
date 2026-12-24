# Walkthrough Study Sheet — Krikbuzz Live

Plain-English answers I can say aloud during the walkthrough, matched to the exact code.

## Core Answers

### 1. How does a reconnecting fan get missed balls?
1. The client stores its last seen `seq` in a ref (`lastSeqRef`) and reconnects to `/ws?matchId=demo&since=<lastSeq>` with exponential backoff + jitter (`client/src/lib/useMatchFeed.js`).
2. The server adds the socket to the match's client set in `'syncing'` phase **before** querying Postgres, so any live ball published during the DB query is captured in `client.buffer` (`server/src/ws.js`).
3. It replays all rows with `seq > since` in ascending order (`onReplay`), then flushes the buffer skipping duplicates (`flush`).
4. In the same synchronous tick as the final empty-buffer check, it flips phase to `'live'` and sends `{ type: 'synced', seq }` (`server/src/ws-sync.js`).
5. If a client ever has `since > maxSeq`, the server sends `{ type: 'reset', maxSeq }` and replays from `0`. If a live gap happens later, it runs a DB catch-up query.

### 2. How do I stop the AI from inventing stats?
- **Commentary:** Gemini only gets single-ball facts (`ballFacts`)—never totals or history. `validateLine` (`server/src/commentary-logic.js`) rejects digits, banned words, unknown capitalised names, newlines, length `> 140`, and wicket mismatches. Bad lines fall back to `templateLine`.
- **Ask the Match:** Gemini only returns `{ intent, innings, player }` and never sees match data (`server/src/ask-gemini.js`). Pure JS (`server/src/stats.js`) computes the stats from Postgres, templates render the answer (`server/src/ask-intents.js`), and `assertGrounded` checks that every number in the answer exists in `facts` or replaces it with `"I cannot answer that from the match data."`.

### 3. What breaks first at 100,000 fans, and how would I fix it?
- First bottleneck: the single Node process fan-out loop and socket memory, plus reconnect storms hitting the Postgres pool (`max: 10`).
- Fix: multiple Node instances behind a load balancer with **Redis pub/sub** for the hub, a Redis/in-memory ring buffer of recent balls for reconnects, Redis-backed rate limiters, read replicas, and a CDN for `client/dist`.

### 4. How is a prediction locked, and why the advisory lock? How is scoring idempotent?
- Both `bowlNext` (`server/src/simulator.js`) and `POST /predictions` (`server/src/routes/predictions.js`) take `pg_advisory_xact_lock(hashtext('match:' + matchId))` inside a DB transaction (`server/src/db.js`). That guarantees a prediction cannot slip in after the target over's first ball commits, even across multiple instances.
- Scoring (`server/src/predictions-scoring.js`) runs one `UPDATE predictions SET points = CASE ... WHERE ... AND points IS NULL`, so running it twice changes zero rows and never double-publishes.

### 5. Why is `seq` gapless and why does it never reset across cycles?
- `seq` increases forever so reconnecting clients can always ask for `since=<lastSeq>` without ambiguity. `cycle` tracks each loop of the demo script so the scoreboard and predictions start fresh. The simulator only advances in-memory `lastSeq` after `COMMIT` succeeds.

### 6. What happens when Gemini is down or the key is wrong?
- **Commentary:** falls back to deterministic template lines (15s safety net); simulator never awaits Gemini.
- **Chat:** word list and URL rules still block; Gemini returns unknown and fails open so normal chat works.
- **Ask:** falls back to `keywordRoute` (`server/src/ask-router.js`) for canonical questions and refuses unknown ones.
- Shared circuit breaker (`server/src/breaker.js`) stops calling Gemini after 5 consecutive failures (`60s`/`120s` cooldown).

### 7. How does the chat rate limit work across instances?
- `createRateLimiter` (`server/src/rate-limiter.js`) keeps an in-memory sliding-window timestamp log per user (`5 / 10s`), pruned on each check and swept every 60s. Because it is in-memory, two server instances effectively double the limit; the fix is Redis.

### 8. Why does the word list run before the AI, and why fail open?
- The word list + URL rule are instant, free, deterministic, and block obvious abuse without burning Gemini quota. Failing open when Gemini is down prevents an external AI outage from breaking chat for all fans.

### 9. How are roles enforced? What if a token is stolen?
- `POST /signup` always sets `role = 'fan'` and ignores any role in the body. Admin routes use `requireAuth` + `requireRole('admin')` (`server/src/auth.js`). Putting the role in the JWT avoids a DB lookup on every request, at the trade-off that role changes or revocations wait until the 7-day token expires.

### 10. What would I build next?
- Redis pub/sub + Redis rate limiting, AI innings summaries (`G2`), `eslint-plugin-jsx-a11y` and React Testing Library tests, push notifications, and PWA offline scoreboard.

## 10 Tricky Follow-Up Questions

1. **Can a blocked chat message extend a user's rate limit?** No—blocked `429` attempts never push a timestamp; moderation-blocked `422` requests *did* count so abusers can't probe the filter for free (`server/src/routes/chat.js`).
2. **What stops two simultaneous predictions from the same fan?** Both the advisory lock and the DB `UNIQUE(user_id, match_id, cycle, innings, over)` constraint (`server/src/schema.sql`, catching `23505`).
3. **Why not store template commentary in `commentary_cache`?** So once Gemini recovers, real AI lines can still replace template fallbacks (`server/src/commentary.js`).
4. **How do you prevent slow WebSocket clients from slowing everyone else?** If `ws.bufferedAmount > 1 MB`, that socket is terminated and reconnects with `since=<lastSeq>` (`server/src/ws.js`).
5. **Why does `GET /api/health` not touch Postgres?** So the host's health check stays instant even if the DB blips; `GET /api/health/deep` checks DB with a 2s timeout (`server/src/index.js`).
6. **What if a user sends `{"runs": 500}` in a question?** Gemini only picks an intent enum and never writes the answer text; `assertGrounded` blocks any ungrounded number (`server/src/ask-intents.js`).
7. **Why use `setTimeout` recursion instead of `setInterval` in the simulator?** So slow DB writes can never cause overlapping ticks (`server/src/simulator.js`).
8. **Why does `ws-sync.js` ignore non-ball messages during `'syncing'`?** Chat, commentary, and `leaderboard_updated` have no `seq` and are fetched via REST after `'synced'`, keeping ball ordering clean (`server/src/ws-sync.js`).
9. **Does a wide ball count toward the 6 balls of an over or batter balls faced?** No—`isLegal` excludes wides and no-balls from overs, and `stats.js` excludes wides from balls faced, while including wide runs in team/bowler/over totals.
10. **What if the server crashes between the 6th legal ball and scoring?** `catchUpScoring()` runs on every startup and scores any complete overs with `points IS NULL` (`server/src/predictions-scoring.js`).

## 8 Key Functions to Explain Line by Line

1. `createSyncState` — `server/src/ws-sync.js` (lines 1–75)
2. `handleConnection` — `server/src/ws.js` (lines 103–198)
3. `bowlNext` — `server/src/simulator.js` (lines 68–146)
4. `POST /:id/predictions` — `server/src/routes/predictions.js` (lines 14–86)
5. `scoreOver` — `server/src/predictions-scoring.js` (lines 5–45)
6. `createModerator` — `server/src/moderation.js` (lines 150–203)
7. `validateLine` — `server/src/commentary-logic.js` (lines 145–191)
8. `createAskHandler` — `server/src/ask-handler.js` (lines 31–125)
