import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api.js';
import { appendAskItem } from '../lib/askState.js';

const SUGGESTIONS = [
  'Who is the top scorer?',
  "What's the score?",
  'Who is the top bowler?',
  "What's the run rate?",
  'How many sixes?',
];

export default function AskTab({ matchId, isOffline = false }) {
  const [question, setQuestion] = useState('');
  const [items, setItems] = useState([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [canRetry, setCanRetry] = useState(false);
  const [lastFailedQuestion, setLastFailedQuestion] = useState('');
  const [cooldownSec, setCooldownSec] = useState(0);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const id = setTimeout(() => setCooldownSec((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(id);
  }, [cooldownSec]);

  async function submitQuestion(textToAsk, clearInputOnSuccess) {
    const trimmed = textToAsk.trim();
    if (!trimmed || pending || cooldownSec > 0) return;

    setPending(true);
    setError('');
    setCanRetry(false);

    try {
      const data = await apiFetch(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
        method: 'POST',
        body: JSON.stringify({ question: trimmed }),
      });
      setItems((prev) =>
        appendAskItem(prev, {
          id: Date.now() + Math.random(),
          question: trimmed,
          answer: data.answer,
          intent: data.intent,
        })
      );
      if (clearInputOnSuccess) setQuestion('');
    } catch (err) {
      setLastFailedQuestion(trimmed);
      if (err.status === 429) {
        const secs = Math.max(1, Math.ceil((err.retryAfterMs || 5000) / 1000));
        setCooldownSec(secs);
        setError(`You're asking too fast. Try again in ${secs} s.`);
      } else if (err.status === 400) {
        setError(err.message || 'Invalid question.');
      } else {
        setError("Couldn't reach the match data. Try again.");
        setCanRetry(true);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="card ask-card" aria-label="Ask the match">
      <div className="ask-chips" role="group" aria-label="Suggested questions">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            className="btn ask-chip"
            disabled={pending || cooldownSec > 0 || isOffline}
            aria-describedby={isOffline ? 'ask-offline-reason' : undefined}
            onClick={() => submitQuestion(s, false)}
          >
            {s}
          </button>
        ))}
      </div>

      {items.length === 0 && !pending && (
        <p className="muted-text state-box">
          Ask me anything about this match, for example who is the top scorer.
        </p>
      )}

      {(items.length > 0 || pending) && (
        <div className="ask-log" role="log" aria-live="polite">
          {items.map((item) => (
            <article
              key={item.id}
              className={`ask-item ${item.isRefusal ? 'ask-refusal' : ''}`}
            >
              <p className="ask-q">{item.question}</p>
              <p className="ask-a">{item.answer}</p>
              <div className="ask-caption">
                <span>Answered from this match&apos;s recorded balls</span>
                {item.isRefusal && (
                  <span className="feed-badge">Not in the match data</span>
                )}
              </div>
            </article>
          ))}
          {pending && (
            <p className="muted-text" role="status">
              Checking the match data…
            </p>
          )}
        </div>
      )}

      {(error || cooldownSec > 0) && (
        <div className="alert-error chat-alert" role="alert">
          <span>
            {cooldownSec > 0
              ? `You're asking too fast. Try again in ${cooldownSec} s.`
              : error}
          </span>
          {canRetry && (
            <button
              type="button"
              className="btn"
              style={{ marginLeft: 8 }}
              onClick={() => submitQuestion(lastFailedQuestion, true)}
            >
              Retry
            </button>
          )}
        </div>
      )}

      {isOffline && (
        <p id="ask-offline-reason" className="muted-text" role="status" style={{ marginBottom: 8 }}>
          Ask the match needs a connection.
        </p>
      )}

      <form
        className="ask-form"
        onSubmit={(e) => {
          e.preventDefault();
          submitQuestion(question, true);
        }}
      >
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about the match
        </label>
        <input
          id="ask-input"
          type="text"
          maxLength={200}
          disabled={isOffline}
          aria-describedby={isOffline ? 'ask-offline-reason' : undefined}
          placeholder={isOffline ? 'Ask the match needs a connection.' : 'Ask about score, top scorer, wickets…'}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <button
          type="submit"
          className="btn btn-primary"
          disabled={isOffline || pending || !question.trim() || cooldownSec > 0}
        >
          Send
        </button>
      </form>
    </section>
  );
}
