import { useEffect, useState } from 'react';
import { isLegal } from '../lib/scoreboard.js';

function eventBadge(b) {
  if (b.wicket) return { label: 'WICKET', cls: 'badge-w', rowCls: 'row-w' };
  if (b.extra_type === 'wide') {
    const extra = b.runs - 1;
    return { label: extra > 0 ? `Wd+${extra}` : 'Wd', cls: '', rowCls: '' };
  }
  if (b.extra_type === 'noball') {
    const bat = b.runs - 1;
    return { label: bat > 0 ? `Nb+${bat}` : 'Nb', cls: '', rowCls: '' };
  }
  if (b.runs === 4) return { label: 'FOUR', cls: 'badge-4', rowCls: 'row-4' };
  if (b.runs === 6) return { label: 'SIX', cls: 'badge-6', rowCls: 'row-6' };
  return { label: String(b.runs), cls: '', rowCls: '' };
}

export default function BallFeed({ feed, commentaryBySeq, onAnnounce }) {
  const [showAll, setShowAll] = useState(false);

  const latest = feed[0];
  useEffect(() => {
    if (!latest || !onAnnounce) return;
    if (latest.wicket) {
      onAnnounce(`Wicket! ${latest.batter} out, bowled by ${latest.bowler}.`);
    } else if (latest.runs === 4 && !latest.extra_type) {
      onAnnounce(`Four runs by ${latest.batter}.`);
    } else if (latest.runs === 6 && !latest.extra_type) {
      onAnnounce(`Six runs by ${latest.batter}.`);
    } else if (latest.ball === 6 && isLegal(latest)) {
      const overRuns = feed
        .filter((b) => b.innings === latest.innings && b.over === latest.over)
        .reduce((sum, b) => sum + b.runs, 0);
      onAnnounce(`End of over ${latest.over + 1}. ${overRuns} runs in the over.`);
    }
  }, [latest, feed, onAnnounce]);

  if (!feed || feed.length === 0) return null;

  const visible = showAll ? feed : feed.slice(0, 60);
  const hasMore = !showAll && feed.length > 60;

  return (
    <section className="stitch-panel" aria-label="Ball by ball commentary">
      <div className="stitch-panel-head">
        <h2 className="stitch-panel-title">Ball-by-Ball Commentary</h2>
        <span className="stitch-panel-count">{feed.length} Balls Recorded</span>
      </div>

      <ul className="stitch-feed-list">
        {visible.map((b) => {
          const badge = eventBadge(b);
          const commentary = b.commentary || commentaryBySeq[b.seq];
          return (
            <li key={b.seq} className={`stitch-feed-row ${badge.rowCls}`}>
              <span className="stitch-feed-ov">
                {b.over}.{b.ball}
              </span>
              <span className={`stitch-feed-badge ${badge.cls}`}>{badge.label}</span>
              <div className="stitch-feed-body">
                <div className="stitch-feed-matchup">
                  {b.bowler.toUpperCase()} TO {b.batter.toUpperCase()}
                </div>
                {commentary && <p className="stitch-feed-comm">{commentary}</p>}
              </div>
            </li>
          );
        })}
      </ul>

      {hasMore && (
        <div className="stitch-feed-more">
          <button type="button" className="btn" onClick={() => setShowAll(true)}>
            Show Earlier Balls ({feed.length - 60} more)
          </button>
        </div>
      )}
    </section>
  );
}
