import { useCallback, useEffect, useRef, useState } from 'react';

let swRegistration = null;

function collectPageAssets() {
  if (typeof document === 'undefined') return [];
  const urls = new Set();
  document.querySelectorAll('script[src], link[rel="stylesheet"][href]').forEach((el) => {
    const src = el.getAttribute('src') || el.getAttribute('href');
    if (src) urls.add(src);
  });
  return [...urls];
}

function sendAssetsToWorker(worker) {
  if (!worker) return;
  const urls = collectPageAssets();
  if (urls.length > 0) {
    worker.postMessage({ type: 'CACHE_ASSETS', urls });
  }
}

export function clearPwaData() {
  try {
    const ctrl = typeof navigator !== 'undefined' ? navigator.serviceWorker?.controller : null;
    if (ctrl) ctrl.postMessage({ type: 'CLEAR_DATA' });
    if (typeof caches !== 'undefined') {
      caches.keys().then((names) => {
        names
          .filter((n) => n.startsWith('kb-data-'))
          .forEach((n) => caches.delete(n));
      }).catch(() => {});
    }
  } catch {
    // ignore
  }
}

export function usePwa() {
  const [updateReady, setUpdateReady] = useState(false);
  const [canInstall, setCanInstall] = useState(false);
  const [installed, setInstalled] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia?.('(display-mode: standalone)').matches || false;
  });

  const deferredPromptRef = useRef(null);
  const waitingRef = useRef(null);
  const reloadingRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const onBeforeInstall = (e) => {
      e.preventDefault();
      deferredPromptRef.current = e;
      setCanInstall(true);
    };

    const onAppInstalled = () => {
      deferredPromptRef.current = null;
      setCanInstall(false);
      setInstalled(true);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);

    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      const register = () => {
        navigator.serviceWorker
          .register('/sw.js', { scope: '/' })
          .then((reg) => {
            swRegistration = reg;
            if (reg.waiting) {
              waitingRef.current = reg.waiting;
              setUpdateReady(true);
            }
            if (reg.active) {
              sendAssetsToWorker(reg.active);
            }
            reg.addEventListener('updatefound', () => {
              const next = reg.installing;
              if (!next) return;
              next.addEventListener('statechange', () => {
                if (next.state === 'installed' && navigator.serviceWorker.controller) {
                  waitingRef.current = next;
                  setUpdateReady(true);
                } else if (next.state === 'activated') {
                  sendAssetsToWorker(next);
                }
              });
            });
          })
          .catch((err) => {
            console.warn('Service worker registration failed:', err);
          });
      };

      if (document.readyState === 'complete') register();
      else window.addEventListener('load', register, { once: true });

      const onControllerChange = () => {
        if (reloadingRef.current) return;
        reloadingRef.current = true;
        window.location.reload();
      };
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

      return () => {
        window.removeEventListener('beforeinstallprompt', onBeforeInstall);
        window.removeEventListener('appinstalled', onAppInstalled);
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      };
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const applyUpdate = useCallback(() => {
    const waiting = waitingRef.current || swRegistration?.waiting;
    if (waiting) {
      waiting.postMessage({ type: 'SKIP_WAITING' });
    }
  }, []);

  const promptInstall = useCallback(async () => {
    const promptEvent = deferredPromptRef.current;
    if (!promptEvent) return;
    promptEvent.prompt();
    try {
      const choice = await promptEvent.userChoice;
      if (choice.outcome === 'accepted') {
        setInstalled(true);
      }
    } catch {
      // ignore
    }
    deferredPromptRef.current = null;
    setCanInstall(false);
  }, []);

  return { updateReady, applyUpdate, canInstall, promptInstall, installed };
}
