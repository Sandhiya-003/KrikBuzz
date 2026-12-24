import * as webpush from 'web-push';
import { query } from './db.js';
import hub from './hub.js';
import {
  buildWicketPayload,
  chunkArray,
  createSenderState,
  isPushConfigured,
} from './push-logic.js';

const MAX_FAILURES = 5;
const SEND_TIMEOUT_MS = 5000;
const BATCH_SIZE = 20;

let unsubHub = null;
const defaultState = createSenderState();

function configureVapid() {
  if (!isPushConfigured()) return false;
  try {
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT,
      process.env.VAPID_PUBLIC_KEY,
      process.env.VAPID_PRIVATE_KEY
    );
    return true;
  } catch (err) {
    console.error('[push] Failed to configure VAPID details:', err.message);
    return false;
  }
}

export async function fanOutWicket(ball, deps = {}) {
  const {
    dryRun = process.env.PUSH_DRY_RUN === 'true',
    state = defaultState,
    sendNotification = (sub, payloadStr, opts) =>
      webpush.sendNotification(sub, payloadStr, opts),
    loadSubs = async (matchId) => {
      const { rows } = await query(
        `SELECT id, endpoint, p256dh, auth, failures
         FROM push_subscriptions
         WHERE match_id = $1 OR match_id IS NULL
         ORDER BY id ASC`,
        [matchId]
      );
      return rows;
    },
    deleteSub = (id) => query('DELETE FROM push_subscriptions WHERE id = $1', [id]),
    markSuccess = (id) =>
      query(
        'UPDATE push_subscriptions SET failures = 0, last_success_at = now() WHERE id = $1',
        [id]
      ),
    incrementFailure = async (id) => {
      const { rows } = await query(
        `UPDATE push_subscriptions
         SET failures = failures + 1
         WHERE id = $1
         RETURNING failures`,
        [id]
      );
      return rows[0]?.failures ?? 0;
    },
    configured = isPushConfigured(),
  } = deps;

  if (!ball?.wicket) return { sent: 0, skipped: 'not_wicket' };
  if (!configured && !dryRun) return { sent: 0, skipped: 'disabled' };
  if (!state.shouldNotifySeq(Number(ball.seq))) return { sent: 0, skipped: 'duplicate_seq' };
  if (state.isPaused()) return { sent: 0, skipped: 'breaker_open' };

  const matchId = ball.matchId || ball.match_id || 'demo';
  const payload = buildWicketPayload(ball);
  const payloadStr = JSON.stringify(payload);

  const allSubs = await loadSubs(matchId);
  const eligible = allSubs.filter((s) => state.canSendToSub(s.id));

  if (eligible.length === 0) return { sent: 0, skipped: 'no_subscribers' };

  if (dryRun) {
    for (const s of eligible) state.markSentToSub(s.id);
    console.log(`[push] DRY_RUN wicket seq=${ball.seq} would notify ${eligible.length} subs`);
    return { sent: eligible.length, dryRun: true };
  }

  let sent = 0;
  let failed = 0;
  let firstBatchNetworkFails = 0;
  const batches = chunkArray(eligible, BATCH_SIZE);

  for (let bIdx = 0; bIdx < batches.length; bIdx++) {
    const batch = batches[bIdx];
    await Promise.all(
      batch.map(async (sub) => {
        const pushSub = {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        };
        try {
          await sendNotification(pushSub, payloadStr, {
            TTL: 60,
            urgency: 'high',
            timeout: SEND_TIMEOUT_MS,
          });
          state.markSentToSub(sub.id);
          await markSuccess(sub.id);
          sent += 1;
        } catch (err) {
          failed += 1;
          const code = err?.statusCode;
          if (code === 404 || code === 410) {
            await deleteSub(sub.id);
            return;
          }
          if (!code || code >= 500) {
            if (bIdx === 0) firstBatchNetworkFails += 1;
          }
          const nextFailures = await incrementFailure(sub.id);
          if (nextFailures >= MAX_FAILURES) {
            await deleteSub(sub.id);
          }
        }
      })
    );

    if (bIdx === 0 && batch.length > 0 && firstBatchNetworkFails / batch.length > 0.5) {
      console.warn('[push] Network failure rate >50% in first batch; pausing pushes for 60s');
      state.pauseBreaker();
      break;
    }
  }

  return { sent, failed };
}

export function startPushListener(matchId = 'demo') {
  if (unsubHub) return;
  const ok = configureVapid();
  if (!ok && process.env.PUSH_DRY_RUN !== 'true') {
    return;
  }
  unsubHub = hub.subscribe(matchId, (msg) => {
    if (msg?.type === 'ball' && msg.wicket === true) {
      fanOutWicket(msg).catch((err) => {
        console.error('[push] fanOutWicket error:', err.message);
      });
    }
  });
}

export function stopPushListener() {
  if (unsubHub) {
    unsubHub();
    unsubHub = null;
  }
}
