import { useEffect, useState } from 'react';
import { isLegal } from '../lib/scoreboard.js';

function eventBadge(b) {
  if (b.wicket) return { label: 'WICKET', cls: 'badge-wicket' };
  if (b.extra_type === 'wide') {
    const extra = b.runs - 1;
    return { label: extra > 0 ? `WIDE +${extra}` : 'WIDE', cls: '' };
  }
  if (b.extra_type === 'noball') {
    const bat = b.runs - 1;
    return { label: bat > 0 ? `NO BALL +${bat}` : 'NO BALL', cls: '' };
  }
  if (b.runs === 4) return { label: 'FOUR', cls: 'badge-four' };
  if (b.runs === 6) return { label: 'SIX', cls: 'badge-six' };
  return { label: `${b.runs} ${b.runs === 1 ? 'run' : 'runs'}`, cls: '' };
}

export default function BallFeed({ feed, commentaryBySeq }) {
  const [showAll, setShowAll] = useState(false);
  const [announcement, setAnnouncement] = useState('');

  const latest = feed[0];
  useEffect(() => {
    if (!latest) return;
    if (latest.wicket) {
      setAnnouncement(`Wicket! ${latest.batter} out, bowled by ${latest.bowler}.`);
    } else if (latest.runs === 4 && !latest.extra_type) {
      setAnnouncement(`Four runs by ${latest.batter}.`);
    } else if (latest.runs === 6 && !latest.extra_type) {
      setAnnouncement(`Six runs by ${latest.batter}.`);
    } else if (latest.ball === 6 && isLegal(latest)) {
      const overRuns = feed
        .filter((b) => b.innings === latest.innings && b.over === latest.over)
        .reduce((sum, b) => sum + b.runs, 0);
      setAnnouncement(`End of over ${latest.over + 1}. ${overRuns} runs in the over.`);
    }
  }, [latest, feed]);

  if (!feed || feed.length === 0) return null;

  const visible = showAll ? feed : feed.slice(0, 60);
  const hasMore = !showAll && feed.length > 60;

  return (
    <section className="card" aria-label="Ball by ball feed">
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      <ul className="feed-list">
        {visible.map((b) => {
          const badge = eventBadge(b);
          const commentary = commentaryBySeq[b.seq] ?? b.commentary;
          return (
            <li key={b.seq} className="feed-item">
              <div className="feed-top">
                <div className="feed-left">
                  <span className="feed-over">
                    {b.over}.{b.ball}
                  </span>
                  <span className="feed-matchup">
                    {b.bowler} to {b.batter}
                  </span>
                </div>
                <span className={`feed-badge ${badge.cls}`}>{badge.label}</span>
              </div>
              {commentary && <p className="feed-commentary">{commentary}</p>}
            </li>
          );
        })}
      </ul>

      {hasMore && (
        <button
          type="button"
          className="btn"
          style={{ width: '100%', marginTop: 10 }}
          onClick={() => setShowAll(true)}
        >
          Show earlier balls ({feed.length - 60} more)
        </button>
      )}
    </section>
  );
}
