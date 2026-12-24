import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../lib/api.js';
import { ErrorState, LoadingState } from './States.jsx';

const BUCKET_LABELS = {
  '0-5': '0-5 runs',
  '6-10': '6-10 runs',
  '11+': '11+ runs',
};

export default function PredictTab({
  matchId,
  overKey,
  connection,
  leaderboardTick,
  onAnnounce,
  isOffline = false,
}) {
  const [openData, setOpenData] = useState(null);
  const [openLoading, setOpenLoading] = useState(true);
  const [openError, setOpenError] = useState('');
  const [selected, setSelected] = useState('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const [mineList, setMineList] = useState([]);
  const [mineLoading, setMineLoading] = useState(true);
  const [mineError, setMineError] = useState('');

  const radioRefs = useRef([]);
  const prevScoredMapRef = useRef(new Map());
  const mineInitRef = useRef(false);

  const fetchOpen = useCallback(async () => {
    setOpenError('');
    try {
      const data = await apiFetch(`/api/matches/${encodeURIComponent(matchId)}/predictions/open`);
      setOpenData(data);
    } catch (err) {
      setOpenError(err.message || 'Failed to load open prediction.');
    } finally {
      setOpenLoading(false);
    }
  }, [matchId]);

  const fetchMine = useCallback(async () => {
    setMineError('');
    try {
      const data = await apiFetch(`/api/matches/${encodeURIComponent(matchId)}/predictions/mine`);
      const list = data.predictions || [];

      if (mineInitRef.current && onAnnounce) {
        for (const p of list) {
          const key = `${p.cycle}-${p.innings}-${p.over}`;
          const prevPoints = prevScoredMapRef.current.get(key);
          if (p.points !== null && prevPoints === null) {
            onAnnounce(`Over result: you scored +${p.points}`);
            break;
          }
        }
      }

      const nextMap = new Map();
      for (const p of list) {
        nextMap.set(`${p.cycle}-${p.innings}-${p.over}`, p.points);
      }
      prevScoredMapRef.current = nextMap;
      mineInitRef.current = true;
      setMineList(list);
    } catch (err) {
      setMineError(err.message || 'Failed to load your predictions.');
    } finally {
      setMineLoading(false);
    }
  }, [matchId, onAnnounce]);

  useEffect(() => {
    fetchOpen();
  }, [fetchOpen, overKey]);

  useEffect(() => {
    if (connection === 'live') {
      fetchOpen();
    }
  }, [connection, fetchOpen]);

  useEffect(() => {
    fetchMine();
  }, [fetchMine, leaderboardTick]);

  const buckets = openData?.open?.buckets || ['0-5', '6-10', '11+'];

  function handleRadioKeyDown(e, idx) {
    let nextIdx = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIdx = (idx + 1) % buckets.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIdx = (idx - 1 + buckets.length) % buckets.length;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      setSelected(buckets[nextIdx]);
      radioRefs.current[nextIdx]?.focus();
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!openData?.open || openData.mine) return;
    setSubmitError('');
    setSubmitting(true);

    try {
      await apiFetch(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
        method: 'POST',
        body: JSON.stringify({
          innings: openData.open.innings,
          over: openData.open.over,
          bucket: selected,
        }),
      });
      await Promise.all([fetchOpen(), fetchMine()]);
    } catch (err) {
      setSubmitError(err.message || 'Could not lock in prediction.');
      await fetchOpen();
    } finally {
      setSubmitting(false);
    }
  }

  const open = openData?.open;
  const lockedBucket = openData?.mine;
  const targetLabel = open ? `Innings ${open.innings} · Over ${open.over + 1}` : '';

  return (
    <div>
      {openLoading && !openData && <LoadingState />}
      {openError && !openData && <ErrorState message={openError} onRetry={fetchOpen} />}

      {open && (
        <section className="card" aria-labelledby="predict-heading">
          <h2 id="predict-heading" className="section-title">
            Predict runs in: {targetLabel}
          </h2>

          {submitError && (
            <div className="alert-error" role="alert">
              {submitError}
            </div>
          )}

          {isOffline && (
            <p id="predict-offline-reason" className="muted-text" role="status" style={{ marginBottom: 8 }}>
              Predictions need a connection.
            </p>
          )}

          {lockedBucket ? (
            <p className="locked-banner" role="status">
              Locked in: <strong>{lockedBucket}</strong> for {targetLabel}
            </p>
          ) : (
            <form onSubmit={handleSubmit}>
              <div
                role="radiogroup"
                aria-labelledby="predict-heading"
                className="radio-grid"
              >
                {buckets.map((bucket, idx) => {
                  const checked = selected === bucket;
                  return (
                    <button
                      key={bucket}
                      ref={(el) => {
                        radioRefs.current[idx] = el;
                      }}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      tabIndex={checked ? 0 : -1}
                      className={`radio-btn ${checked ? 'radio-selected' : ''}`}
                      disabled={submitting || isOffline}
                      aria-describedby={isOffline ? 'predict-offline-reason' : undefined}
                      onClick={() => setSelected(bucket)}
                      onKeyDown={(e) => handleRadioKeyDown(e, idx)}
                    >
                      {BUCKET_LABELS[bucket] || bucket}
                    </button>
                  );
                })}
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: '100%', marginTop: 12 }}
                disabled={submitting || isOffline}
                aria-describedby={isOffline ? 'predict-offline-reason' : undefined}
              >
                {isOffline ? 'Offline — cannot lock in' : submitting ? 'Locking in…' : 'Lock in prediction'}
              </button>
            </form>
          )}
        </section>
      )}

      <section className="card" aria-labelledby="recent-predictions-heading">
        <h2 id="recent-predictions-heading" className="section-title">
          Your recent predictions
        </h2>

        {mineLoading && mineList.length === 0 && <LoadingState />}
        {mineError && mineList.length === 0 && (
          <ErrorState message={mineError} onRetry={fetchMine} />
        )}
        {!mineLoading && !mineError && mineList.length === 0 && (
          <p className="muted-text">No predictions yet</p>
        )}

        {mineList.length > 0 && (
          <ul className="feed-list">
            {mineList.map((p) => {
              const key = `${p.cycle}-${p.innings}-${p.over}`;
              const isScored = p.points !== null;
              const ptsText = !isScored
                ? 'Pending'
                : p.points > 0
                  ? `+${p.points} pts`
                  : '0 pts';
              const badgeCls =
                p.points === 10
                  ? 'badge-four'
                  : p.points === 3
                    ? 'badge-six'
                    : '';

              return (
                <li key={key} className="feed-item">
                  <div className="feed-top">
                    <div>
                      <strong>
                        Innings {p.innings} · Over {p.over + 1}
                      </strong>
                      <div className="muted-text" style={{ fontSize: '0.85rem' }}>
                        Pick: {p.bucket}
                        {isScored && p.actualRuns !== null ? ` · Actual: ${p.actualRuns} runs` : ''}
                      </div>
                    </div>
                    <span className={`feed-badge ${badgeCls}`}>{ptsText}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
