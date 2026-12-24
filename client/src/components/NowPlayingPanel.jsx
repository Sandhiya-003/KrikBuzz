import {
  batterCard,
  battingState,
  bowlerCard,
  currentBatters,
  partnership,
} from '../lib/broadcast.js';
import PlayerAvatar from './PlayerAvatar.jsx';

export default function NowPlayingPanel({ balls, teams }) {
  if (!balls || balls.length === 0) return null;

  const state = battingState(balls, teams);
  const { striker, nonStriker } = currentBatters(balls);
  const lastBall = balls[balls.length - 1];

  const strikerCard = batterCard(balls, state.innings, striker, true);
  const nonStrikerCard = nonStriker
    ? batterCard(balls, state.innings, nonStriker, false)
    : null;
  const bowler = bowlerCard(balls, state.innings, lastBall.bowler);
  const part = partnership(balls, state.innings);

  return (
    <section className="card np-panel" aria-label="Now batting and bowling">
      <div className="np-grid">
        <div className="np-batters">
          <div className="np-card np-striker">
            <PlayerAvatar name={strikerCard?.name} team={state.battingTeam} size={42} />
            <div className="np-info">
              <div className="np-name-row">
                <span className="np-name">{strikerCard?.name}</span>
                <span className="strike-badge">
                  <span aria-hidden="true">🏏</span> on strike
                </span>
              </div>
              <div className="np-stats">
                <strong>
                  {strikerCard?.runs} ({strikerCard?.ballsFaced})
                </strong>{' '}
                · {strikerCard?.fours}x4 · {strikerCard?.sixes}x6 · SR{' '}
                {strikerCard?.strikeRate.toFixed(1)}
              </div>
            </div>
          </div>

          <div className="np-card">
            <PlayerAvatar
              name={nonStrikerCard?.name || ''}
              team={state.battingTeam}
              size={42}
            />
            <div className="np-info">
              <div className="np-name-row">
                <span className="np-name">{nonStrikerCard ? nonStrikerCard.name : '—'}</span>
                <span className="role-tag">non-striker</span>
              </div>
              {nonStrikerCard ? (
                <div className="np-stats">
                  <strong>
                    {nonStrikerCard.runs} ({nonStrikerCard.ballsFaced})
                  </strong>{' '}
                  · {nonStrikerCard.fours}x4 · {nonStrikerCard.sixes}x6 · SR{' '}
                  {nonStrikerCard.strikeRate.toFixed(1)}
                </div>
              ) : (
                <div className="np-stats">Waiting for next batter</div>
              )}
            </div>
          </div>
        </div>

        <div className="np-card np-bowler">
          <PlayerAvatar name={bowler?.name} team={state.bowlingTeam} size={42} />
          <div className="np-info">
            <div className="np-name-row">
              <span className="np-name">{bowler?.name}</span>
              <span className="role-tag">BOWLING</span>
            </div>
            <div className="np-stats">
              <strong>
                {bowler?.overs}-{bowler?.runsConceded}-{bowler?.wickets}
              </strong>{' '}
              · ECON {bowler?.economy.toFixed(2)}
            </div>
          </div>
        </div>
      </div>

      <div className="np-partnership">
        Partnership: <strong>{part.runs}</strong> ({part.balls})
      </div>
    </section>
  );
}
