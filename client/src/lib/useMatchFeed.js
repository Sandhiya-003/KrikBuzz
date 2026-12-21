import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { apiFetch } from './api.js';
import { initialMatchState, matchReducer, selectOverKey } from './matchReducer.js';
import { chatReducer, initialChatState } from './chatReducer.js';

const BASE_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 10_000;

export function useMatchFeed(matchId) {
  const [state, dispatch] = useReducer(matchReducer, initialMatchState);
  const [chatState, dispatchChat] = useReducer(chatReducer, initialChatState);
  const [connection, setConnection] = useState(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'connecting'
  );

  const lastSeqRef = useRef(0);
  const backoffRef = useRef(BASE_BACKOFF_MS);
  const wsRef = useRef(null);
  const timerRef = useRef(null);
  const unmountedRef = useRef(false);
  const snapshotLoadedRef = useRef(false);
  const wasReconnectingRef = useRef(false);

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
      setConnection('offline');
      return;
    }

    clearReconnectTimer();
    closeSocketSilently();
    setConnection((prev) => (prev === 'live' || prev === 'reconnecting' ? 'reconnecting' : 'connecting'));

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${lastSeqRef.current}`;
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
        if (typeof msg.seq === 'number' && msg.seq > lastSeqRef.current) {
          lastSeqRef.current = msg.seq;
        }
        backoffRef.current = BASE_BACKOFF_MS;
        setConnection('live');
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

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setConnection('offline');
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
  }, [matchId, clearReconnectTimer, closeSocketSilently]);

  const loadSnapshotAndConnect = useCallback(async () => {
    snapshotLoadedRef.current = false;
    clearReconnectTimer();
    closeSocketSilently();
    dispatch({ type: 'loading' });
    setConnection(
      typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'connecting'
    );

    try {
      const snap = await apiFetch(`/api/matches/${encodeURIComponent(matchId)}/snapshot`);
      if (unmountedRef.current) return;
      lastSeqRef.current = snap.lastSeq ?? 0;
      dispatch({
        type: 'snapshot',
        cycle: snap.cycle,
        lastSeq: snap.lastSeq,
        balls: snap.balls,
      });
      snapshotLoadedRef.current = true;
      connectWs();
    } catch (err) {
      if (unmountedRef.current) return;
      dispatch({ type: 'error', error: err.message || 'Failed to load match' });
      setConnection('offline');
    }
  }, [matchId, clearReconnectTimer, closeSocketSilently, connectWs]);

  useEffect(() => {
    unmountedRef.current = false;
    loadSnapshotAndConnect();
    loadChatHistory();

    const handleOnline = () => {
      backoffRef.current = BASE_BACKOFF_MS;
      if (snapshotLoadedRef.current) {
        connectWs();
      } else {
        loadSnapshotAndConnect();
    loadChatHistory();
      }
    };

    const handleOffline = () => {
      clearReconnectTimer();
      closeSocketSilently();
      setConnection('offline');
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && snapshotLoadedRef.current) {
        const ws = wsRef.current;
        if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
          backoffRef.current = BASE_BACKOFF_MS;
          connectWs();
        }
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      unmountedRef.current = true;
      clearReconnectTimer();
      closeSocketSilently();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [loadSnapshotAndConnect, loadChatHistory, connectWs, clearReconnectTimer, closeSocketSilently]);

  return {
    state,
    chatState,
    addChatMessage,
    retryChat: loadChatHistory,
    connection,
    overKey: selectOverKey(state),
    leaderboardTick: state.leaderboardTick,
    retry: loadSnapshotAndConnect,
  };
}
