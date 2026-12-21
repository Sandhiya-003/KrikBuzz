import { useEffect, useRef, useState } from 'react';

export default function Scoreboard({ scoreboard, teams }) {
  const teamA = teams?.teamA || 'India';
  const teamB = teams?.teamB || 'Australia';

  const currentInningsNum = scoreboard?.current || 1;
  const active = scoreboard?.innings?.find((i) => i.innings === currentInningsNum);
  const prev = currentInningsNum === 2 ? scoreboard?.innings?.find((i) => i.innings === 1) : null;

  const battingTeam = currentInningsNum === 1 ? teamA : teamB;
  const runs = active?.runs ?? 0;
  const wickets = active?.wickets ?? 0;
  const overs = active?.overs ?? '0.0';
  const runRate = active ? active.runRate.toFixed(2) : '0.00';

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

  const ariaLabel = `${battingTeam} ${runs} for ${wickets}, ${overs} overs, run rate ${runRate}`;

  return (
    <section
      className={`card score-card ${flash ? 'score-flash' : ''}`}
      aria-label={ariaLabel}
    >
      <p className="match-teams">
        {teamA} vs {teamB}
      </p>

      <div className="score-main">
        <span className="batting-label">
          {battingTeam} · Innings {currentInningsNum}
        </span>
        <span className="score-digits">
          {runs}/{wickets}
        </span>
      </div>

      <div className="score-meta">
        <span>({overs})</span>
        <span>RR {runRate}</span>
      </div>

      {prev && (
        <p className="prev-innings">
          {teamA} {prev.runs}/{prev.wickets} ({prev.overs})
        </p>
      )}
    </section>
  );
}
