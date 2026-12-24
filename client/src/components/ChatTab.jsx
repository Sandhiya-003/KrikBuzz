import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { ErrorState, LoadingState } from './States.jsx';

function formatRelativeTime(iso, nowMs) {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr} hr ago`;
}

const TYPING_NAMES = [
  'Priya Sharma',
  'Rohan Iyer',
  'Arjun Mehta',
  'Kavya Nair',
  'Vikram Singh',
];

export default function ChatTab({ matchId, chatState, onAddMessage, onRetryHistory, isOffline = false }) {
  const { user } = useAuth();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [canRetrySend, setCanRetrySend] = useState(false);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [strikes, setStrikes] = useState(user?.abuseStrikes || 0);
  const [accountBlocked, setAccountBlocked] = useState(Boolean(user?.blocked));
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [showNewBtn, setShowNewBtn] = useState(false);
  const [typingUser, setTypingUser] = useState(null);

  const listRef = useRef(null);
  const atBottomRef = useRef(true);
  const prevCountRef = useRef(0);

  // Subtle live typing indicator when online
  useEffect(() => {
    if (isOffline) {
      setTypingUser(null);
      return;
    }
    let hideTimer = null;
    let idx = 0;
    const interval = setInterval(() => {
      const name = TYPING_NAMES[idx % TYPING_NAMES.length];
      idx += 1;
      setTypingUser(name);
      hideTimer = setTimeout(() => setTypingUser(null), 2600);
    }, 9000);
    return () => {
      clearInterval(interval);
      if (hideTimer) clearTimeout(hideTimer);
    };
  }, [isOffline]);

  // Update relative timestamps every 30s
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  // Countdown timer for 429 rate limit
  useEffect(() => {
    if (cooldownSec <= 0) return;
    const id = setTimeout(() => setCooldownSec((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(id);
  }, [cooldownSec]);

  function scrollToBottom() {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    atBottomRef.current = true;
    setShowNewBtn(false);
  }

  function handleScroll() {
    const el = listRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= 80;
    atBottomRef.current = nearBottom;
    if (nearBottom) {
      setShowNewBtn(false);
    }
  }

  useEffect(() => {
    const count = chatState.messages.length;
    if (count > prevCountRef.current) {
      if (atBottomRef.current) {
        scrollToBottom();
      } else {
        setShowNewBtn(true);
      }
    }
    prevCountRef.current = count;
  }, [chatState.messages.length]);

  async function submitMessage() {
    if (!text.trim() || sending || cooldownSec > 0 || accountBlocked || isOffline) return;
    setSending(true);
    setSendError('');
    setCanRetrySend(false);

    try {
      const data = await apiFetch(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
        method: 'POST',
        body: JSON.stringify({ text }),
      });
      if (data.message) {
        onAddMessage(data.message);
      }
      setText('');
      atBottomRef.current = true;
    } catch (err) {
      if (err.status === 403 && (err.code === 'account_blocked' || err.blocked)) {
        setAccountBlocked(true);
        if (typeof err.strikes === 'number') setStrikes(err.strikes);
        setText('');
        setSendError(
          err.message ||
            'Your account has been blocked for repeated abusive language.'
        );
      } else if (err.status === 422) {
        if (typeof err.strikes === 'number') setStrikes(err.strikes);
        setSendError(err.message || 'That message was blocked by chat moderation.');
      } else if (err.status === 429) {
        const secs = Math.max(1, Math.ceil((err.retryAfterMs || 5000) / 1000));
        setCooldownSec(secs);
        setSendError(`You're sending messages too fast. Try again in ${secs} s.`);
      } else if (err.status === 400) {
        setSendError(err.message || 'Invalid message.');
      } else {
        setSendError("Couldn't send. Check your connection and try again.");
        setCanRetrySend(true);
      }
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitMessage();
    }
  }

  const nearLimit = text.length >= 240;

  return (
    <section className="card chat-card" aria-label="Fan chat">
      {chatState.status === 'loading' && chatState.messages.length === 0 && <LoadingState />}
      {chatState.status === 'error' && chatState.messages.length === 0 && (
        <ErrorState message={chatState.error} onRetry={onRetryHistory} />
      )}

      {chatState.messages.length === 0 && chatState.status === 'ready' && (
        <p className="muted-text state-box">No messages yet. Say hello!</p>
      )}

      {chatState.messages.length > 0 && (
        <div className="chat-list-wrap">
          <div
            ref={listRef}
            className="chat-list"
            role="log"
            aria-live="polite"
            aria-relevant="additions"
            onScroll={handleScroll}
          >
            {chatState.messages.map((m) => {
              const isMine = user && m.userId === user.id;
              return (
                <article
                  key={m.id}
                  className={`chat-msg ${isMine ? 'chat-mine' : ''}`}
                >
                  <div className="chat-meta">
                    <strong>{isMine ? 'You' : m.name}</strong>
                    <span>{formatRelativeTime(m.createdAt, nowMs)}</span>
                  </div>
                  <p className="chat-text">{m.text}</p>
                </article>
              );
            })}
          </div>

          {showNewBtn && (
            <button
              type="button"
              className="btn btn-primary chat-new-btn"
              onClick={scrollToBottom}
            >
              New messages
            </button>
          )}
        </div>
      )}

      {(sendError || cooldownSec > 0 || accountBlocked || strikes > 0) && (
        <div className="alert-error chat-alert" role="alert">
          <span>
            {accountBlocked
              ? sendError || 'Your account has been blocked for repeated abusive language.'
              : cooldownSec > 0
              ? `You're sending messages too fast. Try again in ${cooldownSec} s.`
              : sendError ||
                `Abuse warning ${strikes}/3 — ${Math.max(0, 3 - strikes)} ${
                  3 - strikes === 1 ? 'chance' : 'chances'
                } left before account block.`}
          </span>
          {canRetrySend && !accountBlocked && (
            <button
              type="button"
              className="btn"
              style={{ marginLeft: 8 }}
              onClick={submitMessage}
            >
              Retry
            </button>
          )}
        </div>
      )}

      {(typingUser || (text.trim().length > 0 && !isOffline && !accountBlocked)) && (
        <div className="typing-indicator" role="status" aria-live="polite">
          <span>{typingUser ? `${typingUser} is typing` : 'You are typing'}</span>
          <span className="typing-dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
        </div>
      )}

      {isOffline && !accountBlocked && (
        <p id="chat-offline-reason" className="muted-text" role="status" style={{ marginBottom: 8 }}>
          You&apos;re offline. Reconnect to chat.
        </p>
      )}

      <form
        className="chat-form"
        onSubmit={(e) => {
          e.preventDefault();
          submitMessage();
        }}
      >
        <label htmlFor="chat-input" className="sr-only">
          Chat message
        </label>
        <textarea
          id="chat-input"
          className="chat-textarea"
          rows={2}
          maxLength={280}
          disabled={accountBlocked || isOffline}
          aria-describedby={isOffline && !accountBlocked ? 'chat-offline-reason' : undefined}
          placeholder={
            accountBlocked
              ? 'Your account is blocked from chatting.'
              : isOffline
              ? "You're offline. Reconnect to chat."
              : 'Say something about the match…'
          }
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
        />
        <div className="chat-actions">
          <span
            className="muted-text"
            style={{ fontSize: '0.8rem' }}
            aria-live={nearLimit ? 'polite' : 'off'}
          >
            {accountBlocked ? 'Account blocked' : `${text.length}/280`}
          </span>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={accountBlocked || isOffline || sending || !text.trim() || cooldownSec > 0}
          >
            {accountBlocked ? 'Blocked' : sending ? 'Sending…' : 'Send'}
          </button>
        </div>
      </form>
    </section>
  );
}
