export function createSyncState(since = 0) {
  const state = {
    phase: 'syncing',
    buffer: [],
    lastSent: since,
  };

  function checkReset(maxSeq) {
    if (state.lastSent > maxSeq) {
      state.lastSent = 0;
      return true;
    }
    return false;
  }

  function onReplay(msgs) {
    const sorted = msgs
      .filter((m) => m.seq > state.lastSent)
      .sort((a, b) => a.seq - b.seq);

    const toSend = [];
    for (const m of sorted) {
      if (m.seq > state.lastSent) {
        state.lastSent = m.seq;
        toSend.push(m);
      }
    }
    return toSend;
  }

  function flush() {
    if (state.buffer.length === 0) return [];
    const pending = state.buffer;
    state.buffer = [];
    return onReplay(pending);
  }

  function goLive() {
    state.phase = 'live';
  }

  function startCatchup() {
    state.phase = 'syncing';
  }

  function onLive(msg) {
    if (msg.type && msg.type !== 'ball') {
      return {
        action: state.phase === 'live' ? 'send_raw' : 'ignore',
        toSend: [],
      };
    }

    if (state.phase === 'syncing') {
      state.buffer.push(msg);
      return { action: 'buffered', toSend: [] };
    }

    if (msg.seq <= state.lastSent) {
      return { action: 'ignore', toSend: [] };
    }

    if (msg.seq === state.lastSent + 1) {
      state.lastSent = msg.seq;
      return { action: 'send', toSend: [msg] };
    }

    return { action: 'catchup', since: state.lastSent, toSend: [] };
  }

  return {
    get phase() {
      return state.phase;
    },
    get buffer() {
      return state.buffer;
    },
    get lastSent() {
      return state.lastSent;
    },
    checkReset,
    onReplay,
    flush,
    goLive,
    startCatchup,
    onLive,
  };
}
