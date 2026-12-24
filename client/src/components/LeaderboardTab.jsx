import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { ErrorState, LoadingState } from './States.jsx';

export default function LeaderboardTab({ matchId, leaderboardTick, isOffline = false }) {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchLeaderboard = useCallback(async () => {
    if (isOffline) {
      setLoading(false);
      return;
    }
    setError('');
    try {
      const res = await apiFetch(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`);
      setData(res);
    } catch (err) {
      setError(err.message || 'Failed to load leaderboard.');
    } finally {
      setLoading(false);
    }
  }, [matchId, isOffline]);

  useEffect(() => {
    fetchLeaderboard();
  }, [fetchLeaderboard, leaderboardTick]);

  useEffect(() => {
    const id = setInterval(fetchLeaderboard, 30_000);
    return () => clearInterval(id);
  }, [fetchLeaderboard]);

  if (isOffline) {
    return (
      <div className="stitch-empty-box" role="status">
        <div className="stitch-note-label">OFFLINE</div>
        <strong>Leaderboard needs a connection.</strong>
        <p className="muted-text">Reconnect to view live rankings.</p>
      </div>
    );
  }

  if (loading && !data) return <LoadingState />;
  if (error && !data) return <ErrorState message={error} onRetry={fetchLeaderboard} />;

  const rows = data?.leaderboard || [];
  const me = data?.me;
  const meInTop = me && rows.some((r) => r.userId === me.userId);

  if (rows.length === 0) {
    return (
      <div className="stitch-empty-box">
        <div className="stitch-note-label">EMPTY STATE</div>
        <strong>Board Opens After Over 1</strong>
        <p className="muted-text">
          No scores posted yet. Lock your next-over pick before the first ball leaves the hand.
        </p>
      </div>
    );
  }

  const first = rows[0];
  const second = rows[1];
  const third = rows[2];

  return (
    <div className="stitch-lb-wrap">
      {rows.length >= 1 && (
        <div className="stitch-podium">
          {second && (
            <div className="podium-card">
              <div className="podium-rank">#02</div>
              <div className="podium-name">{second.name}</div>
              <div className="podium-pts">{second.points} PTS</div>
              <div className="podium-sub">
                {second.correct}/{second.predictions} correct
              </div>
            </div>
          )}
          {first && (
            <div className="podium-card podium-first">
              <span className="podium-leader-pill">LEADER · #01</span>
              <div className="podium-name">{first.name}</div>
              <div className="podium-pts">{first.points} PTS</div>
              <div className="podium-sub">
                {first.correct}/{first.predictions} correct
              </div>
            </div>
          )}
          {third && (
            <div className="podium-card">
              <div className="podium-rank">#03</div>
              <div className="podium-name">{third.name}</div>
              <div className="podium-pts">{third.points} PTS</div>
              <div className="podium-sub">
                {third.correct}/{third.predictions} correct
              </div>
            </div>
          )}
        </div>
      )}

      <div className="table-wrap stitch-lb-table-box">
        <table className="lb-table">
          <caption className="sr-only">Top fans by prediction points</caption>
          <thead>
            <tr>
              <th scope="col">Rank</th>
              <th scope="col">Fan</th>
              <th scope="col" className="num">Points</th>
              <th scope="col" className="num">Correct</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const isMe = user && row.userId === user.id;
              return (
                <tr key={row.userId} className={isMe ? 'row-me' : undefined}>
                  <td className="num">{String(row.rank).padStart(2, '0')}</td>
                  <td>
                    {row.name}
                    {isMe && <span className="you-pill">YOU</span>}
                  </td>
                  <td className="num">{row.points}</td>
                  <td className="num">
                    {row.correct}/{row.predictions}
                  </td>
                </tr>
              );
            })}
            {me && !meInTop && (
              <>
                <tr className="lb-sep">
                  <td colSpan={4} aria-hidden="true">···</td>
                </tr>
                <tr className="row-me">
                  <td className="num">{String(me.rank).padStart(2, '0')}</td>
                  <td>
                    {me.name}
                    <span className="you-pill">YOU</span>
                  </td>
                  <td className="num">{me.points}</td>
                  <td className="num">
                    {me.correct}/{me.predictions}
                  </td>
                </tr>
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
