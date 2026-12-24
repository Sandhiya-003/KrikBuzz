import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { batRuns } from '../lib/scoreboard.js';
import { battingState, recentOvers } from '../lib/broadcast.js';
import { useMatchFeed } from '../lib/useMatchFeed.js';
import { usePredictionResults } from '../lib/usePredictionResults.js';
import {
  selectCurrentOverDeliveries,
  selectFeed,
  selectScoreboard,
} from '../lib/matchReducer.js';
import ConnectionBadge from './ConnectionBadge.jsx';
import Scorebug from './Scorebug.jsx';
import EventStrap from './EventStrap.jsx';
import NowPlayingPanel from './NowPlayingPanel.jsx';
import OverChips from './OverChips.jsx';
import BallFeed from './BallFeed.jsx';
import PredictTab from './PredictTab.jsx';
import LeaderboardTab from './LeaderboardTab.jsx';
import ChatTab from './ChatTab.jsx';
import AskTab from './AskTab.jsx';
import CelebrationPopup from './CelebrationPopup.jsx';
import TabBar, { TABS } from './TabBar.jsx';
import ErrorBoundary from './ErrorBoundary.jsx';
import { EmptyState, ErrorState, LoadingState } from './States.jsx';

export default function MatchScreen() {
  const { user, logout } = useAuth();
  const {
    state,
    chatState,
    addChatMessage,
    retryChat,
    connection,
    overKey,
    leaderboardTick,
    retry,
  } = useMatchFeed('demo');
  const [activeTab, setActiveTab] = useState('live');
  const [teams, setTeams] = useState({ teamA: 'India', teamB: 'Australia' });
  const [announcement, setAnnouncement] = useState('');
  const [theme, setTheme] = useState('dark');

  const { celebrationItems, dismissCelebration } = usePredictionResults({
    matchId: 'demo',
    userId: user?.id,
    leaderboardTick,
    connection,
    onAnnounce: setAnnouncement,
  });

  useEffect(() => {
    const label = TABS.find((t) => t.id === activeTab)?.label || 'Live';
    document.title = `${label} · Krikbuzz Live`;
  }, [activeTab]);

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
        // Fallback to India vs Australia
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const scoreboard = selectScoreboard(state);
  const currentOver = selectCurrentOverDeliveries(state);
  const feed = selectFeed(state);
  const bState = battingState(state.balls, teams);
  const recentOversList = recentOvers(state.balls, bState.innings, 3);
  const userInitial = (user?.name || 'F').charAt(0).toUpperCase();

  let fours = 0;
  let sixes = 0;
  for (const b of state.balls) {
    if (b.extra_type === 'wide') continue;
    const br = batRuns(b);
    if (br === 4) fours += 1;
    else if (br === 6) sixes += 1;
  }

  const liveMatchStatsCard = state.status === 'ready' && state.balls.length > 0 && (
    <section className="card" aria-label="Match boundary summary">
      <h2 className="section-title">Match Stats</h2>
      <div className="stats-grid">
        <div>
          <div className="stat-value">{fours}</div>
          <div className="stat-label">Fours</div>
        </div>
        <div>
          <div className="stat-value">{sixes}</div>
          <div className="stat-label">Sixes</div>
        </div>
        <div>
          <div className="stat-value">{state.balls.length}</div>
          <div className="stat-label">Deliveries</div>
        </div>
      </div>
    </section>
  );

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>

      {celebrationItems.length > 0 && (
        <CelebrationPopup
          items={celebrationItems}
          matchId="demo"
          onClose={dismissCelebration}
          onSeeLeaderboard={() => {
            dismissCelebration();
            setActiveTab('leaderboard');
          }}
        />
      )}

      <aside className="app-sidebar" aria-label="Primary navigation">
        <div className="auth-brand">
          <span className="brand-mark" aria-hidden="true">K</span>
          <span className="brand-title">
            Krikbuzz <span className="brand-live-pill">Live</span>
          </span>
        </div>

        <TabBar activeTab={activeTab} onChange={setActiveTab} variant="sidebar" />

        <div className="sidebar-promo">
          <strong>Live Cricket. Together.</strong>
          <span className="muted-text">Real-time. Always.</span>
        </div>

        <button
          type="button"
          className="btn theme-toggle"
          onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        >
          {theme === 'dark' ? '☀ Switch to Light' : '☾ Switch to Dark'}
        </button>
      </aside>

      <div className="app-body">
        <header className="app-header">
          <h1 className="brand-title mobile-only">
            Krikbuzz <span className="brand-live-pill">Live</span>
          </h1>
          <div className="header-search" aria-hidden="true">
            <span>IND vs AUS · Live Demo Match</span>
          </div>

          <div className="header-right">
            <ConnectionBadge status={connection} />
            <div className="header-user">
              <span className="avatar" aria-hidden="true">{userInitial}</span>
              <span className="user-name">{user?.name}</span>
              <button type="button" className="btn" onClick={logout}>
                Log out
              </button>
            </div>
          </div>
        </header>

        {connection === 'offline' && (
          <div className="offline-banner" role="status">
            You are offline. Reconnecting when connection returns…
          </div>
        )}

        <main id="main-content" className="main-content">
          <div className="sr-only" aria-live="polite" aria-atomic="true">
            {announcement}
          </div>

          {state.status === 'loading' && <LoadingState />}
          {state.status === 'error' && (
            <ErrorState message={state.error} onRetry={retry} />
          )}
          {state.status === 'ready' && (
            <>
              <Scorebug
                scoreboard={scoreboard}
                balls={state.balls}
                teams={teams}
                cycle={state.cycle}
              />
              <EventStrap balls={state.balls} teams={teams} />
            </>
          )}

          <div className="desktop-only">
            <TabBar activeTab={activeTab} onChange={setActiveTab} variant="subtab" />
          </div>

          <div
            role="tabpanel"
            id={`panel-${activeTab}`}
            aria-labelledby={`tab-${activeTab}`}
          >
            <ErrorBoundary key={activeTab} message="This tab encountered an error. Please reload.">
              {activeTab === 'live' && (
                <div className="desktop-grid">
                  <div>
                    {state.status === 'ready' &&
                      (state.balls.length === 0 ? (
                        <EmptyState />
                      ) : (
                        <>
                          <NowPlayingPanel balls={state.balls} teams={teams} />
                          <OverChips
                            deliveries={currentOver}
                            recentOvers={recentOversList}
                          />
                          <BallFeed
                            feed={feed}
                            commentaryBySeq={state.commentaryBySeq}
                            onAnnounce={setAnnouncement}
                          />
                        </>
                      ))}
                    <div className="desktop-only">
                      {liveMatchStatsCard}
                      <AskTab matchId="demo" />
                    </div>
                  </div>

                  <div className="desktop-only">
                    <PredictTab
                      matchId="demo"
                      overKey={overKey}
                      connection={connection}
                      leaderboardTick={leaderboardTick}
                      onAnnounce={setAnnouncement}
                    />
                    <LeaderboardTab matchId="demo" leaderboardTick={leaderboardTick} />
                    <ChatTab
                      matchId="demo"
                      chatState={chatState}
                      onAddMessage={addChatMessage}
                      onRetryHistory={retryChat}
                    />
                  </div>
                </div>
              )}

              {activeTab === 'predict' && (
                <PredictTab
                  matchId="demo"
                  overKey={overKey}
                  connection={connection}
                  leaderboardTick={leaderboardTick}
                  onAnnounce={setAnnouncement}
                />
              )}

              {activeTab === 'leaderboard' && (
                <LeaderboardTab matchId="demo" leaderboardTick={leaderboardTick} />
              )}

              {activeTab === 'chat' && (
                <ChatTab
                  matchId="demo"
                  chatState={chatState}
                  onAddMessage={addChatMessage}
                  onRetryHistory={retryChat}
                />
              )}

              {activeTab === 'ask' && <AskTab matchId="demo" />}
            </ErrorBoundary>
          </div>
        </main>
      </div>

      <TabBar activeTab={activeTab} onChange={setActiveTab} variant="bottom" />
    </div>
  );
}
