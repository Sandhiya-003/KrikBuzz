import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { ErrorState, LoadingState } from './States.jsx';

export default function LeaderboardTab({ matchId, leaderboardTick }) {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchLeaderboard = useCallback(async () => {
    setError('');
    try {
      const res = await apiFetch(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`);
      setData(res);
    } catch (err) {
      setError(err.message || 'Failed to load leaderboard.');
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    fetchLeaderboard();
  }, [fetchLeaderboard, leaderboardTick]);

  useEffect(() => {
    const id = setInterval(fetchLeaderboard, 30_000);
    return () => clearInterval(id);
  }, [fetchLeaderboard]);

  if (loading && !data) return <LoadingState />;
  if (error && !data) return <ErrorState message={error} onRetry={fetchLeaderboard} />;

  const rows = data?.leaderboard || [];
  const me = data?.me;
  const meInTop = me && rows.some((r) => r.userId === me.userId);

  if (rows.length === 0) {
    return (
      <div className="card state-box">
        <p>No scored predictions yet</p>
      </div>
    );
  }

  return (
    <section className="card" aria-label="Prediction leaderboard">
      <div className="table-wrap">
        <table className="lb-table">
          <caption>Top fans by prediction points</caption>
          <thead>
            <tr>
              <th scope="col">Rank</th>
              <th scope="col">Fan</th>
              <th scope="col">Points</th>
              <th scope="col">Correct</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const isMe = user && row.userId === user.id;
              return (
                <tr key={row.userId} className={isMe ? 'row-me' : undefined}>
                  <td className="num">{row.rank}</td>
                  <td>
                    {row.name}
                    {isMe ? ' (you)' : ''}
                  </td>
                  <td className="num">{row.points}</td>
                  <td className="num">{row.correct}</td>
                </tr>
              );
            })}
            {me && !meInTop && (
              <>
                <tr className="lb-sep">
                  <td colSpan={4} aria-hidden="true">
                    ···
                  </td>
                </tr>
                <tr className="row-me">
                  <td className="num">{me.rank}</td>
                  <td>{me.name} (you)</td>
                  <td className="num">{me.points}</td>
                  <td className="num">{me.correct}</td>
                </tr>
              </>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
