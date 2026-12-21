export function createHub() {
  const subscribers = new Map();

  function subscribe(matchId, fn) {
    let set = subscribers.get(matchId);
    if (!set) {
      set = new Set();
      subscribers.set(matchId, set);
    }
    set.add(fn);

    return function unsubscribe() {
      const current = subscribers.get(matchId);
      if (!current) return;
      current.delete(fn);
      if (current.size === 0) {
        subscribers.delete(matchId);
      }
    };
  }

  function publish(matchId, message) {
    const set = subscribers.get(matchId);
    if (!set) return;
    for (const fn of [...set]) {
      try {
        fn(message);
      } catch (err) {
        console.error('Hub subscriber error:', err);
      }
    }
  }

  return { subscribe, publish };
}

const hub = createHub();
export default hub;
export const subscribe = hub.subscribe;
export const publish = hub.publish;
