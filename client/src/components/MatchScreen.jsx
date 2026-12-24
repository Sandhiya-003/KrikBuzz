import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useMatchFeed } from '../lib/useMatchFeed.js';
import { usePredictionResults } from '../lib/usePredictionResults.js';
import { usePwa } from '../lib/pwa.js';
import { selectFeed, selectScoreboard } from '../lib/matchReducer.js';
import ConnectionBadge from './ConnectionBadge.jsx';
import BroadcastBoard from './BroadcastBoard.jsx';
import BallFeed from './BallFeed.jsx';
import PredictTab from './PredictTab.jsx';
import LeaderboardTab from './LeaderboardTab.jsx';
import ChatTab from './ChatTab.jsx';
import AskTab from './AskTab.jsx';
import CelebrationPopup from './CelebrationPopup.jsx';
import BrandLogo from './BrandLogo.jsx';
import PushToggle from './PushToggle.jsx';
import ErrorBoundary from './ErrorBoundary.jsx';
import { EmptyState, ErrorState, LoadingState } from './States.jsx';

const PANEL_TABS = [
  { id: 'predict', label: 'Predict' },
  { id: 'leaderboard', label: 'Board' },
  { id: 'chat', label: 'Chat' },
  { id: 'ask', label: 'Ask' },
];

const MOBILE_TABS = [
  { id: 'live', label: 'Live' },
  { id: 'predict', label: 'Predict' },
  { id: 'leaderboard', label: 'Board' },
  { id: 'chat', label: 'Chat' },
  { id: 'ask', label: 'Ask' },
];

function formatAge(savedAt, nowMs) {
  if (!savedAt) return '';
  const sec = Math.max(0, Math.floor((nowMs - savedAt) / 1000));
  if (sec < 60) return 'just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min ago`;
  return `${Math.floor(min / 60)} hr ago`;
}

export default function MatchScreen() {
  const { user, logout } = useAuth();
  const { updateReady, applyUpdate, canInstall, promptInstall } = usePwa();
  const {
    state,
    chatState,
    addChatMessage,
    retryChat,
    connection,
    caughtUp,
    overKey,
    leaderboardTick,
    retry,
  } = useMatchFeed('demo');

  const [panelTab, setPanelTab] = useState('predict');
  const [mobileTab, setMobileTab] = useState('live');
  const [teams, setTeams] = useState({ teamA: 'India', teamB: 'Australia' });
  const [announcement, setAnnouncement] = useState('');
  const [theme, setTheme] = useState('light');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const isOffline = connection === 'offline';

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const { celebrationItems, dismissCelebration } = usePredictionResults({
    matchId: 'demo',
    userId: user?.id,
    leaderboardTick,
    connection,
    onAnnounce: setAnnouncement,
  });

  useEffect(() => {
    const label = MOBILE_TABS.find((t) => t.id === mobileTab)?.label || 'Live';
    document.title = `${label} · Krikbuzz Live`;
  }, [mobileTab]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    let cancelled = false;
    apiFetch('/api/matches')
      .then((data) => {
        const demo = data.matches?.find((m) => m.id === 'demo');
        if (!cancelled && demo) {
          setTeams({ teamA: demo.teamA, teamB: demo.teamB });
        }
      })
      .catch(() => {
        // fallback to India vs Australia
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const scoreboard = selectScoreboard(state);
  const feed = selectFeed(state);

  function openLeaderboard() {
    setPanelTab('leaderboard');
    setMobileTab('leaderboard');
  }

  function renderPanelBody(tabId) {
    if (tabId === 'predict') {
      return (
        <PredictTab
          matchId="demo"
          overKey={overKey}
          connection={connection}
          leaderboardTick={leaderboardTick}
          onAnnounce={setAnnouncement}
          isOffline={isOffline}
        />
      );
    }
    if (tabId === 'leaderboard') {
      return (
        <LeaderboardTab
          matchId="demo"
          leaderboardTick={leaderboardTick}
          isOffline={isOffline}
        />
      );
    }
    if (tabId === 'chat') {
      return (
        <ChatTab
          matchId="demo"
          chatState={chatState}
          onAddMessage={addChatMessage}
          onRetryHistory={retryChat}
          isOffline={isOffline}
        />
      );
    }
    return <AskTab matchId="demo" isOffline={isOffline} />;
  }

  return (
    <div className="stitch-shell">
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>

      {celebrationItems.length > 0 && !state.stale && !isOffline && (
        <CelebrationPopup
          items={celebrationItems}
          matchId="demo"
          onClose={dismissCelebration}
          onSeeLeaderboard={() => {
            dismissCelebration();
            openLeaderboard();
          }}
        />
      )}

      {updateReady && (
        <div className="pwa-update-bar" role="status">
          <span>A new version is ready. Reload to update.</span>
          <button type="button" className="btn btn-primary" onClick={applyUpdate}>
            Reload
          </button>
        </div>
      )}

      <header className="stitch-header">
        <div className="stitch-header-left">
          <h1 style={{ margin: 0, display: 'flex', alignItems: 'center' }}>
            <BrandLogo dark={theme === 'dark'} size={34} />
          </h1>
          <span className="stitch-sim-pill">SIMULATED MATCH</span>
        </div>

        <div className="stitch-header-right">
          <ConnectionBadge status={connection} />
          <PushToggle matchId="demo" isOffline={isOffline} />
          {canInstall && (
            <button type="button" className="stitch-theme-btn" onClick={promptInstall}>
              Install app
            </button>
          )}
          <button
            type="button"
            className="stitch-theme-btn"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          >
            {theme === 'dark' ? '☀ NEWSPRINT' : '☾ FLOODLIGHT'}
          </button>
          <button type="button" className="stitch-logout-btn" onClick={logout}>
            Log out
          </button>
        </div>
      </header>

      {(isOffline || state.stale || caughtUp) && (
        <div className="offline-banner" role="status" aria-live="polite">
          {isOffline || state.stale ? (
            <>
              You&apos;re offline. Showing the scorecard as of{' '}
              {state.savedAt ? new Date(state.savedAt).toLocaleTimeString() : 'last visit'}
              {state.lastSeq ? ` (ball ${state.lastSeq})` : ''}
              {state.savedAt ? ` · ${formatAge(state.savedAt, nowMs)}` : ''}. It will update when
              you&apos;re back.
            </>
          ) : (
            <>
              Back online. Caught up on {caughtUp.balls}{' '}
              {caughtUp.balls === 1 ? 'ball' : 'balls'}.
            </>
          )}
        </div>
      )}

      <main id="main-content" className="stitch-main">
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {announcement}
        </div>

        {state.status === 'loading' && <LoadingState />}
        {state.status === 'error' && (
          <ErrorState message={state.error} onRetry={retry} />
        )}

        {state.status === 'ready' && (
          <>
            <div className={mobileTab === 'live' ? '' : 'desktop-only'}>
              <BroadcastBoard
                scoreboard={scoreboard}
                balls={state.balls}
                teams={teams}
                cycle={state.cycle}
                stale={state.stale || isOffline}
              />
            </div>

            {/* Desktop 2-column content row */}
            <div className="stitch-content-grid desktop-only">
              <ErrorBoundary message="Ball feed encountered an error. Please reload.">
                {state.balls.length === 0 ? (
                  <EmptyState />
                ) : (
                  <BallFeed
                    feed={feed}
                    commentaryBySeq={state.commentaryBySeq}
                    onAnnounce={setAnnouncement}
                  />
                )}
              </ErrorBoundary>

              <section className="stitch-right-panel" aria-label="Match tools">
                <div className="stitch-panel-tabs" role="tablist" aria-label="Match tools">
                  {PANEL_TABS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={panelTab === t.id}
                      className={`stitch-ptab ${panelTab === t.id ? 'ptab-active' : ''}`}
                      onClick={() => setPanelTab(t.id)}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <div className="stitch-panel-body" role="tabpanel">
                  <ErrorBoundary key={panelTab} message="This tab encountered an error. Please reload.">
                    {renderPanelBody(panelTab)}
                  </ErrorBoundary>
                </div>
              </section>
            </div>

            {/* Mobile single-column active tab */}
            <div className="mobile-only">
              <ErrorBoundary key={mobileTab} message="This tab encountered an error. Please reload.">
                {mobileTab === 'live' ? (
                  state.balls.length === 0 ? (
                    <EmptyState />
                  ) : (
                    <BallFeed
                      feed={feed}
                      commentaryBySeq={state.commentaryBySeq}
                      onAnnounce={setAnnouncement}
                    />
                  )
                ) : (
                  <div className="stitch-right-panel">
                    <div className="stitch-panel-body">
                      {renderPanelBody(mobileTab)}
                    </div>
                  </div>
                )}
              </ErrorBoundary>
            </div>
          </>
        )}
      </main>

      <nav className="stitch-mobile-nav mobile-only" aria-label="Match sections">
        <div role="tablist" aria-label="Match sections" style={{ display: 'contents' }}>
          {MOBILE_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={mobileTab === t.id}
              className={`stitch-mnav-btn ${mobileTab === t.id ? 'mnav-active' : ''}`}
              onClick={() => setMobileTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}
