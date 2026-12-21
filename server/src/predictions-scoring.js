import { query } from './db.js';
import { bucketOf, isOverComplete, overRuns } from './predictions-logic.js';
import hub from './hub.js';

export async function scoreOver(matchId, cycle, innings, over) {
  const { rows: balls } = await query(
    `SELECT runs, extra_type
     FROM balls
     WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over = $4
     ORDER BY seq ASC`,
    [matchId, cycle, innings, over]
  );

  if (!isOverComplete(balls)) {
    return false;
  }

  const totalRuns = overRuns(balls);
  const actualBucket = bucketOf(totalRuns);

  const { rowCount } = await query(
    `UPDATE predictions
     SET points = CASE
       WHEN bucket = $5 THEN 10
       WHEN (bucket = '0-5' AND $5 = '6-10')
         OR (bucket = '6-10' AND $5 IN ('0-5', '11+'))
         OR (bucket = '11+' AND $5 = '6-10') THEN 3
       ELSE 0
     END
     WHERE match_id = $1
       AND cycle = $2
       AND innings = $3
       AND over = $4
       AND points IS NULL`,
    [matchId, cycle, innings, over, actualBucket]
  );

  if (rowCount > 0) {
    hub.publish(matchId, {
      type: 'leaderboard_updated',
      matchId,
      cycle,
      innings,
      over,
    });
    return true;
  }
  return false;
}

export async function catchUpScoring(matchId = 'demo') {
  const { rows: pendingOvers } = await query(
    `SELECT DISTINCT cycle, innings, over
     FROM predictions
     WHERE match_id = $1 AND points IS NULL
     ORDER BY cycle ASC, innings ASC, over ASC`,
    [matchId]
  );

  for (const row of pendingOvers) {
    try {
      await scoreOver(matchId, row.cycle, row.innings, row.over);
    } catch (err) {
      console.error('Catch-up scoring error:', err);
    }
  }
}
