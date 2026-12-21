import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ballFacts,
  fingerprint,
  templateLine,
  validateLine,
  buildBatchPrompt,
  parseBatchResponse,
  resolveLine,
} from '../src/commentary-logic.js';

const baseDelivery = {
  innings: 1,
  over: 2,
  ball: 4,
  runs: 4,
  extra_type: null,
  wicket: false,
  batter: 'Virat Kohli',
  bowler: 'Mitchell Starc',
};

describe('commentary-logic', () => {
  it('ballFacts returns only allowed fields and fingerprint is stable and sensitive', () => {
    const facts = ballFacts(baseDelivery);
    assert.deepEqual(Object.keys(facts).sort(), [
      'ball',
      'batRuns',
      'batter',
      'bowler',
      'extra_type',
      'over',
      'runs',
      'wicket',
    ]);
    assert.equal(facts.over, 3);
    assert.equal(facts.batRuns, 4);

    const fp1 = fingerprint(10, baseDelivery);
    const fp2 = fingerprint(10, baseDelivery);
    const fp3 = fingerprint(11, baseDelivery);
    const fp4 = fingerprint(10, { ...baseDelivery, runs: 6 });
    assert.equal(fp1, fp2);
    assert.equal(fp1.length, 16);
    assert.notEqual(fp1, fp3);
    assert.notEqual(fp1, fp4);
  });

  it('templateLine covers all nine cases without digits and deterministically by position', () => {
    const cases = [
      { ...baseDelivery, runs: 0 },
      { ...baseDelivery, runs: 1 },
      { ...baseDelivery, runs: 2 },
      { ...baseDelivery, runs: 3 },
      { ...baseDelivery, runs: 4 },
      { ...baseDelivery, runs: 6 },
      { ...baseDelivery, runs: 1, extra_type: 'wide' },
      { ...baseDelivery, runs: 5, extra_type: 'noball' },
      { ...baseDelivery, runs: 0, wicket: true },
    ];

    for (const d of cases) {
      const line0 = templateLine(d, 0);
      const lineRepeat = templateLine(d, 0);
      assert.equal(line0, lineRepeat);
      assert.equal(/\d/.test(line0), false, `Digit found in template: ${line0}`);
      assert.equal(validateLine(line0, d).ok, true, `Template failed validation: ${line0}`);
    }
  });

  it('validateLine accepts good lines and rejects digits, banned words, unknown names, length, multiline, and wicket mismatches', () => {
    assert.equal(validateLine('Tight delivery from Mitchell Starc to Virat Kohli.', { ...baseDelivery, runs: 0 }).ok, true);
    assert.equal(validateLine('Virat Kohli drives Mitchell Starc for four!', baseDelivery).ok, true);
    assert.equal(validateLine('Wide ball from Mitchell Starc to Virat Kohli.', { ...baseDelivery, runs: 1, extra_type: 'wide' }).ok, true);
    assert.equal(validateLine('Virat Kohli is bowled by Mitchell Starc!', { ...baseDelivery, runs: 0, wicket: true }).ok, true);

    assert.equal(validateLine('Virat Kohli hit for 4!', baseDelivery).ok, false);
    assert.equal(validateLine('Virat Kohli brings up his fifty!', baseDelivery).ok, false);
    assert.equal(validateLine('Virat Kohli watches Dhoni finish it off.', baseDelivery).ok, false);
    assert.equal(validateLine('a'.repeat(141), baseDelivery).ok, false);
    assert.equal(validateLine('Line one\nLine two', baseDelivery).ok, false);
    assert.equal(validateLine('   ', baseDelivery).ok, false);

    // Wicket mismatch
    assert.equal(validateLine('Virat Kohli is out!', baseDelivery).ok, false);
    assert.equal(validateLine('Clean delivery to Virat Kohli.', { ...baseDelivery, runs: 0, wicket: true }).ok, false);
  });

  it('parseBatchResponse handles valid, extra, missing, malformed, and non-array JSON', () => {
    const items = [
      { id: 0, facts: ballFacts(baseDelivery) },
      { id: 1, facts: ballFacts({ ...baseDelivery, runs: 0 }) },
    ];
    assert.ok(buildBatchPrompt(items).includes('Virat Kohli'));

    const parsed = parseBatchResponse(
      JSON.stringify([
        { id: 0, line: 'Great four!' },
        { id: 99, line: 'Extra id' },
      ]),
      items
    );
    assert.equal(parsed.get(0), 'Great four!');
    assert.equal(parsed.has(1), false);
    assert.equal(parsed.has(99), false);

    assert.equal(parseBatchResponse('not json', items).size, 0);
    assert.equal(parseBatchResponse('{"id":0}', items).size, 0);
  });

  it('resolveLine falls back to template when rawLine is invalid', () => {
    const good = resolveLine('Crisp drive by Virat Kohli!', baseDelivery, 0);
    assert.equal(good.source, 'gemini');

    const bad = resolveLine('Hit for 4!', baseDelivery, 0);
    assert.equal(bad.source, 'template');
    assert.equal(/\d/.test(bad.text), false);
  });
});
