import { describe, it, expect } from 'vitest';
import {
  OVERS_PER_INNINGS,
  battingState,
  batterCard,
  currentBatters,
  bowlerCard,
  partnership,
  requiredRate,
  matchResultText,
  playerSlug,
  playerPhotoUrl,
  playerInitials,
  recentOvers,
} from './broadcast.js';

const match = { teamA: 'India', teamB: 'Australia' };

function makeLegalBalls(innings, count, runs = 1, batter = 'A', bowler = 'B', wicket = false) {
  return Array.from({ length: count }, (_, i) => ({
    seq: innings * 100 + i + 1,
    innings,
    over: Math.floor(i / 6),
    ball: (i % 6) + 1,
    runs,
    extra_type: null,
    wicket,
    batter,
    bowler,
  }));
}

describe('broadcast helpers', () => {
  it('computes battingState for not_started, innings1, innings2, and finished (overs & 10 wickets)', () => {
    expect(battingState([], match).phase).toBe('not_started');
    expect(battingState(makeLegalBalls(1, 3), match)).toEqual({
      innings: 1,
      battingTeam: 'India',
      bowlingTeam: 'Australia',
      phase: 'innings1',
    });

    const inn2Active = [...makeLegalBalls(1, 30), ...makeLegalBalls(2, 5)];
    expect(battingState(inn2Active, match).phase).toBe('innings2');

    const inn2DoneOvers = [
      ...makeLegalBalls(1, 30),
      ...makeLegalBalls(2, OVERS_PER_INNINGS * 6),
    ];
    expect(battingState(inn2DoneOvers, match).phase).toBe('finished');

    const inn2AllOut = [
      ...makeLegalBalls(1, 30),
      ...makeLegalBalls(2, 10, 0, 'X', 'Y', true),
    ];
    expect(battingState(inn2AllOut, match).phase).toBe('finished');
  });

  it('computes batterCard with noball bat runs, ignoring wides, and strikeRate rounding', () => {
    const balls = [
      { innings: 1, over: 0, ball: 1, runs: 4, extra_type: null, wicket: false, batter: 'Rohit', bowler: 'Starc' },
      { innings: 1, over: 0, ball: 2, runs: 1, extra_type: 'wide', wicket: false, batter: 'Rohit', bowler: 'Starc' },
      { innings: 1, over: 0, ball: 2, runs: 5, extra_type: 'noball', wicket: false, batter: 'Rohit', bowler: 'Starc' },
      { innings: 1, over: 0, ball: 2, runs: 0, extra_type: null, wicket: false, batter: 'Rohit', bowler: 'Starc' },
    ];
    const card = batterCard(balls, 1, 'Rohit', true);
    expect(card).toEqual({
      name: 'Rohit',
      runs: 8,
      ballsFaced: 3,
      fours: 2,
      sixes: 0,
      strikeRate: 266.7,
      isStriker: true,
    });
    expect(batterCard([], 1, 'Rohit').strikeRate).toBe(0);
  });

  it('currentBatters finds non-striker, returns null right after wicket, and skips dismissed batters', () => {
    const balls = [
      { innings: 1, over: 0, ball: 1, runs: 1, extra_type: null, wicket: false, batter: 'Rohit', bowler: 'Starc' },
      { innings: 1, over: 0, ball: 2, runs: 0, extra_type: null, wicket: true, batter: 'Jaiswal', bowler: 'Starc' },
      { innings: 1, over: 0, ball: 3, runs: 2, extra_type: null, wicket: false, batter: 'Kohli', bowler: 'Starc' },
    ];
    expect(currentBatters(balls)).toEqual({ striker: 'Kohli', nonStriker: 'Rohit' });

    const afterWicket = [
      ...balls,
      { innings: 1, over: 0, ball: 4, runs: 0, extra_type: null, wicket: true, batter: 'Kohli', bowler: 'Starc' },
    ];
    expect(currentBatters(afterWicket)).toEqual({ striker: 'Kohli', nonStriker: null });
  });

  it('computes bowlerCard, partnership reset after wicket, requiredRate, and result text', () => {
    const balls = [
      { innings: 1, over: 0, ball: 1, runs: 4, extra_type: null, wicket: false, batter: 'A', bowler: 'Starc' },
      { innings: 1, over: 0, ball: 2, runs: 1, extra_type: 'wide', wicket: false, batter: 'A', bowler: 'Starc' },
      { innings: 1, over: 0, ball: 2, runs: 0, extra_type: null, wicket: true, batter: 'A', bowler: 'Starc' },
      { innings: 1, over: 0, ball: 3, runs: 6, extra_type: null, wicket: false, batter: 'C', bowler: 'Starc' },
    ];
    expect(bowlerCard(balls, 1, 'Starc')).toEqual({
      name: 'Starc',
      overs: '0.3',
      runsConceded: 11,
      wickets: 1,
      economy: 22,
    });
    expect(partnership(balls, 1)).toEqual({ runs: 6, balls: 1 });

    // Chase math: inn1 = 30 (30 balls x 1), inn2 = 12 (6 balls x 2) -> target 31, need 19, ballsLeft 24
    const chase = [...makeLegalBalls(1, 30, 1), ...makeLegalBalls(2, 6, 2)];
    expect(requiredRate(chase)).toEqual({
      target: 31,
      need: 19,
      ballsLeft: 24,
      requiredRate: 4.75,
    });
    expect(recentOvers(chase, 2, 3)).toEqual([{ over: 1, runs: 12 }]);

    // Zero balls left (no division by zero)
    const chaseDone = [...makeLegalBalls(1, 30, 1), ...makeLegalBalls(2, 30, 0)];
    expect(requiredRate(chaseDone).requiredRate).toBe(0);
    expect(matchResultText(chaseDone, match)).toBe('India won by 30 runs');

    const chaseWon = [...makeLegalBalls(1, 30, 1), ...makeLegalBalls(2, 30, 2)];
    expect(matchResultText(chaseWon, match)).toBe('Australia won by 10 wickets');

    const chaseTied = [...makeLegalBalls(1, 30, 1), ...makeLegalBalls(2, 30, 1)];
    expect(matchResultText(chaseTied, match)).toBe('Match tied');

    expect(playerSlug('Virat Kohli')).toBe('virat-kohli');
    expect(playerInitials('Virat Kohli')).toBe('VK');
  });

  it('guards slugify and photo URLs against empty, numeric, or missing-photo names', () => {
    expect(playerSlug(null)).toBe('');
    expect(playerSlug(undefined)).toBe('');
    expect(playerSlug('')).toBe('');
    expect(playerSlug('   ')).toBe('');
    expect(playerSlug('123')).toBe('');
    expect(playerSlug('—')).toBe('');
    expect(playerSlug('Glenn Maxwell')).toBe('glenn-maxwell');
    expect(playerSlug('R. Ashwin')).toBe('r-ashwin');
    expect(playerInitials('—')).toBe('');
    expect(playerInitials(null)).toBe('');

    expect(playerPhotoUrl(null)).toBeNull();
    expect(playerPhotoUrl('')).toBeNull();
    expect(playerPhotoUrl('—')).toBeNull();
    expect(playerPhotoUrl('123')).toBeNull();
    expect(playerPhotoUrl('Tim David')).toBeNull();
    expect(playerPhotoUrl('Virat Kohli')).toBe('/players/virat-kohli.jpg');
  });

  it('never builds invalid /players/ URLs during an innings change', () => {
    const balls = [
      ...makeLegalBalls(1, 30, 1),
      {
        seq: 31,
        cycle: 1,
        innings: 2,
        over: 0,
        ball: 1,
        runs: 0,
        extra_type: null,
        wicket: false,
        batter: 'Travis Head',
        bowler: 'Jasprit Bumrah',
      },
    ];
    const { striker, nonStriker } = currentBatters(balls);
    expect(nonStriker).toBeNull();
    const urls = [striker, nonStriker, balls[balls.length - 1].bowler].map(playerPhotoUrl);
    for (const u of urls) {
      if (u !== null) {
        expect(u).not.toContain('/players/.');
        expect(u).not.toContain('/players/-');
        expect(u).not.toContain('/players/undefined');
      }
    }
    expect(urls).toEqual(['/players/travis-head.jpg', null, '/players/jasprit-bumrah.jpg']);
  });
});
