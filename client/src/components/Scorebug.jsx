import { useEffect, useRef, useState } from 'react';
import {
  batterCard,
  battingState,
  currentBatters,
  matchResultText,
  recentOvers,
  requiredRate,
  topScorerSummary,
} from '../lib/broadcast.js';
import PlayerAvatar from './PlayerAvatar.jsx';

export default function Scorebug({ scoreboard, balls, teams, cycle }) {
  const teamA = teams?.teamA || 'India';
  const teamB = teams?.teamB || 'Australia';

  const bState = battingState(balls, teams);
  const inn1 = scoreboard?.innings?.find((i) => i.innings === 1);
  const inn2 = scoreboard?.innings?.find((i) => i.innings === 2);
  const active = bState.innings === 2 ? inn2 : inn1;

  const runs = active?.runs ?? 0;
  const wickets = active?.wickets ?? 0;
  const overs = active?.overs ?? '0.0';
  const crr = active ? active.runRate.toFixed(2) : '0.00';

  const chase = requiredRate(balls);
  const result = bState.phase === 'finished' ? matchResultText(balls, teams) : '';

  const { striker } = currentBatters(balls);
  const strikerCard = striker ? batterCard(balls, bState.innings, striker, true) : null;

  const [flash, setFlash] = useState(false);
  const prevRunsRef = useRef(runs);
  useEffect(() => {
    if (prevRunsRef.current !== runs) {
      prevRunsRef.current = runs;
      setFlash(true);
      const t = setTimeout(() => setFlash(false), 600);
      return () => clearTimeout(t);
    }
  }, [runs]);

  // 6s innings break banner when innings 2 begins
  const [showInningsBreak, setShowInningsBreak] = useState(false);
  const prevInningsRef = useRef(bState.innings);
  useEffect(() => {
    if (prevInningsRef.current === 1 && bState.innings === 2 && inn1) {
      setShowInningsBreak(true);
      const t = setTimeout(() => setShowInningsBreak(false), 6000);
      return () => clearTimeout(t);
    }
    prevInningsRef.current = bState.innings;
  }, [bState.innings, inn1]);

  // 3s new match banner on cycle change
  const [showNewMatch, setShowNewMatch] = useState(false);
  const prevCycleRef = useRef(cycle);
  useEffect(() => {
    if (prevCycleRef.current !== undefined && cycle > prevCycleRef.current) {
      setShowNewMatch(true);
      const t = setTimeout(() => setShowNewMatch(false), 3000);
      return () => clearTimeout(t);
    }
    prevCycleRef.current = cycle;
  }, [cycle]);

  const batCode = bState.battingTeam.slice(0, 3).toUpperCase();
  const bowlCode = bState.bowlingTeam.slice(0, 3).toUpperCase();
  const isBatInd = bState.battingTeam.toLowerCase().includes('ind');

  const ariaLabel = `${bState.battingTeam} batting, ${runs} for ${wickets}, ${overs} overs, run rate ${crr}`;

  const top = topScorerSummary(balls);
  const lastOver = recentOvers(balls, bState.innings, 1)[0];
  const lastWkt = [...(balls || [])].reverse().find((b) => b.wicket);
  const tickerItems = [];
  if (top) tickerItems.push(`Top scorer: ${top.name} (${top.runs})`);
  if (lastOver) tickerItems.push(`Last over: ${lastOver.runs} runs`);
  if (lastWkt) tickerItems.push(`Last wicket: ${lastWkt.batter} (b. ${lastWkt.bowler})`);

  return (
    <div className="scorebug-wrap">
      {showNewMatch && (
        <div className="broadcast-banner banner-cycle">NEW MATCH STARTING</div>
      )}
      {showInningsBreak && inn1 && (
        <div className="broadcast-banner banner-break">
          INNINGS BREAK · {teamA} {inn1.runs}/{inn1.wickets} · {teamB} need {inn1.runs + 1} to win
        </div>
      )}

      <section
        className={`scorebug ${flash ? 'score-flash' : ''}`}
        aria-label={ariaLabel}
      >
        <div className="scorebug-meta-row">
          <span className="hero-live-pill">
            <span className="hero-live-dot pulse-dot" aria-hidden="true" />
            LIVE
          </span>
          <span className="scorebug-title">
            {teamA.slice(0, 3).toUpperCase()} vs {teamB.slice(0, 3).toUpperCase()} · 5-Over Demo Match
          </span>
          <span className="sim-tag">SIMULATED MATCH</span>
        </div>

        <div className="scorebug-bar">
          <div className={`sb-batting ${isBatInd ? 'accent-ind' : 'accent-aus'}`}>
            <span className={`flag-badge ${isBatInd ? 'flag-ind' : 'flag-aus'}`} aria-hidden="true">
              {batCode}
            </span>
            <div>
              <div className="sb-role">BATTING</div>
              <div className="sb-score-line">
                <span className="sb-score">
                  {runs}/{wickets}
                </span>
                <span className="sb-overs">({overs})</span>
              </div>
            </div>
          </div>

          <div className="sb-center">
            {bState.phase === 'finished' ? (
              <div className="sb-result">{result}</div>
            ) : chase ? (
              <div className="sb-chase">
                <span>CRR {crr}</span>
                <span>
                  TARGET {chase.target} · NEED {chase.need} FROM {chase.ballsLeft} BALLS · RRR{' '}
                  {chase.requiredRate.toFixed(2)}
                </span>
              </div>
            ) : (
              <div className="sb-crr">CRR {crr}</div>
            )}

            {strikerCard && (
              <div className="sb-spotlight">
                <PlayerAvatar
                  name={strikerCard.name}
                  team={bState.battingTeam}
                  size={36}
                />
                <div className="sb-spotlight-text">
                  <strong>{strikerCard.name}</strong>
                  <span>
                    {strikerCard.runs}* ({strikerCard.ballsFaced})
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="sb-bowling">
            <div className="sb-role">
              {bState.innings === 2 ? '1ST INNS' : 'BOWLING'}
            </div>
            <div className="sb-opp">
              <span>{bowlCode}</span>
              {bState.innings === 2 && inn1 && (
                <span className="sb-prev-score">
                  {inn1.runs}/{inn1.wickets} ({inn1.overs})
                </span>
              )}
            </div>
          </div>
        </div>

        {tickerItems.length > 0 && (
          <div className="sb-ticker" aria-label="Match highlights ticker">
            <div className="sb-ticker-track">
              {tickerItems.join('   ·   ')}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
