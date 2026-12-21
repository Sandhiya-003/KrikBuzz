import { describe, it, expect } from 'vitest';
import { chatReducer, initialChatState, MAX_CHAT_MESSAGES } from './chatReducer.js';

describe('chatReducer', () => {
  it('deduplicates messages by id and keeps ascending order on refetch merge', () => {
    let state = chatReducer(initialChatState, {
      type: 'history',
      messages: [
        { id: 3, text: 'three' },
        { id: 1, text: 'one' },
      ],
    });
    expect(state.messages.map((m) => m.id)).toEqual([1, 3]);

    // Socket echo of id 3 + new id 4
    state = chatReducer(state, { type: 'message', message: { id: 3, text: 'three' } });
    state = chatReducer(state, { type: 'message', message: { id: 4, text: 'four' } });
    expect(state.messages.map((m) => m.id)).toEqual([1, 3, 4]);

    // Refetch after reconnect merges missing id 2 in order
    state = chatReducer(state, {
      type: 'history',
      messages: [
        { id: 2, text: 'two' },
        { id: 4, text: 'four' },
      ],
    });
    expect(state.messages.map((m) => m.id)).toEqual([1, 2, 3, 4]);
  });

  it('caps stored messages at 200', () => {
    const bulk = Array.from({ length: 220 }, (_, i) => ({ id: i + 1, text: `msg ${i + 1}` }));
    const state = chatReducer(initialChatState, { type: 'history', messages: bulk });
    expect(state.messages.length).toBe(MAX_CHAT_MESSAGES);
    expect(state.messages[0].id).toBe(21);
    expect(state.messages[199].id).toBe(220);
  });
});
