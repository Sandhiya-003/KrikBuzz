import { useEffect, useRef, useState } from 'react';
import {
  batterCard,
  battingState,
  bowlerCard,
  currentBatters,
  matchResultText,
  partnership,
  playerInitials,
  playerPhotoUrl,
  playerSlug,
  recentOvers,
  requiredRate,
} from '../lib/broadcast.js';
import { isLegal } from '../lib/scoreboard.js';

function PortraitCard({ name, team, badge, badgeTone, statsLine, subLine, emptyLabel = 'Waiting…' }) {
  const [failedSlug, setFailedSlug] = useState(null);
  const isAus = String(team).toLowerCase().includes('aus');
  const slug = playerSlug(name);
  const photoUrl = playerPhotoUrl(name);
  const initials = playerInitials(name);
  const showImg = Boolean(photoUrl && failedSlug !== slug);
  const hasPlayer = Boolean(slug);

  return (
    <div className="stitch-portrait-col">
      <div className={`stitch-portrait-frame ${isAus ? 'frame-aus' : 'frame-ind'}`}>
        {badge && hasPlayer && (
          <span className={`stitch-portrait-badge ${badgeTone || ''}`}>
            {badge}
          </span>
        )}
        {showImg ? (
          <img
            src={photoUrl}
            alt={name}
            width={160}
            height={190}
            loading="eager"
            className="stitch-portrait-img"
            onError={() => setFailedSlug(slug)}
          />
        ) : (
          <div className="stitch-portrait-fallback" aria-hidden="true">
            {initials ? (
              <span className="stitch-portrait-initials">{initials}</span>
            ) : (
              <svg viewBox="0 0 40 40" width="56" height="56" opacity="0.35">
                <circle cx="20" cy="14" r="6" fill="currentColor" />
                <path d="M8 36c1-8 7-12 12-12s11 4 12 12" fill="currentColor" />
              </svg>
            )}
          </div>
        )}
      </div>
      <div className="stitch-portrait-name">{hasPlayer ? name : emptyLabel}</div>
      {hasPlayer && statsLine && <div className="stitch-portrait-stats">{statsLine}</div>}
      {hasPlayer && subLine && <div className="stitch-portrait-stats">{subLine}</div>}
    </div>
  );
}

function formatChip(b) {
  if (b.wicket) return { text: 'W', sr: 'wicket', cls: 'chip-w' };
  if (b.extra_type === 'wide') {
    const e = b.runs - 1;
    return { text: e > 0 ? `Wd+${e}` : 'Wd', sr: `wide, ${b.runs} runs`, cls: '' };
  }
  if (b.extra_type === 'noball') {
    const bat = b.runs - 1;
    return { text: bat > 0 ? `Nb+${bat}` : 'Nb', sr: `no ball, ${b.runs} runs`, cls: '' };
  }
  if (b.runs === 4) return { text: '4', sr: 'four', cls: 'chip-4' };
  if (b.runs === 6) return { text: '6', sr: 'six', cls: 'chip-6' };
  return { text: String(b.runs), sr: `${b.runs} runs`, cls: '' };
}

export default function BroadcastBoard({ scoreboard, balls, teams, cycle, stale = false }) {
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

  const lastBall = balls?.[balls.length - 1] || null;
  const { striker, nonStriker } = currentBatters(balls);
  const sCard = striker ? batterCard(balls, bState.innings, striker, true) : null;
  const nsCard = nonStriker ? batterCard(balls, bState.innings, nonStriker, false) : null;
  const bCard = lastBall ? bowlerCard(balls, bState.innings, lastBall.bowler) : null;
  const part = partnership(balls, bState.innings);

  const currentOverBalls = lastBall
    ? balls.filter((b) => b.innings === lastBall.innings && b.over === lastBall.over)
    : [];
  const legalInOver = currentOverBalls.filter(isLegal).length;
  const emptySlots = Math.max(0, 6 - legalInOver);
  const recent = recentOvers(balls, bState.innings, 3);

  const last6Runs = (balls || []).slice(-6).reduce((sum, b) => sum + b.runs, 0);

  // Flash + Innings Break + New Match + Event Strap
  const [flash, setFlash] = useState(false);
  const prevRunsRef = useRef(runs);
  useEffect(() => {
    if (prevRunsRef.current !== runs) {
      prevRunsRef.current = runs;
      setFlash(true);
      const t = setTimeout(() => setFlash(false), 500);
      return () => clearTimeout(t);
    }
  }, [runs]);

  const [showBreak, setShowBreak] = useState(false);
  const prevInnRef = useRef(bState.innings);
  useEffect(() => {
    if (prevInnRef.current === 1 && bState.innings === 2 && inn1) {
      setShowBreak(true);
      const t = setTimeout(() => setShowBreak(false), 6000);
      return () => clearTimeout(t);
    }
    prevInnRef.current = bState.innings;
  }, [bState.innings, inn1]);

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

  const [strap, setStrap] = useState(null);
  const lastSeqRef = useRef(null);
  useEffect(() => {
    if (stale || !balls || balls.length === 0) return;
    const latest = balls[balls.length - 1];
    if (lastSeqRef.current === null) {
      lastSeqRef.current = latest.seq;
      return;
    }
    if (latest.seq === lastSeqRef.current) return;
    lastSeqRef.current = latest.seq;

    const prev = balls.length >= 2 ? balls[balls.length - 2] : null;
    let next = null;
    let ms = 6000;

    if (latest.wicket) {
      const wc = batterCard(balls, latest.innings, latest.batter);
      next = {
        cls: 'strap-w',
        tag: 'WICKET!',
        text: `${latest.batter} b ${latest.bowler} — ${wc ? `${wc.runs} (${wc.ballsFaced})` : ''}`,
        right: `OV ${latest.over}.${latest.ball} · EVENT STRAP`,
      };
      ms = 10_000;
    } else if (latest.runs === 4 && !latest.extra_type) {
      next = {
        cls: 'strap-4',
        tag: 'FOUR!',
        text: `${latest.batter} off ${latest.bowler}`,
        right: `OV ${latest.over}.${latest.ball} · BOUNDARY`,
      };
      ms = 10_000;
    } else if (latest.runs === 6 && !latest.extra_type) {
      next = {
        cls: 'strap-6',
        tag: 'SIX!',
        text: `${latest.batter} launches ${latest.bowler} over the ropes`,
        right: `OV ${latest.over}.${latest.ball} · MAXIMUM`,
      };
      ms = 10_000;
    } else if (prev && prev.innings === latest.innings && prev.bowler !== latest.bowler) {
      next = {
        cls: 'strap-chg',
        tag: 'NEW BOWLER',
        text: `${latest.bowler} comes into the attack`,
        right: `OVER ${latest.over + 1}`,
      };
    } else if (prev && prev.innings === latest.innings && prev.wicket && prev.batter !== latest.batter) {
      next = {
        cls: 'strap-chg',
        tag: 'NEW BATTER',
        text: `${latest.batter} walks to the crease`,
        right: `INNINGS ${latest.innings}`,
      };
    }

      if (next) {
      setStrap(next);
      const t = setTimeout(() => setStrap(null), ms);
      return () => clearTimeout(t);
    }
  }, [balls, stale]);

  const isInn2 = bState.innings === 2;
  const batCode = bState.battingTeam.slice(0, 3).toUpperCase();
  const bowlCode = bState.bowlingTeam.slice(0, 3).toUpperCase();
  const ariaLabel = `${bState.battingTeam} batting, ${runs} for ${wickets}, ${overs} overs, run rate ${crr}`;

  const battingSide = (
    <div className="stitch-side">
      <div className="stitch-side-head">
        <span className="stitch-side-team">
          <span className={`flag-sq ${isInn2 ? 'sq-aus' : 'sq-ind'}`} aria-hidden="true" />
          {bState.battingTeam}
        </span>
        <span className={`stitch-role-pill ${isInn2 ? 'pill-aus' : 'pill-ind'}`}>BATTING</span>
      </div>
      <div className="stitch-portraits-pair">
        <PortraitCard
          name={sCard?.name || ''}
          emptyLabel="Waiting for batter"
          team={bState.battingTeam}
          badge="ON STRIKE"
          badgeTone="badge-gold"
          statsLine={sCard ? `${sCard.runs} (${sCard.ballsFaced}) · ${sCard.fours}x4 · ${sCard.sixes}x6` : ''}
        />
        <PortraitCard
          name={nsCard?.name || ''}
          emptyLabel="Waiting for next batter"
          team={bState.battingTeam}
          statsLine={nsCard ? `${nsCard.runs} (${nsCard.ballsFaced}) · ${nsCard.fours}x4 · ${nsCard.sixes}x6` : ''}
        />
      </div>
    </div>
  );

  const bowlingSide = (
    <div className="stitch-side">
      <div className="stitch-side-head">
        <span className="stitch-side-team">
          <span className={`flag-sq ${isInn2 ? 'sq-ind' : 'sq-aus'}`} aria-hidden="true" />
          {bState.bowlingTeam}
        </span>
        <span className={`stitch-role-pill ${isInn2 ? 'pill-muted' : 'pill-aus'}`}>BOWLING</span>
      </div>
      <div className="stitch-portraits-pair">
        <PortraitCard
          name={bCard?.name || ''}
          emptyLabel="Waiting for bowler"
          team={bState.bowlingTeam}
          badge="BOWLING"
          badgeTone="badge-ink"
          statsLine={bCard ? `${bCard.overs}-${bCard.runsConceded}-${bCard.wickets}` : ''}
        />
        <div className="stitch-side-note">
          {isInn2 && inn1 ? (
            <>
              <div className="stitch-note-label">1ST INNINGS</div>
              <div className="stitch-note-big">
                {inn1.runs}/{inn1.wickets}
              </div>
              <div className="stitch-note-sub">({inn1.overs} OV)</div>
            </>
          ) : (
            <>
              <div className="stitch-note-label">PARTNERSHIP</div>
              <div className="stitch-note-big">{part.runs}</div>
              <div className="stitch-note-sub">({part.balls} balls)</div>
            </>
          )}
        </div>
      </div>
    </div>
  );

  const centerScore = (
    <div className={`stitch-center ${flash && !stale ? 'score-flash' : ''}`}>
      <div className="stitch-center-eyebrow">
        {bState.battingTeam.toUpperCase()} · {isInn2 && chase ? `CHASING ${chase.target}` : '1ST INNINGS'}
      </div>
      <div className="stitch-center-score">
        <span className="stitch-big-num">
          {runs}/{wickets}
        </span>
        <span className="stitch-big-ov">({overs})</span>
      </div>
      {bState.phase === 'finished' ? (
        <div className="stitch-chase-pill">{result}</div>
      ) : chase ? (
        <>
          <div className="stitch-chase-pill">
            TARGET {chase.target} · NEED {chase.need} FROM {chase.ballsLeft} BALLS · RRR {chase.requiredRate.toFixed(2)}
          </div>
          <div className="stitch-center-meta">
            CRR {crr} · {teamA.slice(0, 3).toUpperCase()} {inn1?.runs ?? 0}/{inn1?.wickets ?? 0} ({inn1?.overs ?? '0.0'})
          </div>
        </>
      ) : (
        <>
          <div className="stitch-center-meta">
            CRR {crr} &nbsp;|&nbsp; LAST 6 BALLS: {last6Runs}
          </div>
          <div className="stitch-bowl-pill">{bowlCode} · BOWLING</div>
        </>
      )}
    </div>
  );

  return (
    <section className="stitch-board" aria-label={ariaLabel}>
      <div className="stitch-board-head">
        <div className="stitch-board-head-left">
          {stale ? (
            <span className="stitch-offline-pill">OFFLINE · LAST KNOWN</span>
          ) : (
            <span className="hero-live-pill">
              <span className="hero-live-dot pulse-dot" aria-hidden="true" />
              LIVE
            </span>
          )}
          <span className="stitch-match-title">
            {teamA.slice(0, 3).toUpperCase()} vs {teamB.slice(0, 3).toUpperCase()} · 5-Over Live Match
          </span>
        </div>
        <span className="stitch-phase-label">
          {showNewMatch
            ? 'NEW MATCH STARTING'
            : isInn2
              ? 'INNINGS 2 · CHASE'
              : 'INNINGS 1 · POWERPLAY'}
        </span>
      </div>

      {showBreak && inn1 && (
        <div className="stitch-event-strap strap-6">
          <span className="stitch-strap-tag">INNINGS BREAK</span>
          <span>
            {teamA} {inn1.runs}/{inn1.wickets} · {teamB} need {inn1.runs + 1} to win
          </span>
        </div>
      )}

      {strap && (
        <div className={`stitch-event-strap ${strap.cls}`}>
          <div className="stitch-strap-left">
            <span className="stitch-strap-tag">{strap.tag}</span>
            <span>{strap.text}</span>
          </div>
          <span className="stitch-strap-right">{strap.right}</span>
        </div>
      )}

      <div className="stitch-board-main">
        {isInn2 ? bowlingSide : battingSide}
        {centerScore}
        {isInn2 ? battingSide : bowlingSide}
      </div>

      <div className="stitch-board-foot">
        <div className="stitch-over-strip">
          <span className="stitch-foot-label">
            THIS OVER{bCard ? ` (${bCard.name.split(' ').slice(-1)[0].toUpperCase()})` : ''}:
          </span>
          <div className="stitch-chips-row">
            {currentOverBalls.map((b) => {
              const c = formatChip(b);
              return (
                <span key={b.seq} className={`stitch-chip ${c.cls}`}>
                  <span aria-hidden="true">{c.text}</span>
                  <span className="sr-only">{c.sr}</span>
                </span>
              );
            })}
            {Array.from({ length: emptySlots }).map((_, idx) => (
              <span key={`e-${idx}`} className="stitch-chip chip-empty" aria-hidden="true">
                ·
              </span>
            ))}
          </div>
        </div>

        {recent.length > 0 && (
          <div className="stitch-last3">
            <span className="stitch-foot-label">LAST 3 OVERS:</span>
            {recent.map((o) => (
              <span key={o.over} className="stitch-ov-pill">
                OV {o.over}: {o.runs}
              </span>
            ))}
          </div>
        )}
      </div>

      <span className="sr-only">{batCode} batting</span>
    </section>
  );
}
