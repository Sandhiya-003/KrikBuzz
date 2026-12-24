import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  enableWicketAlerts,
  readPushPref,
  urlBase64ToUint8Array,
} from './push.js';

describe('client push helpers', () => {
  beforeEach(() => {
    const store = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('converts base64url VAPID public key to Uint8Array', () => {
    const arr = urlBase64ToUint8Array('AQAB');
    expect(arr).toBeInstanceOf(Uint8Array);
    expect(arr.length).toBeGreaterThan(0);
  });

  it('returns denied when permission is not granted without subscribing', async () => {
    const subSpy = vi.fn();
    const res = await enableWicketAlerts({
      publicKey: 'AQAB',
      requestPermission: async () => 'denied',
      getRegistration: async () => ({ pushManager: { subscribe: subSpy } }),
      subscribeApi: vi.fn(),
    });
    expect(res.status).toBe('denied');
    expect(subSpy).not.toHaveBeenCalled();
    expect(readPushPref()).toBe(false);
  });

  it('subscribes and posts to API in order when permission is granted', async () => {
    const order = [];
    const fakeSub = {
      endpoint: 'https://push.example/1',
      keys: { p256dh: 'abc', auth: 'def' },
      toJSON() {
        return { endpoint: this.endpoint, keys: this.keys };
      },
    };
    const res = await enableWicketAlerts({
      matchId: 'demo',
      publicKey: 'AQAB',
      requestPermission: async () => {
        order.push('permission');
        return 'granted';
      },
      getRegistration: async () => ({
        pushManager: {
          subscribe: async () => {
            order.push('subscribe');
            return fakeSub;
          },
        },
      }),
      subscribeApi: async (body) => {
        order.push(`api:${body.matchId}`);
      },
    });
    expect(res.status).toBe('enabled');
    expect(order).toEqual(['permission', 'subscribe', 'api:demo']);
    expect(readPushPref()).toBe(true);
  });
});
