import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  REFUSAL,
  assertGrounded,
  normalizeClassification,
  runIntent,
} from '../src/ask-intents.js';

const match = { id: 'demo', team_a: 'India', team_b: 'Australia' };
const balls = [
  { innings: 1, over: 0, ball: 1, runs: 4, extra_type: null, wicket: false, batter: 'Virat Kohli', bowler: 'Mitchell Starc' },
  { innings: 1, over: 0, ball: 2, runs: 0, extra_type: null, wicket: true, batter: 'Virat Kohli', bowler: 'Mitchell Starc' },
  { innings: 1, over: 0, ball: 3, runs: 4, extra_type: null, wicket: false, batter: 'Rohit Sharma', bowler: 'Mitchell Starc' },
];

describe('ask-intents', () => {
  it('normalizeClassification rejects bad intents, innings, players, and missing players', () => {
    assert.deepEqual(normalizeClassification(undefined), { intent: 'unsupported', innings: null, player: null });
    assert.deepEqual(normalizeClassification({ intent: 'delete_all', innings: 3, player: '123' }), {
      intent: 'unsupported',
      innings: null,
      player: null,
    });
    assert.deepEqual(normalizeClassification({ intent: 'player_runs', innings: 1, player: null }), {
      intent: 'unsupported',
      innings: 1,
      player: null,
    });
    assert.deepEqual(normalizeClassification({ intent: 'player_runs', innings: 2, player: 'a'.repeat(41) }), {
      intent: 'unsupported',
      innings: 2,
      player: null,
    });
    assert.deepEqual(normalizeClassification({ intent: 'player_runs', innings: 1, player: 'Virat Kohli' }), {
      intent: 'player_runs',
      innings: 1,
      player: 'Virat Kohli',
    });
  });

  it('runIntent handles empty match, unstarted innings, ties, unknown/ambiguous players, and all intents with grounding', () => {
    assert.equal(runIntent({ intent: 'current_score', innings: null, player: null }, { match, balls: [] }).answer, "The match hasn't started yet.");

    const inn2 = runIntent({ intent: 'current_score', innings: 2, player: null }, { match, balls });
    assert.ok(inn2.answer.includes("Australia haven't batted yet"));
    assert.equal(assertGrounded(inn2.answer, inn2.facts), true);

    const intents = [
      { intent: 'current_score', innings: null, player: null },
      { intent: 'run_rate', innings: null, player: null },
      { intent: 'wickets', innings: null, player: null },
      { intent: 'top_scorer', innings: null, player: null },
      { intent: 'top_bowler', innings: null, player: null },
      { intent: 'boundaries', innings: null, player: null },
      { intent: 'last_wicket', innings: null, player: null },
      { intent: 'player_runs', innings: null, player: 'Virat Kohli' },
      { intent: 'player_wickets', innings: null, player: 'Mitchell Starc' },
    ];

    for (const c of intents) {
      const { facts, answer } = runIntent(c, { match, balls });
      assert.ok(answer.includes('(after 0.3 overs of innings 1)'), `Missing as-of suffix: ${answer}`);
      assert.equal(assertGrounded(answer, facts), true, `Grounding failed for ${c.intent}: ${answer}`);
    }

    assert.equal(runIntent({ intent: 'unsupported', innings: null, player: null }, { match, balls }).answer, REFUSAL);
    assert.ok(runIntent({ intent: 'player_runs', innings: null, player: 'Smith' }, { match, balls }).answer.includes("can't find"));
  });

  it('assertGrounded fails when a number is invented', () => {
    const { facts, answer } = runIntent({ intent: 'top_scorer', innings: null, player: null }, { match, balls });
    assert.equal(assertGrounded(answer, facts), true);
    assert.equal(assertGrounded(answer.replace('4', '999'), facts), false);
    assert.equal(assertGrounded('India scored 500 runs.', { runs: 10 }), false);
  });
});
