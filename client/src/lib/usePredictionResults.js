import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from './api.js';
import {
  findNewCorrect,
  isWithinHiddenGrace,
  loadSeenKeys,
  mergeCelebrationItems,
  overKeyOf,
  saveSeenKeys,
} from './celebrate.js';

export function usePredictionResults({
  matchId,
  userId,
  leaderboardTick,
  connection,
  onAnnounce,
}) {
  const [predictions, setPredictions] = useState([]);
  const [celebrationItems, setCelebrationItems] = useState([]);

  const baselineDoneRef = useRef(false);
  const seenKeysRef = useRef(new Set());
  const prevScoredMapRef = useRef(new Map());
  const hiddenPendingRef = useRef([]); // { pred, detectedAt }
  const devShownRef = useRef(false);

  // Reset per-user state whenever userId changes
  useEffect(() => {
    baselineDoneRef.current = false;
    prevScoredMapRef.current = new Map();
    hiddenPendingRef.current = [];
    seenKeysRef.current = loadSeenKeys(userId);
    setCelebrationItems([]);
  }, [userId]);

  const flushHidden = useCallback(() => {
    if (hiddenPendingRef.current.length === 0) return;
    const now = Date.now();
    const valid = [];
    for (const entry of hiddenPendingRef.current) {
      if (isWithinHiddenGrace(entry.detectedAt, now)) {
        valid.push(entry.pred);
      }
      seenKeysRef.current.add(overKeyOf(entry.pred));
    }
    hiddenPendingRef.current = [];
    saveSeenKeys(userId, seenKeysRef.current);
    if (valid.length > 0) {
      setCelebrationItems((prev) => mergeCelebrationItems(prev, valid));
    }
  }, [userId]);

  useEffect(() => {
    function onVisibility() {
      if (document.visibilityState === 'visible') {
        flushHidden();
      }
    }
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [flushHidden]);

  const fetchMine = useCallback(async () => {
    if (!userId) return;
    try {
      const data = await apiFetch(
        `/api/matches/${encodeURIComponent(matchId)}/predictions/mine`
      );
      const list = data.predictions || [];
      setPredictions(list);

      if (!baselineDoneRef.current) {
        for (const p of list) {
          if (p.points !== null) {
            seenKeysRef.current.add(overKeyOf(p));
          }
          prevScoredMapRef.current.set(overKeyOf(p), p.points);
        }
        saveSeenKeys(userId, seenKeysRef.current);
        baselineDoneRef.current = true;
        return;
      }

      // Existing polite live-region announcement for newly scored predictions
      if (onAnnounce) {
        for (const p of list) {
          const key = overKeyOf(p);
          const prevPts = prevScoredMapRef.current.get(key);
          if (p.points !== null && prevPts === null) {
            onAnnounce(`Over result: you scored +${p.points}`);
            break;
          }
        }
      }
      for (const p of list) {
        prevScoredMapRef.current.set(overKeyOf(p), p.points);
      }

      const fresh = findNewCorrect(list, seenKeysRef.current);
      if (fresh.length > 0) {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          const now = Date.now();
          for (const p of fresh) {
            seenKeysRef.current.add(overKeyOf(p));
            hiddenPendingRef.current.push({ pred: p, detectedAt: now });
          }
          saveSeenKeys(userId, seenKeysRef.current);
        } else {
          for (const p of fresh) {
            seenKeysRef.current.add(overKeyOf(p));
          }
          saveSeenKeys(userId, seenKeysRef.current);
          setCelebrationItems((prev) => mergeCelebrationItems(prev, fresh));
        }
      }
    } catch {
      // Non-fatal background check
    }
  }, [matchId, userId, onAnnounce]);

  useEffect(() => {
    fetchMine();
  }, [fetchMine, leaderboardTick]);

  useEffect(() => {
    if (connection === 'live') {
      fetchMine();
    }
  }, [connection, fetchMine]);

  // Dev-only preview trigger (?celebrate=1) — stripped in production builds
  useEffect(() => {
    if (import.meta.env.DEV && !devShownRef.current && userId) {
      const params = new URLSearchParams(window.location.search);
      if (params.get('celebrate') === '1') {
        devShownRef.current = true;
        setCelebrationItems([
          { cycle: 1, innings: 1, over: 2, bucket: '6-10', points: 10, actualRuns: 8 },
        ]);
      }
    }
  }, [userId]);

  const dismissCelebration = useCallback(() => {
    setCelebrationItems([]);
  }, []);

  return {
    predictions,
    celebrationItems,
    dismissCelebration,
    refetchMine: fetchMine,
  };
}
