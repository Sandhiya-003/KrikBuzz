import { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../lib/api.js';
import { headlineForOver } from '../lib/celebrate.js';

const CONFETTI_COUNT = 60;
const AUTO_DISMISS_MS = 6000;
const CONFETTI_DURATION_MS = 3000;
const CONFETTI_COLORS = ['#3b82f6', '#7c3aed', '#f5b301', '#22c55e', '#38bdf8', '#c084fc'];

function prefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function makeConfettiParticles() {
  return Array.from({ length: CONFETTI_COUNT }, (_, i) => ({
    id: i,
    left: `${(i * 17 + (i % 7) * 5) % 100}%`,
    color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    isCircle: i % 3 === 0,
    drift: ((i % 11) - 5) * 18,
    rotate: (i % 2 === 0 ? 1 : -1) * (180 + (i % 5) * 90),
    delay: (i % 10) * 45,
    duration: 1800 + (i % 7) * 180,
    size: 6 + (i % 4) * 2,
  }));
}

export default function CelebrationPopup({
  items,
  matchId = 'demo',
  onClose,
  onSeeLeaderboard,
}) {
  const reducedMotion = useMemo(() => prefersReducedMotion(), []);
  const particles = useMemo(
    () => (reducedMotion ? [] : makeConfettiParticles()),
    [reducedMotion]
  );

  const count = items.length;
  const totalPoints = count * 10;
  const latest = items[items.length - 1];
  const headline = headlineForOver(latest?.over || 0);

  const [showConfetti, setShowConfetti] = useState(!reducedMotion);
  const [displayPts, setDisplayPts] = useState(reducedMotion ? totalPoints : 0);
  const [meRank, setMeRank] = useState(null);
  const [paused, setPaused] = useState(false);

  const remainingMsRef = useRef(AUTO_DISMISS_MS);
  const startedAtRef = useRef(Date.now());

  // Fetch user's current leaderboard rank once when popup opens
  useEffect(() => {
    let cancelled = false;
    apiFetch(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`)
      .then((data) => {
        if (!cancelled && data?.me) {
          setMeRank({ rank: data.me.rank, points: data.me.points });
        }
      })
      .catch(() => {
        // Omit rank line on failure
      });
    return () => {
      cancelled = true;
    };
  }, [matchId]);

  // Remove confetti nodes after ~3s
  useEffect(() => {
    if (reducedMotion) return;
    const t = setTimeout(() => setShowConfetti(false), CONFETTI_DURATION_MS);
    return () => clearTimeout(t);
  }, [reducedMotion]);

  // Count-up animation (0 -> totalPoints in 600ms)
  useEffect(() => {
    if (reducedMotion) return;
    let rafId = 0;
    const t0 = performance.now();
    const duration = 600;

    function tick(now) {
      const progress = Math.min(1, (now - t0) / duration);
      setDisplayPts(Math.round(progress * totalPoints));
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      }
    }
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [totalPoints, reducedMotion]);

  // Auto-dismiss timer with pause on hover/focus
  useEffect(() => {
    if (paused) return;
    startedAtRef.current = Date.now();
    const t = setTimeout(() => onClose(), remainingMsRef.current);
    return () => {
      clearTimeout(t);
      const elapsed = Date.now() - startedAtRef.current;
      remainingMsRef.current = Math.max(0, remainingMsRef.current - elapsed);
    };
  }, [paused, onClose]);

  // Esc key closes from anywhere
  useEffect(() => {
    function handleKey(e) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const detailText =
    count === 1
      ? `You predicted ${latest.bucket} runs for Innings ${latest.innings} · Over ${latest.over + 1}. The over made ${latest.actualRuns}.`
      : `${count} correct predictions! Exact bucket matched on each over.`;

  return (
    <div
      className="celebration-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="false"
        aria-labelledby="celebration-title"
        aria-describedby="celebration-detail"
        className={`celebration-card ${reducedMotion ? '' : 'celebration-pop'}`}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) {
            setPaused(false);
          }
        }}
      >
        {showConfetti && (
          <div className="confetti-layer" aria-hidden="true">
            {particles.map((p) => (
              <span
                key={p.id}
                className={`confetti-piece ${p.isCircle ? 'confetti-circle' : ''}`}
                style={{
                  left: p.left,
                  width: p.size,
                  height: p.size,
                  backgroundColor: p.color,
                  animationDelay: `${p.delay}ms`,
                  animationDuration: `${p.duration}ms`,
                  '--drift': `${p.drift}px`,
                  '--rot': `${p.rotate}deg`,
                }}
              />
            ))}
          </div>
        )}

        <div className="celebration-badge">Correct</div>
        <h2 id="celebration-title" className="celebration-title">
          {headline}
        </h2>
        <div className="celebration-points">+{reducedMotion ? totalPoints : displayPts} points</div>

        <p id="celebration-detail" className="celebration-detail">
          {detailText}
        </p>

        {meRank && (
          <p className="celebration-rank">
            Total: <strong>{meRank.points} pts</strong> · Rank <strong>#{meRank.rank}</strong>
          </p>
        )}

        <div className="celebration-actions">
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
          <button type="button" className="btn btn-primary" onClick={onSeeLeaderboard}>
            See leaderboard
          </button>
        </div>

        <div
          className={`celebration-progress ${paused ? 'progress-paused' : ''}`}
          aria-hidden="true"
        />
      </div>
    </div>
  );
}
