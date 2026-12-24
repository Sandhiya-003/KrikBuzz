const TOKEN_KEY = 'krikbuzz_token';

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

  const res = await fetch(path, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token && onUnauthorized) {
      onUnauthorized();
    }
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    if (typeof data.retryAfterMs === 'number') {
      err.retryAfterMs = data.retryAfterMs;
    }
    throw err;
  }
  return data;
}
