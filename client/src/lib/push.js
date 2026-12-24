import { apiFetch } from './api.js';

const PREF_KEY = 'kb_push_enabled';

export function readPushPref() {
  try {
    return localStorage.getItem(PREF_KEY) === '1';
  } catch {
    return false;
  }
}

export function writePushPref(enabled) {
  try {
    if (enabled) localStorage.setItem(PREF_KEY, '1');
    else localStorage.removeItem(PREF_KEY);
  } catch {
    // ignore storage errors
  }
}

export function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

export function isPushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export async function enableWicketAlerts({
  matchId = 'demo',
  publicKey,
  requestPermission = () => Notification.requestPermission(),
  getRegistration = () => navigator.serviceWorker.ready,
  subscribeApi = (body) =>
    apiFetch('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
} = {}) {
  const perm = await requestPermission();
  if (perm !== 'granted') {
    return { status: 'denied' };
  }
  const reg = await getRegistration();
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey),
  });
  const json = typeof sub.toJSON === 'function' ? sub.toJSON() : sub;
  await subscribeApi({ matchId, subscription: json });
  writePushPref(true);
  return { status: 'enabled', subscription: json };
}

export async function disableWicketAlerts({
  getRegistration = () => navigator.serviceWorker.ready,
  unsubscribeApi = (endpoint) =>
    apiFetch('/api/push/unsubscribe', {
      method: 'POST',
      body: JSON.stringify({ endpoint }),
    }),
} = {}) {
  try {
    const reg = await getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (sub) {
      const endpoint = sub.endpoint;
      await sub.unsubscribe().catch(() => {});
      await unsubscribeApi(endpoint).catch(() => {});
    }
  } catch {
    // best-effort cleanup
  }
  writePushPref(false);
  return { status: 'off' };
}
