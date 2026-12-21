# Krikbuzz Live

Real-time cricket match centre built with Node.js (ESM, Express 4, `ws`, `pg`), PostgreSQL (Neon), and React + Vite.

## Rate Limiting Note

- Chat rate limiting (`5 messages / 10s` per user) uses an in-memory sliding-window log per server instance. With multiple instances, the effective limit scales with the instance count; moving the limiter state to Redis would enforce a global limit across instances.

## AI Usage Log

- **Provider & Model**: Google Gemini REST API (`GEMINI_MODEL` env var, default `gemini-3.5-flash-lite`).
- **Use Cases**:
  1. **Live Ball Commentary**: Generates one short broadcast line per delivery in batches of **20 balls** per request.
  2. **Chat Moderation**: Classifies fan chat messages for abuse/harassment/hate/scams in English, Hindi, Tamil, and Hinglish after the deterministic word-list and URL rules run.
- **Caching & Non-Blocking Design**:
  - Commentary is cached by `(script position, delivery fingerprint)` in `commentary_cache` so each script position is generated at most once across loops and restarts.
  - The ball simulator never awaits Gemini; cached lines are attached synchronously, and uncached balls publish immediately with `commentary: null` and receive a late `commentary` message (with a 15s template safety net).
- **Post-Generation Validation & Fallback**:
  - Every generated commentary line is validated to be 1–140 chars, single-line, free of digits, free of banned match-state/milestone words, free of unknown capitalised names, and consistent with wicket/non-wicket state.
  - Any invalid line, timeout, error, or open circuit breaker (5 consecutive failures -> 120s cooldown) falls back to deterministic per-delivery template lines (`templateLine`), which are never stored in `commentary_cache`.
