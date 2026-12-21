import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useMatchFeed } from '../lib/useMatchFeed.js';
import {
  selectCurrentOverDeliveries,
  selectFeed,
  selectScoreboard,
} from '../lib/matchReducer.js';
import ConnectionBadge from './ConnectionBadge.jsx';
import Scoreboard from './Scoreboard.jsx';
import OverChips from './OverChips.jsx';
import BallFeed from './BallFeed.jsx';
import PredictTab from './PredictTab.jsx';
import LeaderboardTab from './LeaderboardTab.jsx';
import ChatTab from './ChatTab.jsx';
import TabBar, { TABS } from './TabBar.jsx';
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
  const activeTabLabel = TABS.find((t) => t.id === activeTab)?.label;

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>

      <header className="app-header">
        <h1 className="brand-title">Krikbuzz Live</h1>
        <div className="header-user">
          <span className="user-name">{user?.name}</span>
          <button type="button" className="btn" onClick={logout}>
            Log out
          </button>
        </div>
      </header>

      <TabBar activeTab={activeTab} onChange={setActiveTab} />

      <main id="main-content" className="main-content">
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {announcement}
        </div>

        <div
          role="tabpanel"
          id={`panel-${activeTab}`}
          aria-labelledby={`tab-${activeTab}`}
        >
          {activeTab === 'live' && (
            <>
              <div className="conn-bar">
                <ConnectionBadge status={connection} />
              </div>

              {state.status === 'loading' && <LoadingState />}
              {state.status === 'error' && (
                <ErrorState message={state.error} onRetry={retry} />
              )}
              {state.status === 'ready' && (
                <>
                  <Scoreboard scoreboard={scoreboard} teams={teams} />
                  {state.balls.length === 0 ? (
                    <EmptyState />
                  ) : (
                    <>
                      <OverChips deliveries={currentOver} />
                      <BallFeed
                        feed={feed}
                        commentaryBySeq={state.commentaryBySeq}
                        onAnnounce={setAnnouncement}
                      />
                    </>
                  )}
                </>
              )}
            </>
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

          {activeTab !== 'live' &&
            activeTab !== 'predict' &&
            activeTab !== 'leaderboard' &&
            activeTab !== 'chat' && (
            <div className="card state-box">
              <p>
                <strong>{activeTabLabel}</strong> — Coming soon
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
