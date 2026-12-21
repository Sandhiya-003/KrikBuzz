import crypto from 'node:crypto';
import { batRuns } from './scoreboard.js';

const BANNED_RE =
  /\b(century|fifty|hundred|half-century|total|score|scoreboard|wickets|record|career|average|strike\s+rate|milestone|partnership|required|target|chase|win|lose|won|lost)\b/i;

const WICKET_SIGNAL_RE =
  /\b(out|bowled|caught|lbw|stumped|run\s+out|gone|dismissed|departs)\b/i;

const RUN_WORDS = {
  0: 'no run',
  1: 'a single',
  2: 'two',
  3: 'three',
  4: 'four',
  6: 'six',
};

export function ballFacts(delivery) {
  return {
    over: delivery.over + 1,
    ball: delivery.ball,
    batter: delivery.batter,
    bowler: delivery.bowler,
    runs: delivery.runs,
    batRuns: batRuns(delivery),
    extra_type: delivery.extra_type ?? null,
    wicket: Boolean(delivery.wicket),
  };
}

export function fingerprint(position, delivery) {
  const payload = [
    position,
    delivery.innings,
    delivery.over,
    delivery.ball,
    delivery.runs,
    delivery.extra_type ?? '',
    Boolean(delivery.wicket),
    delivery.batter,
    delivery.bowler,
  ].join('|');
  return crypto.createHash('sha1').update(payload).digest('hex').slice(0, 16);
}

export function templateLine(delivery, position = 0) {
  const { batter, bowler, runs, extra_type, wicket } = delivery;
  const idx = Math.abs(position);

  if (wicket) {
    const lines = [
      `${bowler} strikes, ${batter} is out!`,
      `Gone! ${bowler} gets ${batter} dismissed.`,
      `Wicket! ${batter} departs off ${bowler}.`,
      `Big breakthrough from ${bowler}, ${batter} has to walk back, out!`,
    ];
    return lines[idx % lines.length];
  }

  if (extra_type === 'wide') {
    const lines = [
      `Wide ball from ${bowler} to ${batter}.`,
      `${bowler} strays down the side, called wide to ${batter}.`,
      `Extra width from ${bowler}, ${batter} lets the wide go.`,
    ];
    return lines[idx % lines.length];
  }

  if (extra_type === 'noball') {
    const bat = batRuns(delivery);
    const word = RUN_WORDS[bat] || 'extra';
    const lines = [
      `No ball by ${bowler}, ${batter} takes ${word}.`,
      `${bowler} oversteps for a no ball against ${batter}, ${word} off the bat.`,
      `Freebie from ${bowler}, no ball and ${batter} adds ${word}.`,
    ];
    return lines[idx % lines.length];
  }

  if (runs === 0) {
    const lines = [
      `Dot ball, ${bowler} keeps ${batter} quiet.`,
      `Tight line from ${bowler}, ${batter} defends with no run.`,
      `${batter} blocks solidly off ${bowler}, dot ball.`,
      `Good length by ${bowler}, ${batter} finds the fielder.`,
    ];
    return lines[idx % lines.length];
  }

  if (runs === 1) {
    const lines = [
      `${batter} nudges ${bowler} for a single.`,
      `Quick single taken by ${batter} off ${bowler}.`,
      `${batter} rotates strike with a single against ${bowler}.`,
    ];
    return lines[idx % lines.length];
  }

  if (runs === 2) {
    const lines = [
      `${batter} pushes ${bowler} into the gap for two.`,
      `Good running by ${batter} off ${bowler}, they come back for two.`,
      `${batter} tucks ${bowler} away for two runs.`,
    ];
    return lines[idx % lines.length];
  }

  if (runs === 3) {
    const lines = [
      `${batter} times ${bowler} nicely, three runs.`,
      `Deep chase in the outfield off ${bowler}, ${batter} takes three.`,
      `${batter} places ${bowler} wide of the fielder for three.`,
    ];
    return lines[idx % lines.length];
  }

  if (runs === 4) {
    const lines = [
      `Cracking shot! ${batter} drives ${bowler} for four.`,
      `Glorious boundary by ${batter} off ${bowler}, races away for four.`,
      `${batter} finds the rope off ${bowler}, crisp four.`,
      `Cleanly struck by ${batter} against ${bowler} for four.`,
    ];
    return lines[idx % lines.length];
  }

  if (runs === 6) {
    const lines = [
      `Maximum! ${batter} launches ${bowler} for six.`,
      `Huge hit by ${batter} off ${bowler}, straight over for six.`,
      `${batter} clears the ropes effortlessly off ${bowler} for six.`,
      `Massive strike from ${batter} against ${bowler}, that is six.`,
    ];
    return lines[idx % lines.length];
  }

  return `${batter} plays ${bowler} cleanly.`;
}

export function validateLine(text, delivery) {
  if (typeof text !== 'string') {
    return { ok: false, reason: 'not_string' };
  }
  const trimmed = text.trim();
  if (!trimmed) {
    return { ok: false, reason: 'empty' };
  }
  if (trimmed.length > 140) {
    return { ok: false, reason: 'too_long' };
  }
  if (/[\r\n]/.test(trimmed)) {
    return { ok: false, reason: 'multiline' };
  }
  if (/\d/.test(trimmed)) {
    return { ok: false, reason: 'contains_digit' };
  }
  if (BANNED_RE.test(trimmed)) {
    return { ok: false, reason: 'banned_word' };
  }

  const allowedNames = new Set(
    `${delivery.batter} ${delivery.bowler}`
      .split(/\s+/)
      .filter(Boolean)
  );

  const wordMatches = [...trimmed.matchAll(/\b[A-Za-z][A-Za-z'-]*\b/g)];
  for (let i = 1; i < wordMatches.length; i++) {
    const word = wordMatches[i][0];
    if (/^[A-Z]/.test(word) && !allowedNames.has(word)) {
      return { ok: false, reason: 'unknown_capitalized_word' };
    }
  }

  const hasWicketSignal = WICKET_SIGNAL_RE.test(trimmed);
  if (delivery.wicket && !hasWicketSignal) {
    return { ok: false, reason: 'missing_wicket_signal' };
  }
  if (!delivery.wicket && hasWicketSignal) {
    return { ok: false, reason: 'unexpected_wicket_signal' };
  }

  return { ok: true, reason: null };
}

export function buildBatchPrompt(items) {
  const payload = items.map(({ id, facts }) => ({ id, ...facts }));
  return `Generate one short commentary line for each delivery:\n${JSON.stringify(payload)}`;
}

export function parseBatchResponse(jsonText, items) {
  const out = new Map();
  if (typeof jsonText !== 'string') return out;

  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return out;
  }

  if (!Array.isArray(parsed)) return out;
  const validIds = new Set(items.map((it) => it.id));

  for (const entry of parsed) {
    if (entry && validIds.has(entry.id) && typeof entry.line === 'string') {
      out.set(entry.id, entry.line);
    }
  }
  return out;
}

export function resolveLine(rawLine, delivery, position) {
  if (validateLine(rawLine, delivery).ok) {
    return { text: rawLine.trim(), source: 'gemini' };
  }
  return { text: templateLine(delivery, position), source: 'template' };
}
