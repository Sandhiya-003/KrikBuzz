import { describe, it, expect } from 'vitest';
import { appendAskItem, MAX_ASK_ITEMS } from './askState.js';

describe('askState', () => {
  it('caps conversation at 20 items and marks refusals with isRefusal', () => {
    let items = [];
    for (let i = 1; i <= 25; i++) {
      items = appendAskItem(items, {
        id: i,
        question: `Q${i}`,
        answer: i === 25 ? 'I cannot answer that from the match data.' : `A${i}`,
        intent: i === 25 ? 'unsupported' : 'current_score',
      });
    }
    expect(items.length).toBe(MAX_ASK_ITEMS);
    expect(items[0].id).toBe(6);
    expect(items[19].isRefusal).toBe(true);
    expect(items[18].isRefusal).toBe(false);
  });
});
