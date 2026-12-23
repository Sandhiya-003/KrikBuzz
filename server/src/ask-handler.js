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

    let raw = null;
    let classifier = 'keyword';
    try {
      raw = await classifyGemini(valid.text);
      if (raw !== null) classifier = 'gemini';
    } catch {
      raw = null;
    }

    if (raw === null) {
      raw = routeKeyword(valid.text);
      classifier = 'keyword';
    }

    const classification = normalizeClassification(raw);

    let balls;
    try {
      balls = await loadBalls(matchId);
    } catch {
      return res.status(503).json({
        code: 'unavailable',
        error: 'Match data is temporarily unavailable.',
      });
    }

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
