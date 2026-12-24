import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api.js';
import {
  disableWicketAlerts,
  enableWicketAlerts,
  isPushSupported,
  readPushPref,
} from '../lib/push.js';

export default function PushToggle({ matchId = 'demo', isOffline = false }) {
  const [publicKey, setPublicKey] = useState(null);
  const [checkedKey, setCheckedKey] = useState(false);
  const [status, setStatus] = useState(() => (readPushPref() ? 'enabled' : 'off'));
  const [errorMsg, setErrorMsg] = useState('');

  const supported = isPushSupported();
  const denied =
    supported &&
    typeof Notification !== 'undefined' &&
    Notification.permission === 'denied';

  useEffect(() => {
    let cancelled = false;
    apiFetch('/api/push/public-key')
      .then((data) => {
        if (!cancelled && data.key) setPublicKey(data.key);
      })
      .catch(() => {
        // Feature disabled (503) or unavailable -> hide toggle
      })
      .finally(() => {
        if (!cancelled) setCheckedKey(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!checkedKey || !publicKey) return null;

  const isOn = status === 'enabled';
  const busy = status === 'enabling';
  const disabled = !supported || denied || isOffline || busy;

  async function toggle() {
    if (disabled) return;
    setErrorMsg('');
    if (isOn) {
      setStatus('enabling');
      await disableWicketAlerts();
      setStatus('off');
      return;
    }
    setStatus('enabling');
    try {
      const res = await enableWicketAlerts({ matchId, publicKey });
      if (res.status === 'denied') {
        setStatus('denied');
      } else {
        setStatus('enabled');
      }
    } catch (err) {
      setStatus('error');
      setErrorMsg(err.message || 'Could not enable wicket alerts.');
    }
  }

  let helper = 'Get a notification when a wicket falls. You can turn it off any time.';
  if (!supported) {
    helper = 'Not supported on this browser. On iPhone, add the app to your Home Screen first.';
  } else if (denied || status === 'denied') {
    helper = 'Notifications are blocked. Change this in your browser settings.';
  } else if (isOffline) {
    helper = 'You are offline. Reconnect to change wicket alerts.';
  } else if (status === 'error') {
    helper = errorMsg;
  }

  return (
    <div className="push-toggle-wrap">
      <button
        type="button"
        role="switch"
        aria-checked={isOn}
        aria-describedby="push-helper-text"
        disabled={disabled}
        className={`stitch-theme-btn push-switch ${isOn ? 'push-on' : ''}`}
        onClick={toggle}
        title={helper}
      >
        {busy ? 'Updating…' : isOn ? 'Wicket alerts: ON' : 'Wicket alerts'}
      </button>
      <span id="push-helper-text" className="sr-only">
        {helper}
      </span>
      {status === 'error' && !isOffline && (
        <button type="button" className="btn" onClick={toggle} style={{ marginLeft: 4 }}>
          Retry
        </button>
      )}
    </div>
  );
}
