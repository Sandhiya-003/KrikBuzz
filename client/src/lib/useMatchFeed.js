import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { apiFetch } from './api.js';
import { initialMatchState, matchReducer, selectOverKey } from './matchReducer.js';
import { chatReducer, initialChatState } from './chatReducer.js';
import { flushSnapshot, loadSnapshot, saveSnapshot } from './offlineStore.js';

const BASE_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 10_000;
const STALE_RECONNECT_MS = 30_000;

export function countCaughtUpBalls(prevSeq, nextSeq) {
  if (typeof prevSeq !== 'number' || typeof nextSeq !== 'number') return 0;
  return Math.max(0, nextSeq - prevSeq);
}

export function useMatchFeed(matchId) {
  const [state, dispatch] = useReducer(matchReducer, initialMatchState);
  const [chatState, dispatchChat] = useReducer(chatReducer, initialChatState);
  const [connection, setConnection] = useState(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'connecting'
  );
  const [caughtUp, setCaughtUp] = useState(null);

  const lastSeqRef = useRef(0);
  const stateRef = useRef(state);
  const backoffRef = useRef(BASE_BACKOFF_MS);
  const wsRef = useRef(null);
  const timerRef = useRef(null);
  const caughtUpTimerRef = useRef(null);
  const unmountedRef = useRef(false);
  const snapshotLoadedRef = useRef(false);
  const wasReconnectingRef = useRef(false);
  const offlineSinceRef = useRef(null);
  const disconnectSeqRef = useRef(null);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const showCaughtUp = useCallback((ballsCount) => {
    if (ballsCount <= 0) return;
    if (caughtUpTimerRef.current) clearTimeout(caughtUpTimerRef.current);
    setCaughtUp({ balls: ballsCount, at: Date.now() });
    caughtUpTimerRef.current = setTimeout(() => {
      if (!unmountedRef.current) setCaughtUp(null);
    }, 5000);
  }, []);

  const persistCurrent = useCallback(
    (nextState, { force = false } = {}) => {
      if (!nextState || nextState.balls.length === 0) return;
      saveSnapshot(
        matchId,
        {
          cycle: nextState.cycle,
          lastSeq: nextState.lastSeq,
          balls: nextState.balls,
          commentaryBySeq: nextState.commentaryBySeq,
          savedAt: Date.now(),
        },
        { force }
      );
    },
    [matchId]
  );

  // Persist live updates (throttled)
  useEffect(() => {
    if (state.status === 'ready' && !state.stale && state.balls.length > 0) {
      persistCurrent(state);
    }
  }, [state, persistCurrent]);

  const loadChatHistory = useCallback(async () => {
    dispatchChat({ type: 'loading' });
    try {
      const data = await apiFetch(`/api/matches/${encodeURIComponent(matchId)}/chat?limit=50`);
      if (!unmountedRef.current) {
        dispatchChat({ type: 'history', messages: data.messages || [] });
      }
    } catch (err) {
      if (!unmountedRef.current) {
        dispatchChat({ type: 'error', error: err.message || 'Failed to load chat' });
      }
    }
  }, [matchId]);

  const addChatMessage = useCallback((message) => {
    dispatchChat({ type: 'message', message });
  }, []);

  const clearReconnectTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const closeSocketSilently = useCallback(() => {
    const ws = wsRef.current;
    if (!ws) return;
    wsRef.current = null;
    ws.onopen = null;
    ws.onmessage = null;
    ws.onerror = null;
    ws.onclose = null;
    try {
      ws.close();
    } catch {
      // ignore
    }
  }, []);

  const connectWs = useCallback(() => {
    if (unmountedRef.current || !snapshotLoadedRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (offlineSinceRef.current === null) offlineSinceRef.current = Date.now();
      if (disconnectSeqRef.current === null) disconnectSeqRef.current = lastSeqRef.current;
      setConnection('offline');
      return;
    }

    clearReconnectTimer();
    closeSocketSilently();
    setConnection((prev) => (prev === 'live' || prev === 'reconnecting' ? 'reconnecting' : 'connecting'));

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsBase = (import.meta.env.VITE_WS_BASE || `${proto}//${window.location.host}`).replace(/\/+$/, '');
    const url = `${wsBase}/ws?matchId=${encodeURIComponent(matchId)}&since=${lastSeqRef.current}`;
    const ws = new WebSocket(url);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === 'ball') {
        if (msg.seq > lastSeqRef.current) {
          lastSeqRef.current = msg.seq;
        }
        dispatch({ type: 'ball', ball: msg });
      } else if (msg.type === 'commentary') {
        dispatch({ type: 'commentary', seq: msg.seq, text: msg.text });
      } else if (msg.type === 'leaderboard_updated') {
        dispatch({ type: 'leaderboard_updated' });
      } else if (msg.type === 'chat') {
        dispatchChat({ type: 'message', message: msg });
      } else if (msg.type === 'reset') {
        lastSeqRef.current = 0;
        dispatch({ type: 'reset' });
      } else if (msg.type === 'synced') {
        const syncedSeq = typeof msg.seq === 'number' ? msg.seq : lastSeqRef.current;
        if (syncedSeq > lastSeqRef.current) {
          lastSeqRef.current = syncedSeq;
        }
        backoffRef.current = BASE_BACKOFF_MS;
        setConnection('live');

        if (disconnectSeqRef.current !== null) {
          const gained = countCaughtUpBalls(disconnectSeqRef.current, lastSeqRef.current);
          showCaughtUp(gained);
          disconnectSeqRef.current = null;
        }
        offlineSinceRef.current = null;

        const sinceComment = Math.max(0, lastSeqRef.current - 40);
        apiFetch(`/api/matches/${encodeURIComponent(matchId)}/commentary?since=${sinceComment}`)
          .then((data) => {
            if (unmountedRef.current) return;
            for (const c of data.commentary || []) {
              dispatch({ type: 'commentary', seq: c.seq, text: c.text });
            }
          })
          .catch(() => {
            // non-fatal
          });
        if (wasReconnectingRef.current) {
          wasReconnectingRef.current = false;
          loadChatHistory();
        }
      }
    };

    ws.onerror = () => {
      // Close handler schedules reconnect
    };

    ws.onclose = (event) => {
      if (unmountedRef.current || wsRef.current !== ws) return;
      wsRef.current = null;

      if (event.code === 4400 || event.code === 4404) {
        setConnection('offline');
        dispatch({ type: 'error', error: event.reason || 'Match unavailable' });
        return;
      }

      if (offlineSinceRef.current === null) offlineSinceRef.current = Date.now();
      if (disconnectSeqRef.current === null) disconnectSeqRef.current = lastSeqRef.current;

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setConnection('offline');
        dispatch({ type: 'mark_stale' });
        return;
      }

      setConnection('reconnecting');
      wasReconnectingRef.current = true;
      const base = event.code === 4429 ? MAX_BACKOFF_MS : backoffRef.current;
      const jitter = Math.floor(Math.random() * 250);
      const delay = Math.min(base, MAX_BACKOFF_MS) + jitter;
      backoffRef.current = Math.min(backoffRef.current * 2, MAX_BACKOFF_MS);

      timerRef.current = setTimeout(() => {
        connectWs();
      }, delay);
    };
  }, [matchId, clearReconnectTimer, closeSocketSilently, loadChatHistory, showCaughtUp]);

  const scheduleSnapshotRetry = useCallback(
    (retryFn) => {
      clearReconnectTimer();
      const jitter = Math.floor(Math.random() * 250);
      const delay = Math.min(backoffRef.current, MAX_BACKOFF_MS) + jitter;
      backoffRef.current = Math.min(backoffRef.current * 2, MAX_BACKOFF_MS);
      timerRef.current = setTimeout(() => {
        if (!unmountedRef.current) retryFn();
      }, delay);
    },
    [clearReconnectTimer]
  );

  const loadSnapshotAndConnect = useCallback(async () => {
    clearReconnectTimer();
    closeSocketSilently();

    // Hydrate from local offline store immediately if we have nothing yet
    const hasCurrent = stateRef.current.status === 'ready' && stateRef.current.balls.length > 0;
    if (!hasCurrent) {
      const stored = loadSnapshot(matchId);
      if (stored && stored.balls.length > 0) {
        lastSeqRef.current = stored.lastSeq ?? 0;
        if (disconnectSeqRef.current === null) {
          disconnectSeqRef.current = stored.lastSeq ?? 0;
        }
        dispatch({
          type: 'snapshot',
          cycle: stored.cycle,
          lastSeq: stored.lastSeq,
          balls: stored.balls,
          commentaryBySeq: stored.commentaryBySeq,
          stale: true,
          savedAt: stored.savedAt,
        });
      } else {
        dispatch({ type: 'loading' });
      }
    }

    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    setConnection(isOffline ? 'offline' : 'connecting');

    try {
      const snap = await apiFetch(`/api/matches/${encodeURIComponent(matchId)}/snapshot`);
      if (unmountedRef.current) return;

      if (snap._fromCache) {
        const cacheTime = snap._cacheDate ? Date.parse(snap._cacheDate) : Date.now();
        lastSeqRef.current = snap.lastSeq ?? 0;
        if (disconnectSeqRef.current === null) disconnectSeqRef.current = lastSeqRef.current;
        dispatch({
          type: 'snapshot',
          cycle: snap.cycle,
          lastSeq: snap.lastSeq,
          balls: snap.balls,
          stale: true,
          savedAt: Number.isNaN(cacheTime) ? Date.now() : cacheTime,
        });
        setConnection('offline');
        scheduleSnapshotRetry(loadSnapshotAndConnect);
        return;
      }

      const prevSeq = disconnectSeqRef.current;
      const nextSeq = snap.lastSeq ?? 0;
      lastSeqRef.current = nextSeq;
      backoffRef.current = BASE_BACKOFF_MS;
      snapshotLoadedRef.current = true;
      dispatch({
        type: 'snapshot',
        cycle: snap.cycle,
        lastSeq: nextSeq,
        balls: snap.balls,
        stale: false,
        savedAt: Date.now(),
      });
      saveSnapshot(
        matchId,
        {
          cycle: snap.cycle,
          lastSeq: nextSeq,
          balls: snap.balls || [],
          commentaryBySeq: stateRef.current.commentaryBySeq,
          savedAt: Date.now(),
        },
        { force: true }
      );
      if (prevSeq !== null) {
        const gained = countCaughtUpBalls(prevSeq, nextSeq);
        if (gained > 0) {
          showCaughtUp(gained);
          disconnectSeqRef.current = null;
        }
      }
      connectWs();
    } catch (err) {
      if (unmountedRef.current) return;
      const hasAnyData =
        stateRef.current.status === 'ready' && stateRef.current.balls.length > 0;
      if (!hasAnyData) {
        dispatch({ type: 'error', error: err.message || 'Failed to load match' });
      } else {
        dispatch({ type: 'mark_stale' });
      }
      if (offlineSinceRef.current === null) offlineSinceRef.current = Date.now();
      if (disconnectSeqRef.current === null) disconnectSeqRef.current = lastSeqRef.current;
      setConnection('offline');
      scheduleSnapshotRetry(loadSnapshotAndConnect);
    }
  }, [matchId, clearReconnectTimer, closeSocketSilently, connectWs, scheduleSnapshotRetry, showCaughtUp]);

  useEffect(() => {
    unmountedRef.current = false;
    loadSnapshotAndConnect();
    loadChatHistory();

    const handleOnline = () => {
      backoffRef.current = BASE_BACKOFF_MS;
      const offlineForMs = offlineSinceRef.current ? Date.now() - offlineSinceRef.current : 0;
      if (!snapshotLoadedRef.current || stateRef.current.stale || offlineForMs > STALE_RECONNECT_MS) {
        loadSnapshotAndConnect();
        loadChatHistory();
      } else {
        connectWs();
      }
    };

    const handleOffline = () => {
      clearReconnectTimer();
      closeSocketSilently();
      if (offlineSinceRef.current === null) offlineSinceRef.current = Date.now();
      if (disconnectSeqRef.current === null) disconnectSeqRef.current = lastSeqRef.current;
      setConnection('offline');
      if (stateRef.current.status === 'ready') {
        dispatch({ type: 'mark_stale' });
      }
      flushSnapshot(matchId);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushSnapshot(matchId);
        return;
      }
      if (document.visibilityState === 'visible') {
        if (!snapshotLoadedRef.current || stateRef.current.stale) {
          backoffRef.current = BASE_BACKOFF_MS;
          loadSnapshotAndConnect();
          return;
        }
        const ws = wsRef.current;
        if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
          backoffRef.current = BASE_BACKOFF_MS;
          connectWs();
        }
      }
    };

    const handlePageHide = () => flushSnapshot(matchId);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      unmountedRef.current = true;
      clearReconnectTimer();
      if (caughtUpTimerRef.current) clearTimeout(caughtUpTimerRef.current);
      closeSocketSilently();
      flushSnapshot(matchId);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [matchId, loadSnapshotAndConnect, loadChatHistory, connectWs, clearReconnectTimer, closeSocketSilently]);

  return {
    state,
    chatState,
    addChatMessage,
    retryChat: loadChatHistory,
    connection,
    caughtUp,
    overKey: selectOverKey(state),
    leaderboardTick: state.leaderboardTick,
    retry: loadSnapshotAndConnect,
  };
}
