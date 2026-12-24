import { useEffect, useRef, useState } from 'react';
import { batterCard, battingState, bowlerCard } from '../lib/broadcast.js';
import PlayerAvatar from './PlayerAvatar.jsx';

export default function EventStrap({ balls, teams }) {
  const [strap, setStrap] = useState(null);
  const lastSeqRef = useRef(null);

  useEffect(() => {
    if (!balls || balls.length === 0) return;
    const latest = balls[balls.length - 1];
    if (lastSeqRef.current === null) {
      lastSeqRef.current = latest.seq;
      return;
    }
    if (latest.seq === lastSeqRef.current) return;
    lastSeqRef.current = latest.seq;

    const prev = balls.length >= 2 ? balls[balls.length - 2] : null;
    const bState = battingState(balls, teams);
    let next = null;
    let durationMs = 5000;

    if (latest.wicket) {
      const card = batterCard(balls, latest.innings, latest.batter);
      next = {
        cls: 'strap-wicket',
        title: 'WICKET!',
        detail: `${latest.batter} ${card ? `${card.runs} (${card.ballsFaced})` : ''} · b ${latest.bowler}`,
        playerName: latest.batter,
        playerTeam: bState.battingTeam,
      };
      durationMs = 10_000;
    } else if (latest.runs === 4 && !latest.extra_type) {
      next = {
        cls: 'strap-four',
        title: 'FOUR',
        detail: `${latest.batter} off ${latest.bowler}`,
        playerName: latest.batter,
        playerTeam: bState.battingTeam,
      };
      durationMs = 10_000;
    } else if (latest.runs === 6 && !latest.extra_type) {
      next = {
        cls: 'strap-six',
        title: 'SIX',
        detail: `${latest.batter} off ${latest.bowler}`,
        playerName: latest.batter,
        playerTeam: bState.battingTeam,
      };
      durationMs = 10_000;
    } else if (prev && prev.innings === latest.innings && prev.bowler !== latest.bowler) {
      const bowl = bowlerCard(balls, latest.innings, latest.bowler);
      next = {
        cls: 'strap-change',
        title: 'NEW BOWLER',
        detail: `${latest.bowler} comes into the attack (${bowl ? `${bowl.overs}-${bowl.runsConceded}-${bowl.wickets}` : '0.0-0-0'})`,
        playerName: latest.bowler,
        playerTeam: bState.bowlingTeam,
      };
      durationMs = 6000;
    } else if (prev && prev.innings === latest.innings && prev.wicket && prev.batter !== latest.batter) {
      next = {
        cls: 'strap-change',
        title: 'NEW BATTER',
        detail: `${latest.batter} walks to the crease`,
        playerName: latest.batter,
        playerTeam: bState.battingTeam,
      };
      durationMs = 6000;
    }

    if (next) {
      setStrap(next);
      const t = setTimeout(() => setStrap(null), durationMs);
      return () => clearTimeout(t);
    }
  }, [balls, teams]);

  if (!strap) return null;

  return (
    <div className={`event-strap ${strap.cls}`}>
      <PlayerAvatar name={strap.playerName} team={strap.playerTeam} size={46} />
      <div className="strap-text">
        <strong>{strap.title}</strong>
        <span>{strap.detail}</span>
      </div>
    </div>
  );
}
