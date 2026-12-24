import { useEffect, useRef, useState } from 'react';

export default function Scoreboard({ scoreboard, teams }) {
  const teamA = teams?.teamA || 'India';
  const teamB = teams?.teamB || 'Australia';

  const currentInningsNum = scoreboard?.current || 1;
  const inn1 = scoreboard?.innings?.find((i) => i.innings === 1);
  const inn2 = scoreboard?.innings?.find((i) => i.innings === 2);
  const active = currentInningsNum === 2 ? inn2 : inn1;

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

  const shortA = teamA.slice(0, 3).toUpperCase();
  const shortB = teamB.slice(0, 3).toUpperCase();
  const ariaLabel = `${battingTeam} ${runs} for ${wickets}, ${overs} overs, run rate ${runRate}`;

  return (
    <section
      className={`hero-scoreboard ${flash ? 'score-flash' : ''}`}
      aria-label={ariaLabel}
    >
      <div className="hero-top-row">
        <span className="hero-live-pill">
          <span className="hero-live-dot" aria-hidden="true" />
          LIVE
        </span>
        <span className="hero-meta-pill">Innings {currentInningsNum} of 2</span>
      </div>

      <div className="hero-teams-row">
        <span className="flag-badge flag-ind" aria-hidden="true">{shortA}</span>
        <span>
          {shortA} vs {shortB}
        </span>
        <span className="flag-badge flag-aus" aria-hidden="true">{shortB}</span>
      </div>
      <p className="hero-subtitle">Krikbuzz Live · 5-Over Live Match</p>

      <div className="hero-score-grid">
        <div>
          <div className="hero-team-label">{teamA}</div>
          <div className="hero-score-digits">
            {inn1 ? `${inn1.runs}/${inn1.wickets}` : '0/0'}
          </div>
          <div className="hero-overs">({inn1 ? inn1.overs : '0.0'} overs)</div>
        </div>

        <div className="hero-rr-box">RR {runRate}</div>

        <div>
          <div className="hero-team-label">{teamB}</div>
          {inn2 ? (
            <>
              <div className="hero-score-digits">
                {inn2.runs}/{inn2.wickets}
              </div>
              <div className="hero-overs">({inn2.overs} overs)</div>
            </>
          ) : (
            <div className="hero-yet">Yet to bat</div>
          )}
        </div>
      </div>
    </section>
  );
}
