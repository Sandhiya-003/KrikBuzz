const TOKEN_KEY = 'krikbuzz_token';
const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/+$/, '');

let onUnauthorized = null;
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function apiFetch(path, options = {}) {
  const token = getStoredToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  const url = path.startsWith('http') ? path : `${API_BASE}${path}`;
  const res = await fetch(url, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token && onUnauthorized) {
      onUnauthorized();
    }
    const fallback =
      res.status === 405 && !API_BASE && path.startsWith('/api/')
        ? 'Backend API is not connected to this deployment yet. Deploy /server and set VITE_API_BASE.'
        : `Request failed (${res.status})`;
    const err = new Error(data.error || fallback);
    err.status = res.status;
    if (typeof data.code === 'string') err.code = data.code;
    if (typeof data.retryAfterMs === 'number') {
      err.retryAfterMs = data.retryAfterMs;
    }
    if (typeof data.strikes === 'number') err.strikes = data.strikes;
    if (typeof data.remainingChances === 'number') err.remainingChances = data.remainingChances;
    if (typeof data.blocked === 'boolean') err.blocked = data.blocked;
    throw err;
  }
  if (res.headers?.get?.('X-KB-From-Cache') === '1' && data && typeof data === 'object') {
    data._fromCache = true;
    data._cacheDate = res.headers.get('Date') || null;
  }
  return data;
}
