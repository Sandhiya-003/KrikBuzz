import { createRateLimiter } from './rate-limiter.js';
import {
  REFUSAL,
  assertGrounded,
  normalizeClassification,
  runIntent,
} from './ask-intents.js';
import { keywordRoute } from './ask-router.js';
import { classifyWithBreaker } from './ask-gemini.js';

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;

export function validateQuestion(raw) {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Question must be text.' };
  }
  const text = raw.trim();
  if (text.length < 1) {
    return { ok: false, error: 'Question cannot be empty.' };
  }
  if (text.length > 200) {
    return { ok: false, error: 'Question must be 200 characters or fewer.' };
  }
  if (CONTROL_CHARS_RE.test(text)) {
    return { ok: false, error: 'Question contains invalid control characters.' };
  }
  return { ok: true, text };
}

export function createAskHandler({
  loadMatch,
  loadBalls,
  classifyGemini = classifyWithBreaker,
  routeKeyword = keywordRoute,
  runIntentFn = runIntent,
  rateLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 }),
} = {}) {
  return async function handleAsk(req, res) {
    const matchId = req.params.id;
    let match;
    try {
      match = await loadMatch(matchId);
    } catch {
      return res.status(503).json({
        code: 'unavailable',
        error: 'Match data is temporarily unavailable.',
      });
    }

    if (!match || matchId !== 'demo') {
      return res.status(404).json({ error: 'Match not found' });
    }

    const valid = validateQuestion(req.body?.question);
    if (!valid.ok) {
      return res.status(400).json({ code: 'invalid', error: valid.error });
    }

    const rate = rateLimiter.check(String(req.user.id));
    if (!rate.allowed) {
      res.set('Retry-After', String(Math.ceil(rate.retryAfterMs / 1000)));
      return res.status(429).json({
        code: 'rate_limited',
        error: "You're asking too fast.",
        retryAfterMs: rate.retryAfterMs,
      });
    }

    // Fast path: answer recognized match questions instantly via keyword router,
    // running loadBalls in parallel with Gemini only when needed.
    const kwRaw = routeKeyword(valid.text);
    let raw = kwRaw;
    let classifier = 'keyword';
    let balls;

    try {
      if (kwRaw && kwRaw.intent && kwRaw.intent !== 'unsupported') {
        balls = await loadBalls(matchId);
      } else {
        const [gemResult, loadedBalls] = await Promise.all([
          Promise.resolve()
            .then(() => classifyGemini(valid.text))
            .catch(() => null),
          loadBalls(matchId),
        ]);
        balls = loadedBalls;
        if (gemResult !== null) {
          raw = gemResult;
          classifier = 'gemini';
        }
      }
    } catch {
      return res.status(503).json({
        code: 'unavailable',
        error: 'Match data is temporarily unavailable.',
      });
    }

    const classification = normalizeClassification(raw);

    let answer = REFUSAL;
    let finalIntent = classification.intent;

    try {
      const result = runIntentFn(classification, { match, balls });
      if (assertGrounded(result.answer, result.facts)) {
        answer = result.answer;
      } else {
        answer = REFUSAL;
        finalIntent = 'unsupported';
      }
    } catch {
      answer = REFUSAL;
      finalIntent = 'unsupported';
    }

    console.log('Ask query:', {
      userId: req.user.id,
      matchId,
      intent: finalIntent,
      classifier,
    });

    return res.status(200).json({ answer, intent: finalIntent });
  };
}
