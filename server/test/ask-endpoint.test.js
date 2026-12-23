import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createAskHandler } from '../src/ask-handler.js';
import { REFUSAL } from '../src/ask-intents.js';

function makeRes() {
  const res = { statusCode: 200, headers: {}, body: null };
  res.set = (k, v) => { res.headers[k] = v; };
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (b) => { res.body = b; return res; };
  return res;
}

const match = { id: 'demo', team_a: 'India', team_b: 'Australia' };
const balls = [
  { innings: 1, over: 0, ball: 1, runs: 4, extra_type: null, wicket: false, batter: 'Virat Kohli', bowler: 'Mitchell Starc' },
];

describe('ask endpoint logic', () => {
  it('turns hostile classifier intent into refusal', async () => {
    const handler = createAskHandler({
      loadMatch: async () => match,
      loadBalls: async () => balls,
      classifyGemini: async () => ({ intent: 'delete_all' }),
    });
    const res = makeRes();
    await handler({ params: { id: 'demo' }, user: { id: 1 }, body: { question: 'test' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.answer, REFUSAL);
    assert.equal(res.body.intent, 'unsupported');
  });

  it('falls back to keyword router when classifier throws', async () => {
    const handler = createAskHandler({
      loadMatch: async () => match,
      loadBalls: async () => balls,
      classifyGemini: async () => { throw new Error('boom'); },
    });
    const res = makeRes();
    await handler({ params: { id: 'demo' }, user: { id: 1 }, body: { question: 'Who is the top scorer?' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.intent, 'top_scorer');
    assert.ok(res.body.answer.includes('Virat Kohli'));
  });

  it('replaces answer with refusal when facts/answer grounding fails', async () => {
    const handler = createAskHandler({
      loadMatch: async () => match,
      loadBalls: async () => balls,
      classifyGemini: async () => ({ intent: 'top_scorer' }),
      runIntentFn: () => ({
        facts: { runs: 4 },
        answer: 'Virat Kohli scored 999 runs.',
      }),
    });
    const res = makeRes();
    await handler({ params: { id: 'demo' }, user: { id: 1 }, body: { question: 'Who is the top scorer?' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.answer, REFUSAL);
    assert.equal(res.body.intent, 'unsupported');
  });

  it('returns 503 when DB loader fails', async () => {
    const handler = createAskHandler({
      loadMatch: async () => match,
      loadBalls: async () => { throw new Error('db down'); },
      classifyGemini: async () => ({ intent: 'current_score' }),
    });
    const res = makeRes();
    await handler({ params: { id: 'demo' }, user: { id: 1 }, body: { question: "What's the score?" } }, res);
    assert.equal(res.statusCode, 503);
    assert.equal(res.body.code, 'unavailable');
  });
});
