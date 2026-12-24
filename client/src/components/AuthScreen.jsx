import { useState } from 'react';
import { useAuth } from '../lib/auth.jsx';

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
    <main className="auth-wrap" id="main-content">
      <section className="auth-card" aria-labelledby="auth-heading">
        <h1 id="auth-heading" className="brand-title">
          Krikbuzz Live
        </h1>

        <div className="auth-toggle" role="group" aria-label="Authentication mode">
          <button
            type="button"
            aria-pressed={mode === 'login'}
            onClick={() => switchMode('login')}
          >
            Log in
          </button>
          <button
            type="button"
            aria-pressed={mode === 'signup'}
            onClick={() => switchMode('signup')}
          >
            Sign up
          </button>
        </div>

        {(serverError || sessionMessage) && (
          <div className="alert-error" role="alert">
            {serverError || sessionMessage}
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate>
          {isSignup && (
            <div className="field">
              <label htmlFor="auth-name">Name</label>
              <input
                id="auth-name"
                name="name"
                type="text"
                autoComplete="name"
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

          <div className="field">
            <label htmlFor="auth-email">Email</label>
            <input
              id="auth-email"
              name="email"
              type="email"
              autoComplete="email"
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

          <div className="field">
            <label htmlFor="auth-password">Password</label>
            <input
              id="auth-password"
              name="password"
              type="password"
              autoComplete={isSignup ? 'new-password' : 'current-password'}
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
            className="btn btn-primary"
            style={{ width: '100%' }}
            disabled={pending}
          >
            {pending
              ? isSignup
                ? 'Creating account…'
                : 'Logging in…'
              : isSignup
                ? 'Sign up'
                : 'Log in'}
          </button>
        </form>
      </section>
    </main>
  );
}
