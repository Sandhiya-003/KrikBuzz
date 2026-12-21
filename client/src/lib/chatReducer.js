export const MAX_CHAT_MESSAGES = 200;

export const initialChatState = {
  status: 'idle', // 'idle' | 'loading' | 'ready' | 'error'
  error: null,
  messagesById: new Map(),
  messages: [],
};

function rebuildSorted(map) {
  const sorted = Array.from(map.values()).sort((a, b) => a.id - b.id);
  if (sorted.length <= MAX_CHAT_MESSAGES) {
    return { map, messages: sorted };
  }
  const trimmed = sorted.slice(-MAX_CHAT_MESSAGES);
  const nextMap = new Map();
  for (const m of trimmed) {
    nextMap.set(m.id, m);
  }
  return { map: nextMap, messages: trimmed };
}

export function chatReducer(state, action) {
  switch (action.type) {
    case 'loading':
      return { ...state, status: 'loading', error: null };

    case 'error':
      return { ...state, status: 'error', error: action.error || 'Failed to load chat' };

    case 'history': {
      const nextMap = new Map(state.messagesById);
      for (const m of action.messages || []) {
        nextMap.set(m.id, m);
      }
      const { map, messages } = rebuildSorted(nextMap);
      return {
        ...state,
        status: 'ready',
        error: null,
        messagesById: map,
        messages,
      };
    }

    case 'message': {
      if (!action.message) return state;
      const nextMap = new Map(state.messagesById);
      nextMap.set(action.message.id, action.message);
      const { map, messages } = rebuildSorted(nextMap);
      return {
        ...state,
        status: 'ready',
        messagesById: map,
        messages,
      };
    }

    default:
      return state;
  }
}
