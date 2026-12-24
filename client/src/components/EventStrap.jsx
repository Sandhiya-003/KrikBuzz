import { useEffect, useRef, useState } from 'react';
import { batterCard } from '../lib/broadcast.js';

export default function EventStrap({ balls }) {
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

    let next = null;
    if (latest.wicket) {
      const card = batterCard(balls, latest.innings, latest.batter);
      next = {
        cls: 'strap-wicket',
        title: 'WICKET!',
        detail: `${latest.batter} ${card ? `${card.runs} (${card.ballsFaced})` : ''} · b ${latest.bowler}`,
      };
    } else if (latest.runs === 4 && !latest.extra_type) {
      next = {
        cls: 'strap-four',
        title: 'FOUR',
        detail: `${latest.batter} off ${latest.bowler}`,
      };
    } else if (latest.runs === 6 && !latest.extra_type) {
      next = {
        cls: 'strap-six',
        title: 'SIX',
        detail: `${latest.batter} off ${latest.bowler}`,
      };
    }

    if (next) {
      setStrap(next);
      const t = setTimeout(() => setStrap(null), 3000);
      return () => clearTimeout(t);
    }
  }, [balls]);

  if (!strap) return null;

  return (
    <div className={`event-strap ${strap.cls}`}>
      <strong>{strap.title}</strong>
      <span>{strap.detail}</span>
    </div>
  );
}
