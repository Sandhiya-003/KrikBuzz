import { useEffect, useState } from 'react';
import { useAuth } from '../lib/auth.jsx';
import BrandLogo from './BrandLogo.jsx';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function AuthScreen() {
  const { login, signup, sessionMessage } = useAuth();
  const [mode, setMode] = useState('login'); // 'login' | 'signup'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [pending, setPending] = useState(false);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const isSignup = mode === 'signup';

  function switchMode(nextMode) {
    setMode(nextMode);
    setFieldErrors({});
    setServerError('');
  }

  function validate() {
    const errors = {};
    if (isSignup) {
      const trimmed = name.trim();
      if (!trimmed || trimmed.length > 50) {
        errors.name = 'Enter your name (1–50 characters).';
      }
    }
    if (!EMAIL_RE.test(email.trim())) {
      errors.email = 'Enter a valid email address.';
    }
    if (password.length < 8) {
      errors.password = 'Password must be at least 8 characters.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setServerError('');
    if (!validate()) return;

    setPending(true);
    try {
      if (isSignup) {
        await signup(email.trim(), password, name.trim());
      } else {
        await login(email.trim(), password);
      }
    } catch (err) {
      setServerError(err.message || 'Authentication failed. Please try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="stitch-auth" id="main-content">
      <aside className="stitch-auth-left">
        {/* Decorative cricket stadium & pitch backdrop */}
        <svg
          className="stitch-auth-bg-art"
          viewBox="0 0 800 900"
          fill="none"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          {/* Floodlight radial glow */}
          <radialGradient id="kb-glow-l" cx="0.18" cy="0.12" r="0.45">
            <stop offset="0%" stopColor="#F2B632" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#0E5A3A" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="kb-glow-r" cx="0.88" cy="0.22" r="0.4">
            <stop offset="0%" stopColor="#75BA92" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#0E5A3A" stopOpacity="0" />
          </radialGradient>
          <rect width="800" height="900" fill="url(#kb-glow-l)" />
          <rect width="800" height="900" fill="url(#kb-glow-r)" />

          {/* Stadium oval boundary rings */}
          <ellipse cx="640" cy="700" rx="440" ry="340" stroke="#F4EDE0" strokeOpacity="0.1" strokeWidth="2" />
          <ellipse cx="640" cy="700" rx="340" ry="260" stroke="#F4EDE0" strokeOpacity="0.08" strokeWidth="2" strokeDasharray="10 10" />
          <ellipse cx="640" cy="700" rx="220" ry="165" stroke="#F2B632" strokeOpacity="0.14" strokeWidth="2" />

          {/* Cricket pitch strip */}
          <g transform="translate(565 560) rotate(-24)">
            <rect x="0" y="0" width="96" height="270" rx="6" fill="#F4EDE0" fillOpacity="0.08" stroke="#F4EDE0" strokeOpacity="0.2" strokeWidth="2" />
            <line x1="12" y1="34" x2="84" y2="34" stroke="#F4EDE0" strokeOpacity="0.3" strokeWidth="2" />
            <line x1="12" y1="236" x2="84" y2="236" stroke="#F4EDE0" strokeOpacity="0.3" strokeWidth="2" />
            {/* Stumps */}
            <g stroke="#F2B632" strokeOpacity="0.45" strokeWidth="3" strokeLinecap="round">
              <line x1="38" y1="20" x2="38" y2="34" />
              <line x1="48" y1="20" x2="48" y2="34" />
              <line x1="58" y1="20" x2="58" y2="34" />
              <line x1="38" y1="236" x2="38" y2="250" />
              <line x1="48" y1="236" x2="48" y2="250" />
              <line x1="58" y1="236" x2="58" y2="250" />
            </g>
          </g>

          {/* Giant subtle cricket ball with stitched seam */}
          <g transform="translate(650 165)">
            <circle cx="0" cy="0" r="145" fill="#E8452C" fillOpacity="0.12" stroke="#F4EDE0" strokeOpacity="0.16" strokeWidth="2" />
            <path d="M-92 -110 Q 10 -10 92 110" stroke="#F4EDE0" strokeOpacity="0.3" strokeWidth="3" strokeDasharray="8 8" />
            <path d="M-76 -122 Q 26 -22 108 98" stroke="#F4EDE0" strokeOpacity="0.22" strokeWidth="2" strokeDasharray="6 8" />
          </g>

          {/* Bat silhouette crossing top right */}
          <g transform="translate(475 180) rotate(36)" opacity="0.12">
            <rect x="0" y="0" width="52" height="190" rx="10" fill="#F4EDE0" />
            <rect x="19" y="-76" width="14" height="80" rx="6" fill="#F4EDE0" />
          </g>
        </svg>

        <div className="stitch-auth-left-top">
          <BrandLogo dark size={40} />
          <span className="stitch-auth-sim-pill">SIMULATED MATCH</span>
        </div>

        <div className="stitch-auth-left-mid">
          <div className="stitch-auth-pills">
            <span className="stitch-gold-pill">OVER&apos;S UP. LOCK YOUR PICK.</span>
            <span className="stitch-ghost-pill">IND VS AUS · 5-OVER DEMO</span>
          </div>
          <h2 className="stitch-auth-hero">One screen. Every ball. Zero clutter.</h2>
          <p className="stitch-auth-sub">
            Floodlights up, commentary box open. Follow ball-by-ball action, lock next-over
            predictions, climb the leaderboard, and ask the match archive anything.
          </p>

          <div className="stitch-auth-features">
            <div className="stitch-auth-feat">
              <span className="stitch-feat-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <circle cx="12" cy="12" r="3" fill="currentColor" />
                  <path d="M7.5 16.5a6.5 6.5 0 0 1 0-9M16.5 7.5a6.5 6.5 0 0 1 0 9" />
                </svg>
              </span>
              <span>Live Ball-by-Ball</span>
            </div>
            <div className="stitch-auth-feat">
              <span className="stitch-feat-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="8" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </span>
              <span>Over Predictions</span>
            </div>
            <div className="stitch-auth-feat">
              <span className="stitch-feat-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
              </span>
              <span>Ask &amp; Fan Chat</span>
            </div>
          </div>
        </div>

        <div className="stitch-auth-left-foot">
          <span>MATCH CENTRE · BROADCAST EDITION</span>
          <span>5.0 Overs · Ball-by-Ball</span>
        </div>
      </aside>

      <section className="stitch-auth-right" aria-labelledby="auth-heading">
        <div className="stitch-auth-form-wrap">
          <div className="mobile-only" style={{ marginBottom: 18 }}>
            <BrandLogo size={36} />
          </div>

          <div className="stitch-auth-tabs" role="group" aria-label="Authentication mode">
            <button
              type="button"
              aria-pressed={mode === 'login'}
              onClick={() => switchMode('login')}
            >
              Sign In
            </button>
            <button
              type="button"
              aria-pressed={mode === 'signup'}
              onClick={() => switchMode('signup')}
            >
              Create Account
            </button>
          </div>

          <h1 id="auth-heading" className="stitch-auth-title">
            {isSignup ? 'Join the Commentary Box' : 'Step into the Commentary Box'}
          </h1>
          <p className="stitch-auth-desc">
            {isSignup
              ? 'Create a fan account to lock over predictions and join fan chat.'
              : 'Sign in to lock over predictions and join fan chat.'}
          </p>

          {isOffline && (
            <div className="offline-banner" role="status" style={{ marginBottom: 12 }}>
              You&apos;re offline. Connect to sign in.
            </div>
          )}

          {(serverError || sessionMessage) && (
            <div className="alert-error" role="alert">
              {serverError || sessionMessage}
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate>
            {isSignup && (
              <div className="stitch-field">
                <label htmlFor="auth-name">NAME</label>
                <input
                  id="auth-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  placeholder="Your display name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  aria-invalid={Boolean(fieldErrors.name)}
                  aria-describedby={fieldErrors.name ? 'err-name' : undefined}
                />
                {fieldErrors.name && (
                  <p id="err-name" className="field-error">
                    {fieldErrors.name}
                  </p>
                )}
              </div>
            )}

            <div className="stitch-field">
              <label htmlFor="auth-email">EMAIL ADDRESS</label>
              <input
                id="auth-email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@krikbuzz.live"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? 'err-email' : undefined}
              />
              {fieldErrors.email && (
                <p id="err-email" className="field-error">
                  {fieldErrors.email}
                </p>
              )}
            </div>

            <div className="stitch-field">
              <label htmlFor="auth-password">PASSWORD</label>
              <input
                id="auth-password"
                name="password"
                type="password"
                autoComplete={isSignup ? 'new-password' : 'current-password'}
                placeholder="At least 8 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password ? 'err-password' : undefined}
              />
              {fieldErrors.password && (
                <p id="err-password" className="field-error">
                  {fieldErrors.password}
                </p>
              )}
            </div>

            <button
              type="submit"
              className="stitch-submit-btn"
              disabled={pending || isOffline}
            >
              {pending
                ? isSignup
                  ? 'Creating Account…'
                  : 'Entering Match Centre…'
                : isSignup
                  ? 'Create Fan Account'
                  : 'Enter Match Centre'}
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
