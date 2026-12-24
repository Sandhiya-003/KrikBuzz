import { computeScoreboard } from './scoreboard.js';

export const initialMatchState = {
  status: 'idle', // 'idle' | 'loading' | 'ready' | 'error'
  error: null,
  cycle: 1,
  lastSeq: 0,
  balls: [],
  commentaryBySeq: {},
  leaderboardTick: 0,
  stale: false,
  savedAt: null,
};

function sortUniqueBalls(balls) {
  const seen = new Set();
  const out = [];
  const sorted = [...balls].sort((a, b) => a.seq - b.seq);
  for (const b of sorted) {
    if (!seen.has(b.seq)) {
      seen.add(b.seq);
      out.push(b);
    }
  }
  return out;
}

export function matchReducer(state, action) {
  switch (action.type) {
    case 'loading':
      return { ...state, status: 'loading', error: null };

    case 'error':
      return { ...state, status: 'error', error: action.error || 'Failed to load match' };

    case 'snapshot': {
      const balls = sortUniqueBalls(action.balls || []);
      const lastSeq = balls.length > 0 ? balls[balls.length - 1].seq : (action.lastSeq ?? 0);
      return {
        ...state,
        status: 'ready',
        error: null,
        cycle: action.cycle ?? 1,
        lastSeq,
        balls,
        commentaryBySeq: action.commentaryBySeq
          ? { ...state.commentaryBySeq, ...action.commentaryBySeq }
          : state.commentaryBySeq,
        stale: Boolean(action.stale),
        savedAt: typeof action.savedAt === 'number' ? action.savedAt : Date.now(),
      };
    }

    case 'mark_stale':
      return {
        ...state,
        stale: true,
        savedAt: typeof action.savedAt === 'number' ? action.savedAt : state.savedAt,
      };

    case 'ball': {
      const ball = action.ball;
      if (!ball) return state;

      if (ball.cycle > state.cycle) {
        return {
          ...state,
          status: 'ready',
          cycle: ball.cycle,
          lastSeq: ball.seq,
          balls: [ball],
        };
      }

      if (ball.cycle < state.cycle) {
        return state;
      }

      if (ball.seq <= state.lastSeq || state.balls.some((b) => b.seq === ball.seq)) {
        return state;
      }

      const balls = sortUniqueBalls([...state.balls, ball]);
      return {
        ...state,
        status: 'ready',
        lastSeq: balls[balls.length - 1].seq,
        balls,
      };
    }

    case 'reset':
      return {
        ...state,
        cycle: 1,
        lastSeq: 0,
        balls: [],
      };

    case 'commentary':
      return {
        ...state,
        commentaryBySeq: {
          ...state.commentaryBySeq,
          [action.seq]: action.text,
        },
      };

    case 'leaderboard_updated':
      return {
        ...state,
        leaderboardTick: state.leaderboardTick + 1,
      };

    default:
      return state;
  }
}

export function selectScoreboard(state) {
  return computeScoreboard(state.balls);
}

export function selectCurrentOverDeliveries(state) {
  if (state.balls.length === 0) return [];
  const last = state.balls[state.balls.length - 1];
  return state.balls.filter((b) => b.innings === last.innings && b.over === last.over);
}

export function selectFeed(state) {
  return [...state.balls].reverse();
}

export function selectOverKey(state) {
  if (state.balls.length === 0) return null;
  const last = state.balls[state.balls.length - 1];
  return `${last.cycle}-${last.innings}-${last.over}`;
}
